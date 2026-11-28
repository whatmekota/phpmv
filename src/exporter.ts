import type { Caption } from './captions'
import type { Codecs, Tap } from './codecs'
import type { DrawInput } from './compose'
import type { FastClip } from './fast'
import type { BeatHit, FxPlay } from './fx'
import type { Cut } from './planner'
import type { Player, PlayerView } from './player'
import type { ExportFormat, ExportFps, ExportSize } from './render'
import type { Source } from './scene'
import type { MediaHandle } from './types'
import { clipLimiter } from './bus'
import { openCodecs, openTap } from './codecs'
import { createCompositor } from './compose'
import { decodeSong, FrameReader, mixSound, openClip } from './fast'
import { MAX_DECKS } from './lanes'
import { frameCount, upcoming } from './offline'
import { createPlayer } from './player'
import { AUDIO_BITRATE, avcCodecs, captionLook, createSongClock, EXPORT_SIZES, frameAt, median, onScreen, placeSound, recorderBitrate, songOffset, videoBitrate, wrapWords } from './render'
import { frameFor, laneOf, leadIn, sceneAt } from './scene'
import { sourceTimeAt } from './schedule'

/**
 * The export: the PMV made into a video file, fast where it can be.
 *
 * The fast way (where WebCodecs can decode every clip and encode H.264 and
 * AAC, as the desktop app can): nothing plays. Each clip is read in pieces
 * and decoded straight to the frame each moment needs (fast.ts), frame n
 * is drawn for n / fps seconds of song with the same compositor the page
 * draws with, and the sound is mixed offline (the song, and the clip on
 * screen at the Clip sound level). It goes as fast as the computer does,
 * usually several times faster than real time, and the song starts exactly
 * at the file's start.
 *
 * Otherwise, in real time: a player of its own (the page's, off the page) plays the plan exactly as
 * the page does: the same decks taking turns, the same lead-ins and
 * corrections, the song as the clock. What it has on screen (player.view)
 * is drawn at the export's size by the compositor the page draws with
 * (compose.ts), and the captions as the page animates them (render.ts).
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
  /** Camera moves' strength (0 for none), the beat effects and the beats. */
  camera: number
  beat: readonly FxPlay[]
  hits: readonly BeatHit[]
  /** Make: the song file itself, for the fast way to decode. */
  song?: Blob
  /** Try the fast way first (yes unless false). */
  fast?: boolean
}

export interface ExportProgress {
  phase: 'opening' | 'recording' | 'finishing'
  /** Song seconds recorded. */
  time: number
  duration: number
  /** Fast (drawn frame by frame), in real time, or not known yet. */
  mode: 'fast' | 'realtime' | null
  /** How many times faster than real time it goes (fast). */
  speed?: number
  /** Why it records in real time. */
  why?: string
  /** What it's doing while opening. */
  step?: string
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
  /** Made the fast way; else why it was recorded in real time. */
  fast: boolean
  why?: string
  /** How long it took, seconds. */
  took: number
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
  /** A clip's title, for saying which one can't go the fast way. */
  title?: (video: string) => string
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
/** The fast way: how far ahead a cut's decoder gets going, seconds of song. */
const WARM_S = 0.6

const hasWebCodecs = () => typeof VideoDecoder === 'function' && typeof VideoEncoder === 'function' && typeof AudioDecoder === 'function' && typeof AudioEncoder === 'function' && typeof OfflineAudioContext === 'function'

async function eachLimit<T>(items: readonly T[], n: number, fn: (item: T) => Promise<void>): Promise<void> {
  let i = 0
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length)
      await fn(items[i++])
  }))
}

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
  /** The picture, drawn as the page draws it; the captions go over it on the canvas above. */
  const comp = createCompositor(undefined, { log: deps.log })
  comp.resize(W, H)
  const started = performance.now()
  let mode: ExportProgress['mode'] = null
  let why: string | undefined
  let step: string | undefined
  let speed: number | undefined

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
  let phase: ExportProgress['phase'] = 'opening'
  /** The song's length, as the file has it (known once it is loaded). */
  let songLen = job.duration
  const report = (force = false) => {
    const now = performance.now()
    if (!force && now - lastProgress < 250)
      return
    lastProgress = now
    deps.onProgress({ phase, time: Math.min(lastT, job.duration), duration: job.duration, mode, speed, why, step })
  }

  // ─── Drawing ─────────────────────────────────────────────────────────────
  /** A frame: the picture by the compositor, then the captions over it. */
  function paint(input: DrawInput, t: number) {
    comp.draw(input)
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.globalAlpha = 1
    g.filter = 'none'
    g.drawImage(comp.canvas, 0, 0, W, H)
    drawCaptions(t)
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

  /** The real-time way's frame: what the player has on screen now. */
  function draw(t: number) {
    const input = player!.frame(t, W, H)
    paint(input, t)
    const drawn = new Set<unknown>([...input.cur, ...(input.other ?? [])].map(l => l.src))
    keepUp(player!.view(), drawn)
  }

  /**
   * The decks playing out of sight, each asked for its frame (a VideoFrame,
   * let go at once) as often as the ones drawn. A clip nobody draws has its
   * frames taken off only four times a second, so its decoder waits; when
   * its cut came it gave drawImage a frame up to 25 behind, or the same one
   * for 200 ms, while it caught up.
   */
  function keepUp(v: PlayerView, drawn: ReadonlySet<unknown>) {
    if (typeof VideoFrame !== 'function')
      return
    v.decks.forEach((el) => {
      if (el.paused || el.readyState < 2 || drawn.has(el))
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
    comp.destroy()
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
      fast: false,
      why,
      took: (performance.now() - started) / 1000,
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
      resolveDone({ blob: r.blob, mime: r.mime, offsetMs: 0, lateS, skipped, fast: false, why, took: (performance.now() - started) / 1000 })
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
    p.setPicture({ fill: job.fill, camera: job.camera, beat: job.beat, hits: job.hits })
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

  // ─── The fast way ────────────────────────────────────────────────────────
  /** Real time from here, and why. */
  const slow = (reason: string) => {
    why = reason
    deps.log(`export: in real time: ${reason}`)
    return null
  }

  /** The fast export, or null to record in real time instead (why says why), or 'cancelled'. */
  async function tryFast(): Promise<ExportResult | null | 'cancelled'> {
    if (job.fast === false)
      return null
    if (job.format.ext !== 'mp4' || !hasWebCodecs())
      return slow('this version of playhound can’t decode and encode video itself')
    step = 'Reading the clips…'
    report(true)
    const videos = [...new Set(job.cuts.map(c => c.video))]
    const clips = new Map<string, FastClip>()
    const bad: string[] = []
    await eachLimit(videos, 4, async (v) => {
      if (cancelled || bad.length)
        return
      const r = await openClip(v, deps.open, job.clipSound > 0 && (job.clipLevels?.get(v) ?? 1) > 0)
      if ('why' in r)
        bad.push(`“${deps.title?.(v) ?? v}” ${r.why}`)
      else
        clips.set(v, r)
    })
    const closeAll = () => {
      for (const c of clips.values())
        c.handle.close()
    }
    if (cancelled) {
      closeAll()
      return 'cancelled'
    }
    if (bad.length) {
      closeAll()
      return slow(bad[0])
    }
    step = 'Reading the song…'
    report(true)
    const song = await decodeSong(job.song ?? job.src, SAMPLE_RATE, deps.log).catch(() => null)
    if (cancelled) {
      closeAll()
      return 'cancelled'
    }
    if (!song) {
      closeAll()
      return slow('the song’s sound can’t be decoded that way here')
    }
    const length = song.duration
    songLen = length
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
        onError: err => deps.log('export: encoder:', err),
        log: deps.log,
      }, canvas)
      if (!c) {
        closeAll()
        return slow('this version of playhound can’t encode H.264 itself')
      }
      codecs = c
      step = job.clipSound > 0 ? 'Mixing the clips’ sound…' : 'Getting the sound ready…'
      report(true)
      const mix = await mixSound({ cuts: job.cuts, song, length, clipSound: job.clipSound, clipLevels: job.clipLevels ?? new Map(), clips, sampleRate: SAMPLE_RATE })
      if (cancelled)
        return 'cancelled'
      step = undefined
      mode = 'fast'
      phase = 'recording'
      report(true)
      return await drawFast(c, clips, mix, length)
    }
    catch (err) {
      if (cancelled)
        return 'cancelled'
      deps.log('export: the fast way stopped:', err)
      c?.close()
      codecs = null
      lateS = 0
      lastT = 0
      return slow(`the fast way stopped (${err instanceof Error ? err.message : String(err)})`)
    }
    finally {
      closeAll()
    }
  }

  /** Every frame drawn in turn, from the clips decoded to the moment each needs; the sound mixed already. */
  async function drawFast(c: Codecs, clips: ReadonlyMap<string, FastClip>, mix: AudioBuffer, length: number): Promise<ExportResult | 'cancelled'> {
    const total = frameCount(length, fps)
    const readers = new Map<number, FrameReader>()
    const readerFor = (lane: number) => {
      let r = readers.get(lane)
      if (!r) {
        r = new FrameReader()
        readers.set(lane, r)
      }
      return r
    }
    const planes = [mix.getChannelData(0), mix.getChannelData(1)]
    let soundAt = 0
    /** The sound up to song time `to` into the file, a second at a time (kept just ahead of the picture, so the two interleave). */
    const soundTo = (to: number) => {
      const end = Math.min(planes[0].length, Math.round(to * SAMPLE_RATE))
      while (soundAt < end) {
        const n = Math.min(SAMPLE_RATE, end - soundAt)
        c.sound([planes[0].subarray(soundAt, soundAt + n), planes[1].subarray(soundAt, soundAt + n)], soundAt)
        soundAt += n
      }
    }
    const warmed = new Set<number>()
    const t0 = performance.now()
    try {
      for (let n = 0; n < total; n++) {
        if (cancelled)
          return 'cancelled'
        // The picture in the middle of the frame's time on screen: a cut shows on the frame nearest its beat.
        const t = (n + 0.5) / fps
        const sc = sceneAt(job.cuts, job.fx, t)
        const need: number[] = []
        for (const grp of [sc.cur, sc.prev, sc.next]) {
          for (let k = 0; grp && k < grp.n; k++)
            need.push(grp.first + k)
        }
        const busy = new Map<number, number>()
        const frames = new Map<number, Source>()
        await Promise.all(need.map(async (i) => {
          const cut = job.cuts[i]
          const lane = laneOf(cut, i, MAX_DECKS)
          // One decoder per deck, as the player has one element per deck: a deck wanted twice at once shows only the first.
          if (busy.has(lane))
            return
          busy.set(lane, i)
          const clip = clips.get(cut.video)
          if (!clip)
            return
          const r = readerFor(lane)
          r.used = t
          const f = await r.at(clip, Math.max(0, sourceTimeAt(cut, t)))
          if (f)
            frames.set(i, { src: f, vw: f.displayWidth, vh: f.displayHeight, slot: lane })
        }))
        // The next cuts' decoders get going now, while this frame is drawn and encoded.
        for (const i of upcoming(job.cuts, t, WARM_S)) {
          const cut = job.cuts[i]
          const lane = laneOf(cut, i, MAX_DECKS)
          if (warmed.has(i) || busy.has(lane))
            continue
          const clip = clips.get(cut.video)
          if (!clip)
            continue
          warmed.add(i)
          const r = readerFor(lane)
          r.used = t
          void r.at(clip, Math.max(0, sourceTimeAt(cut, cut.start - leadIn(job.fx[i]) / 1000))).catch(() => {})
        }
        const input = frameFor(job.cuts, sc, t, i => frames.get(i) ?? null, { width: W, height: H, fill: job.fill, camera: job.camera, flashColor: job.flashColor, beat: job.beat, hits: job.hits })
        paint(input, t)
        if (sc.cur && !input.cur.length)
          lateS += 1 / fps
        soundTo(t + 1)
        await c.ready(4)
        c.frame(canvas, n)
        lastT = t
        const wall = (performance.now() - t0) / 1000
        speed = wall > 0.5 ? t / wall : undefined
        report()
        if (n % 30 === 0) {
          // A deck not used for a while lets its decoder go.
          for (const r of readers.values()) {
            if (t - r.used > 3)
              r.sleep()
          }
          // A breath for the page now and then.
          await new Promise(r => setTimeout(r, 0))
        }
      }
      soundTo(length)
      phase = 'finishing'
      lastT = length
      report(true)
      const r = await c.finish()
      deps.log(`export: fast, ${total} frames in ${((performance.now() - t0) / 1000).toFixed(1)} s (${speed?.toFixed(2)}× real time); ${c.label}`)
      finished = true
      cleanup()
      return { blob: r.blob, mime: r.mime, offsetMs: 0, lateS, skipped: [], fast: true, took: (performance.now() - started) / 1000 }
    }
    finally {
      for (const r of readers.values())
        r.close()
    }
  }

  // ─── Running ─────────────────────────────────────────────────────────────
  void (async () => {
    try {
      report(true)
      const fastResult = await tryFast()
      if (fastResult === 'cancelled' || cancelled)
        return
      if (fastResult) {
        resolveDone(fastResult)
        return
      }
      mode = 'realtime'
      step = undefined
      phase = 'opening'
      report(true)
      await realtime()
    }
    catch (err) {
      fail(err)
    }
  })()

  /** The real-time way: a player plays the PMV once, and what it shows is recorded. */
  async function realtime() {
    {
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
  }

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
