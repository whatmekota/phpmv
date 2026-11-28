/**
 * Evening out the clips' sound: each clip's loudness over the stretches of
 * it the PMV uses, and the gain that brings it towards one common level.
 * The loudness is a rough LUFS (BS.1770: K-weighted, 400 ms blocks, gated),
 * measured by meter.ts. Pure, so the page, the export and the tests agree.
 */

/** BS.1770's block, seconds of the clip. */
export const BLOCK_S = 0.4
/** Blocks quieter than this (LUFS) are silence, left out. */
const ABSOLUTE_GATE = -70
/** Blocks this far under the stretch's own level (LU) are pauses, left out. */
const RELATIVE_GATE = -10

/** A block's loudness from its mean square (the channels' summed). */
export const lufsOf = (meanSquare: number): number => -0.691 + 10 * Math.log10(meanSquare)
const meanSquareOf = (lufs: number): number => 10 ** ((lufs + 0.691) / 10)

/**
 * The loudness of a stretch from its blocks' mean squares, gated as
 * BS.1770 has it: silence left out, then the pauses under the rest. Null
 * when nothing is left (a silent stretch, or a clip with no sound).
 */
export function gatedLoudness(blocks: readonly number[]): number | null {
  const heard = blocks.filter(z => Number.isFinite(z) && z > 0 && lufsOf(z) > ABSOLUTE_GATE)
  if (!heard.length)
    return null
  const mean = (list: readonly number[]) => list.reduce((s, z) => s + z, 0) / list.length
  const floor = lufsOf(mean(heard)) + RELATIVE_GATE
  const kept = heard.filter(z => lufsOf(z) > floor)
  return lufsOf(mean(kept.length ? kept : heard))
}

/** Several stretches of a clip as one loudness: their power, weighted by how long each is. Null when all are silent. */
export function combineLoudness(parts: readonly { lufs: number | null, secs: number }[]): number | null {
  let power = 0
  let secs = 0
  for (const p of parts) {
    if (p.lufs === null || !Number.isFinite(p.lufs) || !(p.secs > 0))
      continue
    power += meanSquareOf(p.lufs) * p.secs
    secs += p.secs
  }
  return secs > 0 ? lufsOf(power / secs) : null
}

/** The level every clip is brought towards, LUFS: about where a video's own soundtrack sits. */
export const EVEN_TARGET = -18
/** The most a quiet clip is turned up, and a loud one down, dB. */
export const EVEN_MAX_BOOST_DB = 12
export const EVEN_MAX_CUT_DB = 12
/**
 * Under this a clip is near silence (hiss, a room): it isn't turned up at
 * all. From here the boost allowed grows to the full EVEN_MAX_BOOST_DB over
 * EVEN_TAPER_DB, so a quiet clip gets some and a silent one none.
 */
export const EVEN_FLOOR = -50
const EVEN_TAPER_DB = 12

/** The gain (a factor) that brings a clip at `lufs` towards EVEN_TARGET; 1 for one not measured or silent. */
export function evenGain(lufs: number | null | undefined): number {
  if (typeof lufs !== 'number' || !Number.isFinite(lufs))
    return 1
  const room = Math.max(0, Math.min(1, (lufs - EVEN_FLOOR) / EVEN_TAPER_DB)) * EVEN_MAX_BOOST_DB
  const db = Math.max(-EVEN_MAX_CUT_DB, Math.min(room, EVEN_TARGET - lufs))
  return 10 ** (db / 20)
}

/** A gain as dB, rounded, for showing: "+6 dB", "−3 dB", "0 dB". */
export function dbWords(gain: number): string {
  const db = Math.round(20 * Math.log10(gain))
  return db > 0 ? `+${db} dB` : db < 0 ? `−${-db} dB` : '0 dB'
}

// ─── The stretches measured, kept ────────────────────────────────────────────

/** Measured at most this much of a stretch, seconds of the clip from its start: plenty for its level. */
export const MEASURE_MAX_S = 12

/** A stretch of a clip, by its video's fingerprint: what a measurement is kept by. */
export function stretchKey(fp: string, from: number, to: number): string {
  return `${fp}@${from.toFixed(1)}+${Math.max(0, to - from).toFixed(1)}`
}

/** A measurement as kept: the loudness (null: silent) and when it was taken. */
export interface Measured { l: number | null, at: number }

/** Measurements as stored; anything unreadable left out. */
export function readMeasured(x: unknown): Record<string, Measured> {
  const out: Record<string, Measured> = {}
  if (!x || typeof x !== 'object' || Array.isArray(x))
    return out
  for (const [k, v] of Object.entries(x as Record<string, unknown>)) {
    const o = v && typeof v === 'object' ? v as Record<string, unknown> : null
    if (!k || !o)
      continue
    const l = o.l === null ? null : typeof o.l === 'number' && Number.isFinite(o.l) ? o.l : undefined
    if (l !== undefined)
      out[k] = { l, at: typeof o.at === 'number' && Number.isFinite(o.at) ? o.at : 0 }
  }
  return out
}

/** Measurements kept: the newest `max`. */
export function trimMeasured(m: Record<string, Measured>, max: number): Record<string, Measured> {
  const list = Object.entries(m)
  if (list.length <= max)
    return m
  return Object.fromEntries(list.sort((a, b) => b[1].at - a[1].at).slice(0, max))
}

// ─── The limiter on the clips' sound ─────────────────────────────────────────

/**
 * The gain that undoes a WebAudio compressor's own make-up gain. The spec
 * has a DynamicsCompressorNode turn everything up by its full-range gain
 * (what it does to a 0 dBFS signal) to the power 0.6; with no knee that is
 * threshold·(1 − 1/ratio) dB. Undone, a clip under the threshold comes out
 * as it went in, and the compressor only catches the peaks.
 */
export function makeupUndo(thresholdDb: number, ratio: number): number {
  const fullRangeDb = thresholdDb * (1 - 1 / ratio)
  return 10 ** ((0.6 * fullRangeDb) / 20)
}

/** A soft ceiling at 1: as is up to `knee`, then bending smoothly towards 1. */
export function softClip(x: number, knee = 0.9): number {
  const a = Math.abs(x)
  if (a <= knee)
    return x
  return Math.sign(x) * (knee + (1 - knee) * Math.tanh((a - knee) / (1 - knee)))
}

/**
 * A WaveShaper curve for softClip over inputs up to ±`range` (the shaper
 * reads its input as −1…1, so the signal goes in scaled down by `range`).
 */
export function softClipCurve(n = 2049, range = 2): Float32Array<ArrayBuffer> {
  const c = new Float32Array(new ArrayBuffer(n * 4))
  for (let i = 0; i < n; i++)
    c[i] = softClip(((2 * i) / (n - 1) - 1) * range)
  return c
}
