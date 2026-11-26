import type { Caption } from './captions'
import type { FxPlay } from './fx'
import type { Cut } from './planner'
import type { Action } from './strokes'
import { cutIndexAt, sourceTimeAt } from './schedule'

/**
 * The export, the pure part: what the video file is (format, size, bitrate),
 * what is on screen at a moment of the song, where a clip's picture goes in
 * the frame, and how the transitions and caption entrances look at a given
 * moment, the same as the page's Web Animations play them. The exporter
 * (exporter.ts) draws with these onto a canvas and records it.
 */

export type ExportSize = '720p' | '1080p'
export type ExportFps = 30 | 60

export const EXPORT_SIZES: Record<ExportSize, { width: number, height: number }> = {
  '720p': { width: 1280, height: 720 },
  '1080p': { width: 1920, height: 1080 },
}

export interface ExportFormat {
  /** For MediaRecorder. */
  mime: string
  ext: 'mp4' | 'webm'
  /** "MP4 (H.264, AAC)" */
  label: string
}

/** H.264 High profile at the level the size and frame rate need. */
const AVC: Record<ExportSize, Record<ExportFps, string>> = {
  '720p': { 30: 'avc1.64001F', 60: 'avc1.640020' },
  '1080p': { 30: 'avc1.640028', 60: 'avc1.64002A' },
}

/** The formats to try, best first: MP4 (H.264 and AAC) plays everywhere; WebM where MP4 can't be recorded. */
export function formatCandidates(size: ExportSize, fps: ExportFps): ExportFormat[] {
  const mp4 = 'MP4 (H.264, AAC)'
  return [
    { mime: `video/mp4;codecs=${AVC[size][fps]},mp4a.40.2`, ext: 'mp4', label: mp4 },
    // Baseline, for a software encoder that has no High profile.
    { mime: 'video/mp4;codecs=avc1.42E01F,mp4a.40.2', ext: 'mp4', label: mp4 },
    { mime: 'video/mp4;codecs=avc1,mp4a.40.2', ext: 'mp4', label: mp4 },
    { mime: 'video/webm;codecs=vp9,opus', ext: 'webm', label: 'WebM (VP9, Opus)' },
    { mime: 'video/webm;codecs=vp8,opus', ext: 'webm', label: 'WebM (VP8, Opus)' },
    { mime: 'video/webm', ext: 'webm', label: 'WebM' },
  ]
}

/** The first format the recorder takes, or null when it takes none (or there is no recorder). */
export function pickFormat(supported: ((mime: string) => boolean) | null, size: ExportSize, fps: ExportFps): ExportFormat | null {
  if (!supported)
    return null
  return formatCandidates(size, fps).find((f) => {
    try {
      return supported(f.mime)
    }
    catch {
      return false
    }
  }) ?? null
}

/** The picture's bitrate, bits a second: plenty for fast cuts, without a 5-minute PMV running to gigabytes. */
export function videoBitrate(size: ExportSize, fps: ExportFps): number {
  const base = size === '1080p' ? 8_000_000 : 4_000_000
  return fps === 60 ? base * 1.5 : base
}
export const AUDIO_BITRATE = 192_000

/**
 * What to ask the recorder for to get videoBitrate. Its encoder (Electron
 * 44, H.264) shares the bitrate out as if every file were 30 frames a
 * second: asked for 12 Mb/s at 60 fps, it wrote 21 to 24 (the constant
 * bitrate mode made no difference). So a higher frame rate asks for less.
 */
export function recorderBitrate(size: ExportSize, fps: ExportFps): number {
  return Math.round(videoBitrate(size, fps) * 30 / fps)
}

/**
 * The H.264 codecs to ask WebCodecs for, best first: High, then Main, then
 * Baseline, at the level the size and frame rate need.
 */
export function avcCodecs(size: ExportSize, fps: ExportFps): string[] {
  const level = AVC[size][fps].slice(-2)
  return [`avc1.6400${level}`, `avc1.4D40${level}`, `avc1.42E0${level}`]
}

/** About how big the file gets, bytes. */
export function estimateBytes(seconds: number, size: ExportSize, fps: ExportFps): number {
  return Math.max(0, seconds) * (videoBitrate(size, fps) + AUDIO_BITRATE) / 8
}

/** A file name without what Windows, macOS or Android refuse in one. */
export function fileBase(name: string): string {
  return name.replace(/[\\/:*?"<>|\x00-\x1F]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 150) || 'phpmv'
}

/**
 * The device script for the exported file: `ms` later, since the file starts
 * that long before the song does. Points before the file's start go.
 */
export function shiftActions(actions: readonly Action[], ms: number): Action[] {
  const out: Action[] = []
  for (const a of actions) {
    const at = Math.round(a.at + ms)
    if (at >= 0)
      out.push({ at, pos: a.pos })
  }
  return out
}

// ─── The file's clock (the WebCodecs path) ─────────────────────────────────
//
// Frames and sound are stamped with the song's own time: frame n is the
// picture at n / fps seconds of song, whenever it happened to be drawn, so
// the frames are evenly spaced whatever the screen's refresh rate, and the
// song starts exactly at the file's start.

/** The last frame whose moment has come at song time `t`. */
export function frameAt(t: number, fps: number): number {
  return Math.floor(t * fps + 1e-6)
}

/** The middle value (NaN when there are none). */
export function median(xs: readonly number[]): number {
  if (!xs.length)
    return Number.NaN
  const s = [...xs].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

export interface SongClock {
  /** A reading: the song was at `song` seconds when performance.now() was `now`. */
  read: (now: number, song: number) => void
  /** The song's time at performance.now() `now`, seconds; null before any reading. */
  at: (now: number) => number | null
  /** When (performance.now()) the song reaches `t` seconds; null before any reading. */
  when: (t: number) => number | null
}

/**
 * The song's clock, steadied. Read at any one moment, audio.currentTime is
 * a few ms off either way (it moves in the steps the sound is rendered in),
 * and frames timed by it came out unevenly. Against performance.now() its
 * readings make a straight line: the song's start, in performance.now()
 * terms, is the median of the last `keep` of them.
 */
export function createSongClock(keep = 120): SongClock {
  const starts: number[] = []
  let base: number | null = null
  return {
    read(now, song) {
      starts.push(now - song * 1000)
      if (starts.length > keep)
        starts.shift()
      base = median(starts)
    },
    at: now => (base === null ? null : (now - base) / 1000),
    when: t => (base === null ? null : base + t * 1000),
  }
}

/**
 * Where the song is in the sound being captured: the AudioContext's time
 * minus the song's, seconds, from readings of both taken together. Fixed
 * from the first `settle` readings (one alone is off by a render block or
 * two), and moved only when the last `settle` agree it moved by more than
 * `tolerance` (the song stalled while the context ran on). Null until then.
 */
export function songOffset(readings: readonly number[], current: number | null, settle = 30, tolerance = 0.02): number | null {
  if (readings.length < settle)
    return current
  if (current === null)
    return median(readings.slice(0, settle))
  const recent = median(readings.slice(-settle))
  return Math.abs(recent - current) > tolerance ? recent : current
}

/**
 * A block of captured sound in the file: it lands at frame `at` (of the
 * file's sound), `length` frames long; the file has its first `written`
 * frames and ends at `end`. What to do: silence to put in first (a gap),
 * frames to drop off the block's start (already written, or before the
 * song), and how many of it to take.
 */
export function placeSound(at: number, length: number, written: number, end: number): { pad: number, skip: number, take: number } {
  const pad = Math.max(0, Math.min(at, end) - written)
  const skip = Math.min(length, Math.max(0, written - at))
  const take = Math.max(0, Math.min(length - skip, end - written - pad))
  return { pad, skip, take }
}

// ─── What's on screen ──────────────────────────────────────────────────────

export interface OnScreen {
  /** The cut's index. */
  cut: number
  video: string
  /** Where in its clip, seconds. */
  at: number
  panel: number
  panels: number
}

/**
 * What the plan shows at song time t: the cut, or a split screen's panels
 * (the cuts starting together), each with where in its clip it is. Empty
 * before the first cut. The player shows the same when its decks are ready.
 */
export function onScreen(cuts: readonly Cut[], t: number): OnScreen[] {
  const i = cutIndexAt(cuts, t)
  if (i < 0)
    return []
  let first = i
  while (first > 0 && cuts[first - 1].start === cuts[i].start)
    first--
  const out: OnScreen[] = []
  for (let k = first; k <= i; k++) {
    const c = cuts[k]
    out.push({ cut: k, video: c.video, at: sourceTimeAt(c, t), panel: c.panel ?? 0, panels: c.panels ?? 1 })
  }
  return out
}

// ─── Where a picture goes ──────────────────────────────────────────────────

export interface Rect { x: number, y: number, w: number, h: number }

/** A split screen's panel: its share of the frame's width, as the page lays them out. */
export function panelRect(width: number, height: number, panel: number, panels: number): Rect {
  const n = Math.max(1, panels)
  return { x: (Math.max(0, Math.min(n - 1, panel)) / n) * width, y: 0, w: width / n, h: height }
}

/**
 * A picture of vw × vh in a box: whole and centred (contain, black around
 * it), or filling the box with the overflow cropped evenly (cover). The part
 * of the picture to take (s) and where it goes (d), for drawImage.
 */
export function fitRect(vw: number, vh: number, box: Rect, cover: boolean): { sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number } {
  if (!(vw > 0) || !(vh > 0))
    return { sx: 0, sy: 0, sw: 0, sh: 0, dx: box.x, dy: box.y, dw: 0, dh: 0 }
  if (cover) {
    const scale = Math.max(box.w / vw, box.h / vh)
    const sw = box.w / scale
    const sh = box.h / scale
    return { sx: (vw - sw) / 2, sy: (vh - sh) / 2, sw, sh, dx: box.x, dy: box.y, dw: box.w, dh: box.h }
  }
  const scale = Math.min(box.w / vw, box.h / vh)
  const dw = vw * scale
  const dh = vh * scale
  return { sx: 0, sy: 0, sw: vw, sh: vh, dx: box.x + (box.w - dw) / 2, dy: box.y + (box.h - dh) / 2, dw, dh }
}

// ─── Transitions ───────────────────────────────────────────────────────────

/** CSS's ease-out, cubic-bezier(0, 0, 0.58, 1), at progress p (0–1). */
export function easeOut(p: number): number {
  if (p <= 0)
    return 0
  if (p >= 1)
    return 1
  // x(u) = 3(1-u)u²·0.58 + u³ (x1 = 0), y(u) = 3(1-u)²u·0 + 3(1-u)u² + u³ with y1 = 0, y2 = 1.
  const x = (u: number) => 3 * (1 - u) * u * u * 0.58 + u * u * u
  const y = (u: number) => 3 * (1 - u) * u * u + u * u * u
  let lo = 0
  let hi = 1
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2
    if (x(mid) < p)
      lo = mid
    else
      hi = mid
  }
  return y((lo + hi) / 2)
}

/** Linear keyframes at `offsets` (ascending, 0 to 1), at progress p. */
function keyframesAt(offsets: readonly number[], values: readonly number[], p: number): number {
  if (p <= offsets[0])
    return values[0]
  for (let i = 1; i < offsets.length; i++) {
    if (p <= offsets[i])
      return values[i - 1] + (values[i] - values[i - 1]) * ((p - offsets[i - 1]) / (offsets[i] - offsets[i - 1]))
  }
  return values[values.length - 1]
}

/** Linear keyframes at even offsets, at progress p. */
function keyframes(values: readonly number[], p: number): number {
  return keyframesAt(values.map((_, i) => i / (values.length - 1)), values, p)
}

/**
 * How the picture looks a moment into its cut's transitions. Lengths are CSS
 * px of a picture 1000 px wide: scale them to the frame.
 */
export interface Look {
  /** Zoom about the centre. */
  scale: number
  dx: number
  dy: number
  /** Blur radius. */
  blur: number
  /** RGB split: the red and cyan shadows' offset, and how strong they are (0–1). */
  rgb: number
  rgbAlpha: number
  /** The flash colour over the picture, 0–1. */
  flash: number
  /** The new picture's opacity in a crossfade (1: none, or over). */
  fade: number
}

export const PLAIN: Look = { scale: 1, dx: 0, dy: 0, blur: 0, rgb: 0, rgbAlpha: 0, flash: 0, fade: 1 }

/**
 * The transitions' look `ms` after the cut showed. Mirrors player.playFx:
 * each effect animates transform, filter or the flash layer's opacity, and
 * where two animate the same one at once the later in the list wins, as
 * with Web Animations. `fade` only counts when there is a picture to fade
 * from (not in a split screen).
 */
export function fxLook(list: readonly FxPlay[], ms: number, canFade = true): Look {
  const look = { ...PLAIN }
  for (const f of list) {
    if (ms < 0 || ms >= f.ms)
      continue
    const p = ms / f.ms
    const s = f.strength
    const e = easeOut(p)
    if (f.kind === 'flash') {
      look.flash = 0.85 * s * (1 - e)
    }
    else if (f.kind === 'strobe') {
      look.flash = keyframesAt([0, 0.25, 0.5, 1], [0.8 * s, 0, 0.8 * s, 0], p)
    }
    else if (f.kind === 'zoom') {
      look.scale = 1 + 0.18 * s * (1 - e)
      look.dx = 0
      look.dy = 0
    }
    else if (f.kind === 'shake') {
      const x = 14 * s
      look.scale = 1
      look.dx = keyframes([x, -x, x / 2, 0], p)
      look.dy = keyframes([-x / 2, x / 3, 0, 0], p)
    }
    else if (f.kind === 'rgb') {
      look.rgb = Math.round(10 * s) * (1 - e)
      look.rgbAlpha = 1 - e
      look.blur = 0
    }
    else if (f.kind === 'blur') {
      look.blur = 10 * s * (1 - e)
      look.rgb = 0
      look.rgbAlpha = 0
      look.scale = 1
      look.dx = -24 * s * (1 - e)
      look.dy = 0
    }
    else if (f.kind === 'fade' && canFade) {
      look.fade = p
    }
  }
  return look
}

// ─── Captions ──────────────────────────────────────────────────────────────

export interface CaptionLook {
  scale: number
  alpha: number
  /** CSS px of a picture 1000 px wide. */
  dx: number
  dy: number
  /** Radians. */
  rot: number
}

/**
 * A caption's entrance `ms` after it came in, as the page animates it:
 * pop, shake or flash (a pop instead when flashing is reduced).
 */
export function captionLook(anim: Caption['anim'], ms: number, calm = false): CaptionLook {
  const still: CaptionLook = { scale: 1, alpha: 1, dx: 0, dy: 0, rot: 0 }
  const a = anim === 'flash' && calm ? 'pop' : anim
  if (ms < 0)
    return { ...still, alpha: 0 }
  if (a === 'pop') {
    if (ms >= 260)
      return still
    // The whole animation eases out; its keyframes are at 0, 0.6 and 1.
    const p = easeOut(ms / 260)
    if (p < 0.6) {
      const q = p / 0.6
      return { ...still, scale: 1.6 + (0.95 - 1.6) * q, alpha: q }
    }
    return { ...still, scale: 0.95 + 0.05 * ((p - 0.6) / 0.4) }
  }
  if (a === 'shake') {
    if (ms >= 300)
      return still
    const p = ms / 300
    const deg = Math.PI / 180
    return { ...still, dx: keyframes([-8, 7, -4, 0], p), dy: keyframes([2, -2, 1, 0], p), rot: keyframes([-2, 2, 0, 0], p) * deg }
  }
  if (ms >= 360)
    return still
  return { ...still, alpha: keyframesAt([0, 0.2, 0.45, 1], [0, 1, 0.2, 1], ms / 360) }
}

/**
 * Words wrapped to `maxWidth` (by `measure`): at spaces, and a word too long
 * for a line broken anywhere, as the page's captions wrap.
 */
export function wrapWords(text: string, maxWidth: number, measure: (s: string) => number): string[] {
  const lines: string[] = []
  let line = ''
  const push = (word: string) => {
    let w = word
    while (measure(w) > maxWidth && w.length > 1) {
      let n = w.length - 1
      while (n > 1 && measure(w.slice(0, n)) > maxWidth)
        n--
      lines.push(w.slice(0, n))
      w = w.slice(n)
    }
    return w
  }
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word
    if (measure(next) <= maxWidth) {
      line = next
      continue
    }
    if (line)
      lines.push(line)
    line = push(word)
  }
  if (line)
    lines.push(line)
  return lines
}
