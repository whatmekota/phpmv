import type { Caption } from './captions'
import type { Codecs, Tap } from './codecs'
import type { FxPlay } from './fx'
import type { Cut } from './planner'
import type { Player, PlayerView } from './player'
import type { ExportFormat, ExportFps, ExportSize, Look, Rect } from './render'
import type { MediaHandle } from './types'
import { clipLimiter } from './bus'
import { openCodecs, openTap } from './codecs'
import { createPlayer } from './player'
import { AUDIO_BITRATE, avcCodecs, captionLook, createSongClock, EXPORT_SIZES, fitRect, frameAt, fxLook, median, onScreen, panelRect, placeSound, PLAIN, recorderBitrate, songOffset, videoBitrate, wrapWords } from './render'

/**
 * The export: the PMV recorded to a video file, in real time.
 *
 * A player of its own (the page's, off the page) plays the plan exactly as
 * the page does: the same decks taking turns, the same lead-ins and
 * corrections, the song as the clock. What it has on screen (player.view)
 * is drawn onto a canvas at the export's size, with the transitions and
 * captions drawn as the page animates them (render.ts).
 *
 * Where WebCodecs has H.264 and AAC encoders (Electron), they make the file
 * (codecs.ts): frame n is the picture at n / fps seconds of song, drawn when
 * the song gets there and stamped with exactly that time, and the sound (the
 * song, and the clip on screen at the Clip sound level, mixed in WebAudio)
 * is taken off the mix and placed by the song's time too. The frames are
 * evenly spaced whatever the screen's refresh rate, and the song starts at
 * the file's start, so the device script goes beside it as it is.
 *
 * Elsewhere a MediaRecorder records the canvas and the mix as they play. Its
 * file starts a moment before the song does (the recorder has to be running
 * first): that moment is measured, and the device script saved with the
 * video is moved by it, so the two line up.
 */

export interface ExportJob {
  /** The song, or the PMV's sound: a URL an <audio> plays. */
  src: string
  cuts: readonly Cut[]
  /** Seconds. */
  duration: number
  fx: readonly (readonly FxPlay[])[]
  flashColor: string
  captions: readonly { c: Caption, end: number }[]
  /** Reduce flashing: no flashing caption entrances. */
  calm: boolean
  fill: boolean
  /** The clips' own sound under the song, 0–2. */
  clipSound: number
  /** Each clip's own level by library id, a factor (0 muted; over 1 turned up or evened out); a clip not in it at 1. */
  clipLevels?: ReadonlyMap<string, number>
  size: ExportSize
  fps: ExportFps
  format: ExportFormat
  /** The page's font, and its accent (the glow captions). */
  font: string
  accent: string
}

export interface ExportProgress {
  phase: 'opening' | 'recording' | 'finishing'
  /** Song seconds recorded. */
  time: number
  duration: number
}

export interface ExportResult {
  blob: Blob
  /** The recorder's own type (it may name the codecs' levels). */
  mime: string
  /** How long after the file's start the song starts, ms: the script moves by this. */
  offsetMs: number
  /** Seconds of song where a cut's clip wasn't ready and the shot before stayed on. */
  lateS: number
  /** Clips that wouldn't play here (library ids), left out. */
  skipped: string[]
}

export interface ExportRun {
  /** What is being recorded, for a preview. */
  canvas: HTMLCanvasElement
  /** The video, or null when cancelled. */
  done: Promise<ExportResult | null>
  cancel: () => void
}

export interface ExportDeps {
  open: (video: string) => Promise<MediaHandle | null>
  log: (...args: unknown[]) => void
  onProgress: (p: ExportProgress) => void
}

/**
 * How far ahead of the song the picture runs for a MediaRecorder, seconds.
 * Measured in Electron 44 at 1080p: a flash on a cut reached the file 50 to
 * 66 ms after its beat in the sound (the same with frames stamped as they
 * were drawn), so the picture is drawn this much ahead; a hair early is less
 * noticeable than late. With WebCodecs every frame carries its song time,
 * so there the picture runs with the song.
 */
const PICTURE_LEAD = 0.05
/** How long to wait for the first clips before recording anyway, ms. */
const OPEN_TIMEOUT = 20_000
/** The reference width the page's px lengths (shake, blur, caption outlines) are for. */
const REF = 1000
/** The mix's rate, which the AAC encoder takes everywhere. */
const SAMPLE_RATE = 48_000

export function startExport(job: ExportJob, deps: ExportDeps): ExportRun {
  const { width: W, height: H } = EXPORT_SIZES[job.size]
  const k = W / REF
  const fps = job.fps
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  canvas.className = 'phpmv-export-canvas'
  const g = canvas.getContext('2d', { alpha: false })!
  g.fillStyle = '#000'
  g.fillRect(0, 0, W, H)

  // Made at once, from the click that started the export (it may not be allowed to start later).
  const ac = new AudioContext({ sampleRate: SAMPLE_RATE })
  // The player's stage: on the document (so it runs whatever page is open),
  // out of sight, and never in the way.
  const holder = document.createElement('div')
  holder.setAttribute('aria-hidden', 'true')
  holder.style.cssText = 'position:fixed;left:-20000px;top:0;width:640px;height:360px;overflow:hidden;pointer-events:none;'
  document.body.append(holder)

  const gains: GainNode[] = []
  const lastGain: number[] = []
  const skipped: string[] = []
  /** Made once it's known which way the file is made: the picture's lead depends on it. */
  let player: Player | null = null
  // The MediaRecorder way.
  let rec: MediaRecorder | null = null
  let stream: MediaStream | null = null
  let videoTrack: CanvasCaptureMediaStreamTrack | null = null
  const chunks: Blob[] = []
  // The WebCodecs way.
  let codecs: Codecs | null = null
  let tap: Tap | null = null

  let raf = 0
  let timer = 0
  let cancelled = false
  let finished = false
  /** When the recording started, and estimates of when the song did (performance.now() ms). */
  let recStart = 0
  const songStarts: number[] = []
  let lateS = 0
  let lastT = 0
  let lastProgress = 0
  /** The cut on screen, and the song time it came on (its transitions run from there). */
  let fxCut = -1
  let fxFrom = 0
  let phase: ExportProgress['phase'] = 'opening'
  /** The song's length, as the file has it (known once it is loaded). */
  let songLen = job.duration
  const report = (force = false) => {
    const now = performance.now()
    if (!force && now - lastProgress < 250)
      return
    lastProgress = now
    deps.onProgress({ phase, time: Math.min(lastT, job.duration), duration: job.duration })
  }

  // ─── Drawing ─────────────────────────────────────────────────────────────
  function drawDeck(el: HTMLVideoElement, box: Rect, cover: boolean) {
    g.fillStyle = '#000'
    g.fillRect(box.x, box.y, box.w, box.h)
    if (el.readyState < 2 || !el.videoWidth || !el.videoHeight)
      return
    const f = fitRect(el.videoWidth, el.videoHeight, box, cover)
    g.save()
    g.beginPath()
    g.rect(box.x, box.y, box.w, box.h)
    g.clip()
    g.drawImage(el, f.sx, f.sy, f.sw, f.sh, f.dx, f.dy, f.dw, f.dh)
    g.restore()
  }

  /**
   * A deck, or a split screen's decks, as the page lays them out. `whole`:
   * the full frame whatever its cut (a deck fading out under the next one
   * leaves its panel, as on the page).
   */
  function drawPicture(v: PlayerView, list: { deck: number, cut: number }[], look: Look, whole = false) {
    g.save()
    if (look.scale !== 1 || look.dx || look.dy) {
      g.translate(W / 2 + look.dx * k, H / 2 + look.dy * k)
      g.scale(look.scale, look.scale)
      g.translate(-W / 2, -H / 2)
    }
    const filters: string[] = []
    if (look.rgb > 0.05) {
      const x = (look.rgb * k).toFixed(1)
      const a = (0.85 * look.rgbAlpha).toFixed(3)
      filters.push(`drop-shadow(${x}px 0 rgba(255,0,60,${a})) drop-shadow(-${x}px 0 rgba(0,220,255,${a}))`)
    }
    if (look.blur > 0.05)
      filters.push(`blur(${(look.blur * k).toFixed(1)}px)`)
    if (filters.length)
      g.filter = filters.join(' ')
    for (const { deck, cut } of list) {
      const c = job.cuts[cut]
      const panels = c?.panels ?? 1
      const split = panels > 1 && !whole
      const box = split ? panelRect(W, H, c.panel ?? 0, panels) : { x: 0, y: 0, w: W, h: H }
      drawDeck(v.decks[deck], box, job.fill || split)
    }
    g.restore()
  }

  function drawCaptions(t: number) {
    const size = Math.round(0.09 * W)
    for (const { c, end } of job.captions) {
      if (c.at > t + 1e-3 || t >= end || !c.text.trim())
        continue
      const look = captionLook(c.anim, (t - c.at) * 1000, job.calm)
      if (look.alpha <= 0.01)
        continue
      g.save()
      g.font = `900 ${size}px ${job.font}`
      g.letterSpacing = `${(0.03 * size).toFixed(1)}px`
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      const lines = wrapWords(c.text.toUpperCase(), 0.9 * W, s => g.measureText(s).width)
      const lh = 1.05 * size
      const blockH = lines.length * lh
      // Top 7% down, bottom 9% up, or the middle: as the page places them.
      const top = c.pos === 'top' ? 0.07 * H : c.pos === 'bottom' ? H - 0.09 * H - blockH : (H - blockH) / 2
      const cx = W / 2
      const cy = top + blockH / 2
      g.globalAlpha = look.alpha
      g.translate(cx + look.dx * k, cy + look.dy * k)
      g.rotate(look.rot)
      g.scale(look.scale, look.scale)
      const each = (fn: (line: string, y: number) => void) => lines.forEach((line, i) => fn(line, -blockH / 2 + lh * (i + 0.5)))
      const shadow = (color: string, blur: number, dy = 0) => {
        g.shadowColor = color
        g.shadowBlur = blur * k
        g.shadowOffsetX = 0
        g.shadowOffsetY = dy * k
      }
      if (c.style === 'outline') {
        shadow('rgba(0,0,0,.6)', 14)
        g.strokeStyle = '#fff'
        g.lineWidth = 3 * k
        g.lineJoin = 'round'
        each((line, y) => g.strokeText(line, 0, y))
      }
      else if (c.style === 'glow') {
        g.fillStyle = '#fff'
        for (const [color, blur, dy] of [['rgba(0,0,0,.6)', 2, 2], [job.accent, 36, 0], [job.accent, 18, 0], [job.accent, 6, 0]] as const) {
          shadow(color, blur, dy)
          each((line, y) => g.fillText(line, 0, y))
        }
      }
      else {
        // Impact: white on a black outline, a drop shadow and a dark haze.
        g.fillStyle = '#fff'
        shadow('rgba(0,0,0,.75)', 18)
        each((line, y) => g.fillText(line, 0, y))
        shadow('#000', 0, 3)
        each((line, y) => g.fillText(line, 0, y))
        shadow('transparent', 0)
        g.strokeStyle = '#000'
        g.lineWidth = 2 * k
        g.lineJoin = 'round'
        each((line, y) => g.strokeText(line, 0, y))
        each((line, y) => g.fillText(line, 0, y))
      }
      g.restore()
    }
  }

  function draw(t: number) {
    const v = player!.view()
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.globalAlpha = 1
    g.filter = 'none'
    g.fillStyle = '#000'
    g.fillRect(0, 0, W, H)
    const cut = v.shown.length ? Math.min(...v.shown.map(s => s.cut)) : -1
    if (cut !== fxCut) {
      fxCut = cut
      fxFrom = t
    }
    const list = cut >= 0 ? job.fx[cut] ?? [] : []
    const split = v.shown.length > 1
    const look = list.length ? fxLook(list, (t - fxFrom) * 1000, !split && !!v.under) : PLAIN
    if (look.fade < 1 && v.under) {
      drawPicture(v, [v.under], PLAIN, true)
      g.globalAlpha = look.fade
    }
    if (v.shown.length)
      drawPicture(v, v.shown, look)
    g.globalAlpha = 1
    if (look.flash > 0.005) {
      g.globalAlpha = Math.min(1, look.flash)
      g.fillStyle = job.flashColor
      g.fillRect(0, 0, W, H)
      g.globalAlpha = 1
    }
    drawCaptions(t)
    keepUp(v, look.fade < 1)
  }

  /**
   * The decks playing out of sight, each asked for its frame (a VideoFrame,
   * let go at once) as often as the ones drawn. A clip nobody draws has its
   * frames taken off only four times a second, so its decoder waits; when
   * its cut came it gave drawImage a frame up to 25 behind, or the same one
   * for 200 ms, while it caught up.
   */
  function keepUp(v: PlayerView, under: boolean) {
    if (typeof VideoFrame !== 'function')
      return
    v.decks.forEach((el, i) => {
      if (el.paused || el.readyState < 2 || v.shown.some(s => s.deck === i) || (under && v.under?.deck === i))
        return
      try {
        new VideoFrame(el).close()
      }
      catch {}
    })
  }

  /** The song time `t` counted as recorded: a cut whose clip isn't up yet (the shot before stays on) counts as late. */
  function track(song: number, t: number, playing: boolean) {
    const want = onScreen(job.cuts, t)[0]?.cut ?? -1
    const showing = player!.view().shown
    if (playing && want >= 0 && !showing.some(x => x.cut === want) && song > lastT)
      lateS += song - lastT
    lastT = Math.max(lastT, song)
    report()
    // The song may stop short of its end (a decoder giving up): finish anyway.
    if (!playing && song >= songLen - 0.25)
      void finish()
  }

  /**
   * The MediaRecorder way: drawn only as often as the file has frames.
   * Drawing at the screen's rate (144 a second on some) kept the GPU so busy
   * that frames queued up on their way to the encoder, and the last seconds
   * of them were still queued when the recording stopped.
   */
  let nextFrame = 0
  const interval = 1000 / fps
  function recorderFrame(now: number) {
    if (now + 1 < nextFrame)
      return
    nextFrame = Math.max(nextFrame + interval, now + interval / 2)
    const s = player!.state()
    const song = s.time
    // The picture's time: the song's, run ahead as the player runs its decks.
    const t = song + (s.playing ? PICTURE_LEAD : 0)
    draw(t)
    videoTrack!.requestFrame()
    if (phase !== 'recording')
      return
    if (s.playing && song > 0.1 && songStarts.length < 90)
      songStarts.push(performance.now() - song * 1000)
    track(song, t, s.playing)
  }

  // ─── The WebCodecs way ───────────────────────────────────────────────────
  /** The next frame of the file to make. */
  let next = 0
  /** The last frame of the file (the song's end). */
  let lastFrame = Infinity
  /** Readings of the AudioContext's time minus the song's, while it plays, and the offset they settle on. */
  const readings: number[] = []
  let offset: number | null = null
  /** Captured blocks of the mix waiting for the offset to be known, by context frame. */
  const waiting: { at: number, planes: Float32Array[] }[] = []
  /** Frames of sound in the file so far, and where it ends. */
  let written = 0
  let soundEnd = Infinity

  function silence(frames: number) {
    // In pieces, so a long gap isn't one huge block.
    while (frames > 0) {
      const n = Math.min(frames, SAMPLE_RATE)
      codecs!.sound([new Float32Array(n), new Float32Array(n)], written)
      written += n
      frames -= n
    }
  }

  /** The captured sound into the file, each block where the song's time puts it. */
  function placeWaiting() {
    if (offset === null || !codecs)
      return
    const shift = Math.round(offset * SAMPLE_RATE)
    for (const b of waiting) {
      const p = placeSound(b.at - shift, b.planes[0].length, written, soundEnd)
      if (p.pad)
        silence(p.pad)
      if (p.take) {
        codecs.sound(b.planes.map(x => x.subarray(p.skip, p.skip + p.take)), written)
        written += p.take
      }
    }
    waiting.length = 0
  }

  /**
   * Frames are drawn on a timer, each at its own moment of the song, not at
   * the screen's refreshes. A clip off the page gives drawImage the frame
   * for the time since it was last drawn: drawn at a 144 Hz screen's beats
   * (7, 14 or 21 ms apart, by turns), a clip playing at its own speed showed
   * the same frame twice and then skipped one, nine times a second. Drawn
   * every 1/fps, the clip steps a frame at a time.
   */
  const clock = createSongClock()
  // The timer is set from a message, so it isn't a nested one (those wait at least 4 ms).
  const wake = new MessageChannel()
  let wakeAt = 0
  wake.port1.onmessage = () => {
    if (!finished && !cancelled)
      timer = window.setTimeout(loop, Math.max(0, wakeAt - performance.now()))
  }
  const sleepUntil = (at: number) => {
    wakeAt = at
    wake.port2.postMessage(0)
  }

  /** Frame `n`: the decks settled at its moment, drawn, and stamped with it. */
  function make(c: Codecs, n: number) {
    const t = n / fps
    player!.tick(t)
    draw(t)
    c.frame(canvas, n)
  }

  function loop() {
    timer = 0
    const c = codecs
    if (!player || !c || finished || cancelled)
      return
    const now = performance.now()
    const s = player.state()
    if (phase !== 'recording' || !s.playing) {
      // Opening (the first clips loading), or the song not going: the decks, and the preview.
      player.tick()
      draw(s.time)
      if (phase === 'recording')
        track(s.time, s.time, s.playing)
      sleepUntil(now + interval)
      return
    }
    clock.read(now, s.time)
    if (s.time > 0.25) {
      readings.push(ac.currentTime - s.time)
      offset = songOffset(readings, offset)
      placeWaiting()
    }
    // The steadied clock, but never well ahead of the song (it may have stalled).
    const t = Math.min(clock.at(now)!, s.time + 0.05)
    const due = Math.min(frameAt(t, fps), lastFrame)
    if (due >= next) {
      if (!c.started)
        make(c, next++)
      // Moments that passed without a draw (the page was busy): the picture before held for them.
      while (next < due)
        c.hold(next++)
      if (next === due)
        make(c, next++)
    }
    // Late or not as drawn: the cut its last frame should show.
    if (next > 0)
      track(s.time, (next - 1) / fps, true)
    sleepUntil(Math.max(now + 1, clock.when(next / fps)!))
  }

  function frame(now: number) {
    raf = requestAnimationFrame(frame)
    recorderFrame(now)
  }

  // ─── Running ─────────────────────────────────────────────────────────────
  let resolveDone!: (r: ExportResult | null) => void
  let rejectDone!: (err: Error) => void
  const done = new Promise<ExportResult | null>((res, rej) => {
    resolveDone = res
    rejectDone = rej
  })

  function cleanup() {
    cancelAnimationFrame(raf)
    raf = 0
    clearTimeout(timer)
    wake.port1.close()
    timer = 0
    player?.destroy()
    holder.remove()
    for (const tr of stream?.getTracks() ?? [])
      tr.stop()
    tap?.stop()
    codecs?.close()
    void ac.close().catch(() => {})
  }

  function stopRecorder() {
    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop()
      }
      catch {}
    }
  }

  async function finish() {
    if (finished || cancelled)
      return
    finished = true
    phase = 'finishing'
    report(true)
    if (codecs) {
      await finishCodecs(codecs)
      return
    }
    // The last frames in (the song's end held a moment), then stop.
    await new Promise(r => setTimeout(r, 300))
    const stopped = new Promise<void>(res => rec!.addEventListener('stop', () => res(), { once: true }))
    if (rec!.state !== 'inactive')
      rec!.stop()
    await stopped
    cleanup()
    if (cancelled)
      return
    const sorted = [...songStarts].sort((a, b) => a - b)
    const songStart = sorted.length ? sorted[Math.floor(sorted.length / 2)] : recStart
    resolveDone({
      // A plain type: the save dialog files it under it ("video/mp4", not its codecs).
      blob: new Blob(chunks, { type: `video/${job.format.ext}` }),
      mime: rec!.mimeType || job.format.mime,
      offsetMs: Math.max(0, Math.round(songStart - recStart)),
      lateS,
      skipped,
    })
  }

  async function finishCodecs(c: Codecs) {
    try {
      // The picture at the song's end held to the last frame.
      const end = Math.max(1, Math.ceil(songLen * fps - 1e-6))
      if (!c.started) {
        draw(next / fps)
        c.frame(canvas, next++)
      }
      while (next < end)
        c.hold(next++)
      // The sound to the song's end: the tap's last blocks are still on their way.
      soundEnd = Math.round(songLen * SAMPLE_RATE)
      offset ??= readings.length ? median(readings) : null
      const until = performance.now() + 1500
      while (!cancelled && written < soundEnd && performance.now() < until) {
        placeWaiting()
        if (written < soundEnd)
          await new Promise(r => setTimeout(r, 40))
      }
      if (cancelled)
        return
      placeWaiting()
      silence(soundEnd - written)
      const r = await c.finish()
      cleanup()
      if (cancelled)
        return
      deps.log(`export: ${c.label}; ${next} frames${r.dropped ? `, ${r.dropped} left out (the encoder fell behind)` : ''}; the song started ${(offset ?? 0).toFixed(3)} s into the mix`)
      resolveDone({ blob: r.blob, mime: r.mime, offsetMs: 0, lateS, skipped })
    }
    catch (err) {
      finished = false
      fail(err)
    }
  }

  function fail(err: unknown) {
    if (finished || cancelled)
      return
    finished = true
    stopRecorder()
    cleanup()
    rejectDone(err instanceof Error ? err : new Error(String(err)))
  }

  /** The player, and the song and clips into the mix (`into`: the recorder's stream, or the tap). */
  function makePlayer(lead: number, into: AudioNode, manual: boolean) {
    const p = createPlayer({
      open: deps.open,
      unplayable(video, why) {
        if (!skipped.includes(video))
          skipped.push(video)
        deps.log(`export: ${video} left out (${why})`)
      },
      log: deps.log,
      gain(i, level) {
        const node = gains[i]
        if (!node || lastGain[i] === level)
          return
        lastGain[i] = level
        // A few ms of ramp: a cut in the sound without a click.
        node.gain.setTargetAtTime(level, ac.currentTime, 0.004)
      },
      cors: true,
      lead,
      manual,
    })
    holder.append(p.el)
    const view0 = p.view()
    ac.createMediaElementSource(view0.audio).connect(into)
    // The clips through a limiter of their own: one turned up past 100%, or evened out, bends instead of clipping.
    const clipsOut = clipLimiter(ac, into)
    view0.decks.forEach((el, i) => {
      // A clip off its own speed (fitted to the beat, or pulled onto its cut)
      // keeping its pitch has its sound stretched, and its clock, which picks
      // the frame drawImage gets, then lurches: at 1.7% fast it showed a frame
      // twice and skipped the next 8 to 13 times a second. Resampled instead
      // (the clip sound a shade higher or lower), it steps evenly.
      el.preservesPitch = false
      const node = ac.createGain()
      node.gain.value = 0
      ac.createMediaElementSource(el).connect(node).connect(clipsOut)
      gains[i] = node
    })
    p.setFx(job.fx, job.flashColor)
    p.setFill(job.fill)
    p.setVolume(1, false)
    p.setClipSound(job.clipSound)
    p.setClipLevels(job.clipLevels ?? new Map())
    p.onEnded(() => void finish())
    return p
  }

  /** WebCodecs and a tap on the mix, or null to record with a MediaRecorder. */
  async function openWebCodecs(): Promise<{ codecs: Codecs, tap: Tap } | null> {
    // Only for an MP4: the file is saved under the format the page picked.
    if (job.format.ext !== 'mp4')
      return null
    let c: Codecs | null = null
    try {
      c = await openCodecs({
        width: W,
        height: H,
        fps,
        video: avcCodecs(job.size, fps),
        bitrate: videoBitrate(job.size, fps),
        sampleRate: SAMPLE_RATE,
        audioBitrate: AUDIO_BITRATE,
        onError: err => fail(err),
        log: deps.log,
      }, canvas)
      if (!c)
        return null
      const t = await openTap(ac, (at, planes) => {
        // Before the recording starts the song isn't playing: nothing of it to keep.
        if (phase === 'opening')
          return
        waiting.push({ at, planes })
        placeWaiting()
      })
      if (!t) {
        c.close()
        return null
      }
      return { codecs: c, tap: t }
    }
    catch (err) {
      deps.log('export: WebCodecs not used:', err)
      c?.close()
      return null
    }
  }

  void (async () => {
    try {
      report(true)
      await ac.resume()
      const wc = await openWebCodecs()
      if (cancelled) {
        wc?.codecs.close()
        wc?.tap.stop()
        return
      }
      if (wc) {
        codecs = wc.codecs
        tap = wc.tap
        player = makePlayer(0, tap.input, true)
        deps.log(`export: ${codecs.label}`)
      }
      else {
        const dest = ac.createMediaStreamDestination()
        player = makePlayer(PICTURE_LEAD, dest, false)
        // A frame only when asked for (requestFrame), one per frame of the file:
        // left to take them itself at the file's rate, it missed one in eight.
        videoTrack = canvas.captureStream(0).getVideoTracks()[0] as CanvasCaptureMediaStreamTrack
        stream = new MediaStream([videoTrack, ...dest.stream.getAudioTracks()])
        rec = new MediaRecorder(stream, {
          mimeType: job.format.mime,
          videoBitsPerSecond: recorderBitrate(job.size, job.fps),
          audioBitsPerSecond: AUDIO_BITRATE,
        })
        rec.ondataavailable = (e) => {
          if (e.data.size)
            chunks.push(e.data)
        }
        rec.addEventListener('error', (e) => {
          const err = (e as Event & { error?: DOMException }).error
          fail(new Error(`The recording stopped: ${err?.message || 'the recorder failed'}.`))
        })
      }
      player.load(job.src, job.cuts, job.duration)
      if (codecs)
        loop()
      else
        raf = requestAnimationFrame(frame)
      // The first clips up and the song ready to go, before the recording starts.
      const until = performance.now() + OPEN_TIMEOUT
      while (!cancelled && performance.now() < until && (player.state().cut < 0 || player.view().audio.readyState < 3))
        await new Promise(r => setTimeout(r, 50))
      if (cancelled)
        return
      const audio = player.view().audio
      if (audio.error)
        throw new Error('The sound would not play.')
      if (Number.isFinite(audio.duration) && audio.duration > 0)
        songLen = audio.duration
      if (codecs) {
        lastFrame = Math.max(0, Math.ceil(songLen * fps - 1e-6) - 1)
        soundEnd = Math.round(songLen * SAMPLE_RATE)
      }
      if (rec) {
        // The file's time 0 is when the recorder is started, not when it says
        // so (its start event comes a few hundred ms later): measured in
        // Electron 44, the song lands within a few ms of this estimate.
        const started = new Promise<void>(res => rec!.addEventListener('start', () => res(), { once: true }))
        recStart = performance.now()
        rec.start(1000)
        await started
      }
      phase = 'recording'
      report(true)
      await player.play()
      if (!player.state().playing && !finished)
        throw new Error('The sound would not play.')
    }
    catch (err) {
      fail(err)
    }
  })()

  return {
    canvas,
    done,
    cancel() {
      if (cancelled || finished)
        return
      cancelled = true
      stopRecorder()
      cleanup()
      resolveDone(null)
    },
  }
}
