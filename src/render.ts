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
