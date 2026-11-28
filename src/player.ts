import type { FxPlay } from './fx'
import type { Cut } from './planner'
import type { MediaHandle } from './types'
import type { Caption } from './captions'
import type { ClipBus } from './bus'
import { openClipBus } from './bus'
import { MAX_DECKS } from './lanes'
import { deckGains, MAX_CLIP } from './mix'
import { rampAt } from './ramps'
import { BEND_HIDDEN, BEND_SHOWN, correction, cutIndexAt, sourceTimeAt } from './schedule'

/**
 * The PMV player: an audio element as the master clock, and a few stacked
 * <video> elements ("decks") taking turns with the picture.
 *
 * Every cut as shown names its deck (lanes.ts). Each deck follows its own
 * next cut (or the one it shows now) all the time: where that cut's clip
 * would be at this moment of the song, at its speed. So a deck that shows a
 * run of one clip beat after beat (flash cuts) simply keeps playing, never
 * sought, and a deck whose next cut is another clip changes over while it
 * is hidden: if its cut is still a while off it parks LEAD before the cut's
 * start and waits there, then plays into it. A cut is then only a change of
 * which deck is on top; if that deck isn't ready, the one before stays up
 * a moment longer (a held frame is better than black).
 *
 * A small drift bends a deck's speed (up to ±12% on screen, ±50% while it
 * is hidden, so it is on its cut by the time it shows), a large one is
 * sought. Every deck is held to its own cut all the time, the panels of a
 * split screen each to theirs. Only the clips the decks are on are open
 * (MediaHandles), a handful at most.
 *
 * The clips are silent unless Clip sound is up; then only the deck (or a
 * split screen's decks) on screen is heard (mix.ts), at the decks' own
 * volume, or through WebAudio (bus.ts) once a clip is to be heard above
 * 100%. The export runs a player of its own off the page, its clip sound
 * always through WebAudio, and draws what view() says is on screen.
 */

/**
 * How long before its cut a deck that had to change clip starts playing,
 * seconds of song: long enough for its decoder to get going and for the
 * clip to be pulled onto its cut (schedule.correction) while still hidden.
 */
const LEAD = 0.7

export interface PlayerDeps {
  open: (video: string) => Promise<MediaHandle | null>
  /** A clip that won't play here (HLS, a decode error): it is skipped. */
  unplayable: (video: string, why: string) => void
  log: (...args: unknown[]) => void
  /**
   * The export: each deck's clip sound goes to a WebAudio gain set here
   * (the element itself stays at full volume, unmuted), instead of the
   * element's own volume.
   */
  gain?: (deck: number, level: number) => void
  /**
   * The export: media from another origin (a streamed clip) loads with CORS,
   * so drawing it doesn't taint the canvas; one that won't is skipped.
   */
  cors?: boolean
  /** The export: the picture runs this far ahead of the song's clock, seconds (its frames reach the file later than its sound). */
  lead?: number
  /**
   * The export: no frame loop of its own. The exporter calls tick() as it
   * draws each frame, with the song time the frame is at, so the decks and
   * the cut on screen are settled at the frame's own moment.
   */
  manual?: boolean
}

/** What is on screen, for drawing it somewhere else (the export). */
export interface PlayerView {
  audio: HTMLAudioElement
  decks: readonly HTMLVideoElement[]
  /** The decks on screen, each with the cut it shows: one, or a split screen's panels. */
  shown: { deck: number, cut: number }[]
  /** The deck a crossfade is fading out under the new one, with its cut. */
  under: { deck: number, cut: number } | null
}

export interface PlayerState {
  time: number
  duration: number
  playing: boolean
  /** The index of the cut on screen, or -1. */
  cut: number
  /** No audio loaded. */
  empty: boolean
  /** Playback speed, 1 is normal. */
  rate: number
}

interface Deck {
  el: HTMLVideoElement
  video: string | null
  /** The cut it follows, or -1. */
  cut: number
  /** Parked (paused at its lead-in) for this cut. */
  parkedFor: number
}

interface Open { handle: MediaHandle | null, pending: boolean }

export interface Player {
  readonly el: HTMLElement
  /** Load a song (a URL an <audio> plays) and the cuts to show over it. */
  load: (audioSrc: string, cuts: readonly Cut[], duration: number) => void
  /** New cuts for the same song: the decks follow them from the next frame. */
  setCuts: (cuts: readonly Cut[]) => void
  /** The transition for each cut (same order as the cuts), and the flash colour. */
  setFx: (fx: readonly (readonly FxPlay[])[], flashColor: string) => void
  /** Captions with when each ends; `calm`: no flashing entrances (Reduce flashing). */
  setCaptions: (list: readonly { c: Caption, end: number }[], calm: boolean) => void
  setFill: (fill: boolean) => void
  play: () => Promise<void>
  pause: () => void
  seek: (t: number) => void
  setRate: (rate: number) => void
  /** The sound's volume, 0-1, and mute. */
  setVolume: (volume: number, muted: boolean) => void
  /** The clip on screen's own sound, 0-2 (0: the clips are silent, the default; over 1 turns them up). */
  setClipSound: (level: number) => void
  /** Each clip's own level by library id, a factor (0 muted; over 1 turned up or evened out); a clip not in it at 1. */
  setClipLevels: (levels: ReadonlyMap<string, number>) => void
  /** The sound element, the decks and which of them are on screen now. */
  view: () => PlayerView
  state: () => PlayerState
  /** Back to the start, paused, every clip let go. The song stays loaded. */
  stop: () => void
  /** Let everything go: the song too. */
  unload: () => void
  onChange: (fn: (s: PlayerState) => void) => () => void
  onEnded: (fn: () => void) => () => void
  destroy: () => void
  /** A player made `manual`: one step of the frame loop now, at song time `t` (the song's clock when left out). */
  tick: (t?: number) => void
}

export function createPlayer(deps: PlayerDeps): Player {
  const box = document.createElement('div')
  box.className = 'phpmv-screen'
  const audio = document.createElement('audio')
  audio.preload = 'auto'
  const note = document.createElement('div')
  note.className = 'phpmv-screen-note'
  const flashLayer = document.createElement('div')
  flashLayer.className = 'phpmv-flash'
  const capLayer = document.createElement('div')
  capLayer.className = 'phpmv-caps'
  box.append(flashLayer, capLayer, note)
  let captions: readonly { c: Caption, end: number }[] = []
  let calmCaptions = false
  const capShown = new Map<string, HTMLElement>()

  const decks: Deck[] = []
  for (let i = 0; i < MAX_DECKS; i++) {
    const el = document.createElement('video')
    // Silent until on screen with Clip sound up; for the export, always
    // playing into its gain (a muted element gives WebAudio silence).
    el.muted = !deps.gain
    el.playsInline = true
    el.preload = 'auto'
    el.disablePictureInPicture = true
    el.className = 'phpmv-deck'
    const deck: Deck = { el, video: null, cut: -1, parkedFor: -1 }
    el.addEventListener('error', () => {
      // Emptying a deck can report an error too: only a real clip counts.
      if (!deck.video || !el.getAttribute('src'))
        return
      // Asked for with CORS for the clip mix (bus), from a site that won't
      // give it: played without, its picture fine and its sound silent here.
      if (bus && !deps.cors && el.crossOrigin !== null && !leaving) {
        deps.log(`${deck.video}: its site won't let its sound be mixed, so it plays without it here`)
        el.crossOrigin = null
        el.src = el.getAttribute('src')!
        return
      }
      // Only a clip that can't be decoded or isn't a format this plays is
      // remembered as unplayable. A read that failed (the page going away
      // and taking the clip's link with it, a drive asleep) says nothing
      // about the clip: it is skipped for now and tried again next time.
      const code = el.error?.code ?? 0
      const itself = !leaving && (code === 3 || code === 4)
      if (itself)
        deps.unplayable(deck.video, el.error?.message || 'it would not play')
      else
        deps.log(`${deck.video} stopped loading (${el.error?.message || `error ${code}`}); skipped for now`)
      failed.add(deck.video)
      release(deck)
    })
    decks.push(deck)
    box.prepend(el)
  }

  let cuts: readonly Cut[] = []
  /** Per deck, the indices of its cuts, in order. */
  let byLane: number[][] = []
  let fx: readonly (readonly FxPlay[])[] = []
  let flashColor = '#fff'
  let duration = 0
  let rate = 1
  let shown: Deck | null = null
  let shownCut = -1
  let clipSound = 0
  let clipLevels: ReadonlyMap<string, number> = new Map()
  /** The page's clip mix through WebAudio: made the first time a clip is to be heard above 100%, kept after. */
  let bus: ClipBus | null = null
  let busFailed = false
  /** The decks on screen (several for a split screen), each with the cut it shows. */
  const shownDecks = new Map<Deck, number>()
  /** The deck a crossfade is fading out, kept on its cut until it's gone. */
  let fading: { deck: Deck, cut: number, until: number } | null = null
  let raf = 0
  let lastEmit = 0
  let lastCut = -2
  let destroyed = false
  /** The page is going away: what fails now fails because of that. */
  let leaving = false
  const onLeave = () => (leaving = true)
  const onBack = () => (leaving = false)
  window.addEventListener('pagehide', onLeave)
  window.addEventListener('beforeunload', onLeave)
  window.addEventListener('pageshow', onBack)
  const opens = new Map<string, Open>()
  /** Clips that failed in this player: their cuts hold the cut before. */
  const failed = new Set<string>()
  const changeFns = new Set<(s: PlayerState) => void>()
  const endFns = new Set<() => void>()

  const state = (): PlayerState => ({
    time: audio.currentTime || 0,
    duration: duration || audio.duration || 0,
    playing: !audio.paused && !audio.ended,
    cut: shownCut,
    empty: !audio.src,
    rate,
  })
  const emit = () => {
    const s = state()
    for (const fn of changeFns)
      fn(s)
  }

  function setNote(text: string) {
    note.textContent = text
    note.hidden = !text
  }

  function index(list: readonly Cut[]) {
    byLane = Array.from({ length: MAX_DECKS }, () => [])
    list.forEach((c, i) => byLane[Math.min(MAX_DECKS - 1, c.lane ?? i % 3)].push(i))
  }

  /** Media from another origin loads with CORS in the export (deps.cors) and through the clip mix (its sound is silence to WebAudio otherwise). */
  function setSrc(el: HTMLMediaElement, url: string) {
    if (deps.cors || (bus && el !== audio)) {
      const local = url.startsWith('blob:') || url.startsWith('data:') || (typeof location !== 'undefined' && url.startsWith(location.origin))
      el.crossOrigin = local ? null : 'anonymous'
    }
    el.src = url
  }

  /** Only the decks on screen are heard, at the clip sound level, and only while playing. */
  function mixClips(playing: boolean) {
    const own = decks.map(d => (d.video ? clipLevels.get(d.video) ?? 1 : 1))
    const g = deckGains(decks.length, [...shownDecks.keys()].map(d => decks.indexOf(d)), playing ? clipSound : 0, own)
    // A deck's own volume stops at 100%: past it, the clips go through WebAudio from now on.
    if (!deps.gain && !bus && !busFailed && g.some(x => x > 1.001)) {
      try {
        bus = openClipBus(decks.map(d => d.el))
      }
      catch (err) {
        busFailed = true
        deps.log('clip sound over 100% is not available here; held at 100%:', err)
      }
    }
    decks.forEach((d, i) => {
      if (deps.gain) {
        deps.gain(i, g[i])
        return
      }
      if (bus) {
        bus.set(i, g[i])
        return
      }
      const mute = g[i] <= 0
      if (d.el.muted !== mute)
        d.el.muted = mute
      const v = Math.min(1, g[i])
      if (!mute && Math.abs(d.el.volume - v) > 1e-3)
        d.el.volume = v
    })
  }

  // ─── Clips ───────────────────────────────────────────────────────────────
  /** The clip's handle if open; otherwise starts opening it and says null for now. */
  function handleFor(video: string): MediaHandle | null {
    const o = opens.get(video)
    if (o)
      return o.handle
    const entry: Open = { handle: null, pending: true }
    opens.set(video, entry)
    deps.open(video).then((h) => {
      entry.pending = false
      if (destroyed || opens.get(video) !== entry) {
        h?.close()
        return
      }
      if (!h) {
        failed.add(video)
        deps.unplayable(video, 'it is no longer in the library')
        return
      }
      if (h.kind === 'hls') {
        // A streamed playlist needs hls.js; not worth it for a few seconds of a clip.
        h.close()
        failed.add(video)
        deps.unplayable(video, 'it streams as HLS')
        return
      }
      entry.handle = h
    }, (err) => {
      entry.pending = false
      failed.add(video)
      deps.unplayable(video, String(err?.message ?? err))
    })
    return null
  }

  /** Close what no deck is on. */
  function closeUnused() {
    const wanted = new Set<string>()
    for (const d of decks) {
      if (d.video)
        wanted.add(d.video)
      if (d.cut >= 0 && cuts[d.cut])
        wanted.add(cuts[d.cut].video)
    }
    for (const [video, o] of opens) {
      if (wanted.has(video) || o.pending)
        continue
      o.handle?.close()
      opens.delete(video)
    }
  }

  function release(d: Deck) {
    d.cut = -1
    d.parkedFor = -1
    d.video = null
    d.el.pause()
    d.el.removeAttribute('src')
    d.el.load()
    if (shown === d)
      shown = null
    shownDecks.delete(d)
  }

  /** The deck's cut now: the first of its cuts that hasn't ended, or -1. */
  function laneCut(lane: number, t: number): number {
    const list = byLane[lane]
    let lo = 0
    let hi = list.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (cuts[list[mid]].end <= t + 1e-6)
        lo = mid + 1
      else
        hi = mid
    }
    return lo < list.length ? list[lo] : -1
  }

  // ─── Transitions ─────────────────────────────────────────────────────────
  function playFx(d: Deck, prev: Deck | null, list: readonly FxPlay[], whole: boolean) {
    // A split screen moves as one picture.
    const target: HTMLElement = whole ? box : d.el
    for (const f of list) {
      const s = f.strength
      const opts = { duration: f.ms, easing: 'ease-out' }
      if (f.kind === 'flash') {
        flashLayer.style.background = flashColor
        flashLayer.animate([{ opacity: 0.85 * s }, { opacity: 0 }], opts)
      }
      else if (f.kind === 'strobe') {
        flashLayer.style.background = flashColor
        flashLayer.animate([{ opacity: 0.8 * s }, { opacity: 0, offset: 0.25 }, { opacity: 0.8 * s, offset: 0.5 }, { opacity: 0 }], { duration: f.ms })
      }
      else if (f.kind === 'zoom') {
        target.animate([{ transform: `scale(${1 + 0.18 * s})` }, { transform: 'scale(1)' }], opts)
      }
      else if (f.kind === 'shake') {
        const x = 14 * s
        target.animate([{ transform: `translate(${x}px, ${-x / 2}px)` }, { transform: `translate(${-x}px, ${x / 3}px)` }, { transform: `translate(${x / 2}px, 0)` }, { transform: 'none' }], { duration: f.ms })
      }
      else if (f.kind === 'rgb') {
        const x = Math.round(10 * s)
        target.animate([{ filter: `drop-shadow(${x}px 0 rgba(255,0,60,.85)) drop-shadow(${-x}px 0 rgba(0,220,255,.85))` }, { filter: 'none' }], opts)
      }
      else if (f.kind === 'blur') {
        target.animate([{ filter: `blur(${(10 * s).toFixed(1)}px)`, transform: `translateX(${-24 * s}px)` }, { filter: 'blur(0px)', transform: 'none' }], opts)
      }
      else if (f.kind === 'fade' && prev && prev !== d && !whole) {
        fading = { deck: prev, cut: prev.cut, until: performance.now() + f.ms }
        prev.el.classList.add('phpmv-under')
        const a = d.el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: f.ms })
        a.onfinish = () => prev.el.classList.remove('phpmv-under')
        a.oncancel = a.onfinish
      }
    }
  }

  /** Bring a cut (or a split screen's panels, cuts first..first+n-1) to the top. */
  function showGroup(first: number, n: number) {
    if (shownCut === first && shownDecks.size === n)
      return
    const prev = shown
    shownDecks.clear()
    for (let k = 0; k < n; k++) {
      const c = cuts[first + k]
      shownDecks.set(decks[Math.min(MAX_DECKS - 1, c.lane ?? 0)], first + k)
    }
    shown = decks[Math.min(MAX_DECKS - 1, cuts[first].lane ?? 0)]
    shownCut = first
    for (const x of decks) {
      const ci = shownDecks.get(x)
      x.el.classList.toggle('phpmv-on', ci !== undefined)
      const c = ci !== undefined ? cuts[ci] : undefined
      const split = !!c?.panels && c.panels > 1
      x.el.classList.toggle('phpmv-panel', split)
      x.el.style.left = split ? `${((c!.panel ?? 0) / c!.panels!) * 100}%` : ''
      x.el.style.width = split ? `${100 / c!.panels!}%` : ''
    }
    const list = fx[first]
    if (list?.length && prev && !audio.paused)
      playFx(shown, prev, list, n > 1)
  }

  /** The captions on screen at t: new ones come in with their entrance, gone ones go. */
  function drawCaptions(t: number, playing: boolean) {
    const live = new Set<string>()
    for (const { c, end } of captions) {
      if (c.at > t + 1e-3 || t >= end)
        continue
      live.add(c.id)
      if (capShown.has(c.id))
        continue
      const el = document.createElement('div')
      el.className = `phpmv-cap phpmv-cap-${c.style} phpmv-cap-${c.pos}`
      el.textContent = c.text
      capLayer.append(el)
      capShown.set(c.id, el)
      if (!playing)
        continue
      const anim = c.anim === 'flash' && calmCaptions ? 'pop' : c.anim
      if (anim === 'pop')
        el.animate([{ transform: 'scale(1.6)', opacity: 0 }, { transform: 'scale(0.95)', opacity: 1, offset: 0.6 }, { transform: 'scale(1)' }], { duration: 260, easing: 'ease-out' })
      else if (anim === 'shake')
        el.animate([{ transform: 'translate(-8px, 2px) rotate(-2deg)' }, { transform: 'translate(7px, -2px) rotate(2deg)' }, { transform: 'translate(-4px, 1px)' }, { transform: 'none' }], { duration: 300 })
      else
        el.animate([{ opacity: 0 }, { opacity: 1, offset: 0.2 }, { opacity: 0.2, offset: 0.45 }, { opacity: 1 }], { duration: 360 })
    }
    for (const [id, el] of capShown) {
      if (!live.has(id)) {
        el.remove()
        capShown.delete(id)
      }
    }
  }

  // ─── The frame loop ──────────────────────────────────────────────────────
  function tick() {
    raf = requestAnimationFrame(tick)
    step()
  }

  /** One frame: at song time `at`, or the song's clock (run ahead by the lead while playing). */
  function step(at?: number) {
    // Off the page (it left the stage): nothing to show, so nothing to open.
    if (!cuts.length || !audio.src || !box.isConnected)
      return
    const playing = !audio.paused && !audio.ended
    const t = at ?? audio.currentTime + (playing ? deps.lead ?? 0 : 0)

    const now = performance.now()
    decks.forEach((d, lane) => {
      let ci = laneCut(lane, t)
      // On screen (or fading out under the next): it stays on the cut it
      // shows, playing on, until another deck has taken over.
      if (shownDecks.has(d))
        ci = shownDecks.get(d)!
      else if (fading && fading.deck === d && now < fading.until)
        ci = fading.cut
      d.cut = ci
      if (ci < 0 || failed.has(cuts[ci].video)) {
        if (!shownDecks.has(d) || !playing)
          d.el.pause()
        return
      }
      const cut = cuts[ci]
      const h = handleFor(cut.video)
      if (!h)
        return
      const expected = sourceTimeAt(cut, t)
      let jump = false
      if (d.video !== cut.video) {
        setSrc(d.el, h.url)
        d.video = cut.video
        d.parkedFor = -1
        jump = true
      }
      else if (!d.el.seeking && Math.abs(d.el.currentTime - expected) > 0.25 && d.parkedFor !== ci) {
        jump = true
      }
      const waitFrom = cut.start - LEAD
      // Changing over well before its cut: park at the lead-in, hidden, and wait.
      if ((jump || d.parkedFor === ci) && t < waitFrom && !shownDecks.has(d)) {
        if (d.parkedFor !== ci) {
          d.el.currentTime = Math.max(0, sourceTimeAt(cut, waitFrom))
          d.parkedFor = ci
        }
        d.el.pause()
        return
      }
      d.parkedFor = -1
      if (expected < 0) {
        // The cut starts so near the clip's start there's no lead-in: wait at 0.
        if (d.el.currentTime > 0.05 && !d.el.seeking)
          d.el.currentTime = 0
        d.el.pause()
        return
      }
      if (jump)
        d.el.currentTime = expected
      if (!playing) {
        d.el.pause()
        if (!d.el.seeking && Math.abs(d.el.currentTime - expected) > 0.04)
          d.el.currentTime = expected
        return
      }
      const c = correction(d.el.currentTime - expected, 0.25, shownDecks.has(d) ? BEND_SHOWN : BEND_HIDDEN)
      if (c.seek && !d.el.seeking)
        d.el.currentTime = expected
      d.el.playbackRate = Math.max(0.0625, Math.min(16, cut.rate * rampAt(cut.ramp, t) * rate * c.factor))
      if (d.el.paused)
        d.el.play().catch(() => {})
    })

    const i = cutIndexAt(cuts, t)
    if (i >= 0) {
      // The group: a cut, or a split screen's panels (the cuts starting together).
      let first = i
      while (first > 0 && cuts[first - 1].start === cuts[i].start)
        first--
      const n = i - first + 1
      let ready = true
      for (let k = first; k <= i && ready; k++) {
        const d = decks[Math.min(MAX_DECKS - 1, cuts[k].lane ?? 0)]
        ready = d.video === cuts[k].video && d.el.readyState >= 2 && !failed.has(cuts[k].video)
      }
      if (ready)
        showGroup(first, n)
    }
    drawCaptions(t, playing)
    mixClips(playing)

    closeUnused()
    setNote(shownDecks.size ? '' : 'Loading the clips…')
    if (now - lastEmit > 250 || shownCut !== lastCut) {
      lastEmit = now
      lastCut = shownCut
      emit()
    }
  }

  function startLoop() {
    if (!raf && !deps.manual)
      raf = requestAnimationFrame(tick)
  }

  function resetDecks() {
    for (const d of decks)
      release(d)
    shown = null
    shownCut = -1
    shownDecks.clear()
    for (const x of decks) {
      x.el.classList.remove('phpmv-on', 'phpmv-panel')
      x.el.style.left = ''
      x.el.style.width = ''
    }
    closeUnused()
  }

  audio.addEventListener('play', emit)
  audio.addEventListener('pause', emit)
  audio.addEventListener('seeked', emit)
  audio.addEventListener('loadedmetadata', emit)
  audio.addEventListener('ended', () => {
    for (const d of decks)
      d.el.pause()
    emit()
    for (const fn of endFns)
      fn()
  })
  audio.addEventListener('error', () => setNote('The sound would not play.'))

  return {
    el: box,
    load(src, list, dur) {
      resetDecks()
      failed.clear()
      cuts = list
      index(list)
      duration = dur
      if (audio.src !== src)
        setSrc(audio, src)
      audio.currentTime = 0
      setNote(list.length ? '' : 'Plan a PMV to see it here.')
      startLoop()
      emit()
    },
    setCuts(list) {
      cuts = list
      index(list)
      shownCut = -1
      if (!list.length)
        setNote('Plan a PMV to see it here.')
      emit()
    },
    setFx(list, color) {
      fx = list
      flashColor = color
    },
    setCaptions(list, calm) {
      captions = list
      calmCaptions = calm
      for (const el of capShown.values())
        el.remove()
      capShown.clear()
    },
    setFill(fill) {
      box.classList.toggle('phpmv-fill', fill)
    },
    async play() {
      if (!audio.src)
        return
      startLoop()
      if (audio.ended)
        audio.currentTime = 0
      if (bus && bus.ac.state !== 'running')
        void bus.ac.resume().catch(() => {})
      await audio.play().catch((err) => {
        deps.log('audio would not play:', err)
        setNote('The sound would not play.')
      })
    },
    pause() {
      audio.pause()
      for (const d of decks)
        d.el.pause()
    },
    seek(t) {
      if (!audio.src)
        return
      audio.currentTime = Math.max(0, Math.min(t, (duration || audio.duration || t) - 0.05))
      emit()
    },
    setRate(r) {
      rate = Math.max(0.25, Math.min(4, r))
      audio.playbackRate = rate
      emit()
    },
    setVolume(v, muted) {
      audio.volume = Math.max(0, Math.min(1, v))
      audio.muted = muted
    },
    setClipSound(level) {
      clipSound = Number.isFinite(level) ? Math.max(0, Math.min(MAX_CLIP, level)) : 0
      mixClips(!audio.paused && !audio.ended)
    },
    setClipLevels(levels) {
      clipLevels = levels
      mixClips(!audio.paused && !audio.ended)
    },
    view() {
      const under = fading && performance.now() < fading.until ? { deck: decks.indexOf(fading.deck), cut: fading.cut } : null
      return {
        audio,
        decks: decks.map(d => d.el),
        shown: [...shownDecks].map(([d, cut]) => ({ deck: decks.indexOf(d), cut })),
        under,
      }
    },
    state,
    stop() {
      audio.pause()
      if (audio.src)
        audio.currentTime = 0
      resetDecks()
      emit()
    },
    unload() {
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
      cuts = []
      index([])
      resetDecks()
      setNote('Plan a PMV to see it here.')
      emit()
    },
    onChange(fn) {
      changeFns.add(fn)
      return () => changeFns.delete(fn)
    },
    onEnded(fn) {
      endFns.add(fn)
      return () => endFns.delete(fn)
    },
    destroy() {
      destroyed = true
      leaving = true
      window.removeEventListener('pagehide', onLeave)
      window.removeEventListener('beforeunload', onLeave)
      window.removeEventListener('pageshow', onBack)
      cancelAnimationFrame(raf)
      raf = 0
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
      resetDecks()
      for (const o of opens.values())
        o.handle?.close()
      opens.clear()
      bus?.close()
      bus = null
      changeFns.clear()
      endFns.clear()
      box.remove()
    },
    tick(t) {
      if (!destroyed)
        step(t)
    },
  }
}
