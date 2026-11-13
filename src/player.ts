import type { Cut } from './planner'
import type { MediaHandle } from './types'
import { correction, cutIndexAt, prerollFrom, sourceTimeAt, window } from './schedule'

/**
 * The PMV player: an audio element as the master clock, and three stacked
 * <video> elements ("decks") taking turns with the picture.
 *
 * Every frame the player looks at the audio's time and makes sure the cut
 * playing and the next two each have a deck: its clip opened (a MediaHandle,
 * only for these few cuts), parked at its start and decoded. The next cut's
 * deck starts playing PREROLL early, underneath, so when its cut comes it is
 * already moving: the switch is only a change of which deck is on top, never
 * a black frame. If a deck isn't ready when its cut comes, the one before
 * stays up a little longer (a held frame is better than black).
 *
 * The deck on top follows the audio: a small drift bends its speed (±5%), a
 * large one (a seek, a stall) is sought.
 */

/** How early the next cut's clip starts moving underneath, seconds of song. */
const PREROLL = 0.3
/** Cuts that have a deck: the one playing and this many after it. */
const AHEAD = 2
const DECKS = 3

export interface PlayerDeps {
  open: (video: string) => Promise<MediaHandle | null>
  /** A clip that won't play here (HLS, a decode error): it is skipped. */
  unplayable: (video: string, why: string) => void
  log: (...args: unknown[]) => void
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
  /** The cut it holds, or -1. */
  cut: number
  video: string | null
  /** Started playing ahead of its cut. */
  primed: boolean
}

interface Open { handle: MediaHandle | null, pending: boolean }

export interface Player {
  readonly el: HTMLElement
  /** Load a song (a URL an <audio> plays) and the cuts to show over it. */
  load: (audioSrc: string, cuts: readonly Cut[], duration: number) => void
  /** New cuts for the same song (a cut re-picked, locked…): decks that hold changed cuts reload. */
  setCuts: (cuts: readonly Cut[]) => void
  setFill: (fill: boolean) => void
  play: () => Promise<void>
  pause: () => void
  seek: (t: number) => void
  setRate: (rate: number) => void
  state: () => PlayerState
  /** Back to the start, paused, every clip let go. The song stays loaded. */
  stop: () => void
  /** Let everything go: the song too. */
  unload: () => void
  onChange: (fn: (s: PlayerState) => void) => () => void
  onEnded: (fn: () => void) => () => void
  destroy: () => void
}

export function createPlayer(deps: PlayerDeps): Player {
  const box = document.createElement('div')
  box.className = 'phpmv-screen'
  const audio = document.createElement('audio')
  audio.preload = 'auto'
  const note = document.createElement('div')
  note.className = 'phpmv-screen-note'
  box.append(note)

  const decks: Deck[] = []
  for (let i = 0; i < DECKS; i++) {
    const el = document.createElement('video')
    el.muted = true
    el.playsInline = true
    el.preload = 'auto'
    el.disablePictureInPicture = true
    el.className = 'phpmv-deck'
    const deck: Deck = { el, cut: -1, video: null, primed: false }
    el.addEventListener('error', () => {
      // Emptying a deck (release) can report an error too: only a real clip counts.
      if (!deck.video || !el.getAttribute('src'))
        return
      deps.unplayable(deck.video, el.error?.message || 'it would not play')
      failed.add(deck.video)
      release(deck)
    })
    decks.push(deck)
    box.append(el)
  }

  let cuts: readonly Cut[] = []
  let duration = 0
  let rate = 1
  let shown: Deck | null = null
  let raf = 0
  let lastEmit = 0
  let lastCut = -2
  let destroyed = false
  const opens = new Map<string, Open>()
  /** Clips that failed in this player: their cuts hold the cut before. */
  const failed = new Set<string>()
  const changeFns = new Set<(s: PlayerState) => void>()
  const endFns = new Set<() => void>()

  const state = (): PlayerState => ({
    time: audio.currentTime || 0,
    duration: duration || audio.duration || 0,
    playing: !audio.paused && !audio.ended,
    cut: shown ? shown.cut : -1,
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

  /** Close what no deck and no upcoming cut needs. */
  function closeUnused(wanted: Set<string>) {
    for (const d of decks) {
      if (d.video)
        wanted.add(d.video)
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
    d.primed = false
    d.video = null
    d.el.pause()
    d.el.removeAttribute('src')
    d.el.load()
    if (shown === d)
      shown = null
  }

  function assign(d: Deck, index: number, now: number, current: boolean): boolean {
    const cut = cuts[index]
    const h = handleFor(cut.video)
    if (!h)
      return false
    if (d.video !== cut.video) {
      d.el.src = h.url
      d.video = cut.video
    }
    d.cut = index
    d.primed = false
    d.el.pause()
    d.el.playbackRate = cut.rate * rate
    const park = current ? sourceTimeAt(cut, now) : prerollFrom(cut, PREROLL) ?? cut.from
    d.el.currentTime = Math.max(0, park)
    return true
  }

  function showDeck(d: Deck) {
    if (shown === d)
      return
    shown = d
    for (const x of decks)
      x.el.classList.toggle('phpmv-on', x === d)
  }

  // ─── The frame loop ──────────────────────────────────────────────────────
  function tick() {
    raf = requestAnimationFrame(tick)
    // Off the page (it left the stage): nothing to show, so nothing to open.
    if (!cuts.length || !audio.src || !box.isConnected)
      return
    const t = audio.currentTime
    const playing = !audio.paused && !audio.ended
    const i = Math.max(0, cutIndexAt(cuts, t))
    const want = window(cuts, i, AHEAD).filter(k => !failed.has(cuts[k].video))

    // Decks holding cuts no longer wanted are free, except the one on screen
    // until the cut playing has a deck that can take over.
    const current = decks.find(d => d.cut === i)
    const currentReady = !!current && current.el.readyState >= 2
    for (const d of decks) {
      if (d.cut >= 0 && !want.includes(d.cut) && !(d === shown && !currentReady))
        d.cut = -1
    }
    for (const k of want) {
      if (decks.some(d => d.cut === k))
        continue
      const free = decks.find(d => d.cut < 0 && d !== shown) ?? decks.find(d => d.cut < 0)
      if (!free)
        break
      assign(free, k, t, k === i)
    }

    const cur = decks.find(d => d.cut === i)
    if (cur && cur.el.readyState >= 2)
      showDeck(cur)

    for (const d of decks) {
      if (d.cut < 0) {
        if (d !== shown || !playing)
          d.el.pause()
        continue
      }
      const cut = cuts[d.cut]
      if (d === shown && d.cut === i) {
        // On screen: follow the audio.
        const expected = sourceTimeAt(cut, t)
        const drift = d.el.currentTime - expected
        if (!playing) {
          if (!d.el.paused)
            d.el.pause()
          if (Math.abs(drift) > 0.04 && !d.el.seeking)
            d.el.currentTime = Math.max(0, expected)
          continue
        }
        const c = correction(drift)
        if (c.seek && !d.el.seeking)
          d.el.currentTime = Math.max(0, expected)
        d.el.playbackRate = cut.rate * rate * c.factor
        if (d.el.paused)
          d.el.play().catch(() => {})
      }
      else if (d === shown) {
        // Held over: the cut playing isn't ready yet; keep this one moving.
        if (playing && d.el.paused)
          d.el.play().catch(() => {})
        if (!playing)
          d.el.pause()
      }
      else if (d.cut === i + 1 && playing && cut.start - t <= PREROLL && d.el.readyState >= 2) {
        if (!d.primed) {
          const at = sourceTimeAt(cut, t)
          if (at >= 0 && Math.abs(d.el.currentTime - at) > 0.08)
            d.el.currentTime = at
          d.el.playbackRate = cut.rate * rate
          d.el.play().catch(() => {})
          d.primed = true
        }
      }
      else if (!d.el.paused) {
        d.el.pause()
        d.primed = false
      }
    }

    const wanted = new Set(want.map(k => cuts[k].video))
    closeUnused(wanted)

    setNote(shown ? '' : 'Loading the clips…')
    const now = performance.now()
    const cutNow = shown ? shown.cut : -1
    if (now - lastEmit > 250 || cutNow !== lastCut) {
      lastEmit = now
      lastCut = cutNow
      emit()
    }
  }

  function startLoop() {
    if (!raf)
      raf = requestAnimationFrame(tick)
  }

  function resetDecks() {
    for (const d of decks)
      release(d)
    shown = null
    closeUnused(new Set())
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
      duration = dur
      if (audio.src !== src)
        audio.src = src
      audio.currentTime = 0
      setNote(list.length ? '' : 'Plan a PMV to see it here.')
      startLoop()
      emit()
    },
    setCuts(list) {
      const before = cuts
      cuts = list
      // A deck whose cut changed reloads on the next frame.
      for (const d of decks) {
        if (d.cut >= 0 && before[d.cut] !== list[d.cut]) {
          d.cut = -1
          d.primed = false
        }
      }
      if (shown && shown.cut < 0)
        shown = null
      if (!list.length)
        setNote('Plan a PMV to see it here.')
      emit()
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
      for (const d of decks)
        d.primed = false
      emit()
    },
    setRate(r) {
      rate = Math.max(0.25, Math.min(4, r))
      audio.playbackRate = rate
      emit()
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
      cancelAnimationFrame(raf)
      raf = 0
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
      resetDecks()
      for (const o of opens.values())
        o.handle?.close()
      opens.clear()
      changeFns.clear()
      endFns.clear()
      box.remove()
    },
  }
}
