import type { Slot } from './cuts'
import type { Stroke } from './strokes'
import { median } from './strokes'

/**
 * What a cut asks of its clip: strokes that land on these times.
 *
 * With a reference script (what the device will do: music.script's strokes
 * in Make, the PMV's own script in Re-video) the picture should stroke as the
 * device does, so its bottoms are the targets: one clip stroke per device
 * stroke is best, half or double that is second best. Without one (the
 * device follows the clips), the beats are the targets: one stroke a beat,
 * or one every two beats (which suits calm parts), or two a beat (which
 * suits a slow, loud song).
 */

export interface TargetOption {
  /** Where the clip's stroke bottoms should land, song seconds, ascending, within the slot. */
  times: number[]
  /** Seconds per stroke at these times. */
  period: number
  /** What choosing this option costs before anything else (0 = the natural one). */
  cost: number
  /** Clip strokes per beat (or per device stroke): 1, 2 (double time) or 0.5 (half time), for showing. */
  ratio: number
}

/** No options: no rhythm to follow (a held shot). */
export interface Target { options: TargetOption[] }

const ASCENDING = (a: number, b: number) => a - b
/** Double time is offered only for beats at least this long, seconds (115 bpm and slower). */
const DOUBLE_MIN_PERIOD = 0.52

/** Every other time, from the first. */
function everyOther(times: readonly number[]): number[] {
  return times.filter((_, i) => i % 2 === 0)
}

/** The times with the midpoints between them added. */
function withMidpoints(times: readonly number[], period: number, end: number): number[] {
  const out: number[] = []
  for (let i = 0; i < times.length; i++) {
    out.push(times[i])
    const next = i + 1 < times.length ? times[i + 1] : times[i] + period
    const mid = (times[i] + next) / 2
    if (mid < end - 1e-6)
      out.push(mid)
  }
  return out.sort(ASCENDING)
}

function periodOf(times: readonly number[], fallback: number): number {
  const d: number[] = []
  for (let i = 1; i < times.length; i++)
    d.push(times[i] - times[i - 1])
  return d.length ? median(d) : fallback
}

/**
 * Strokes faster than about 190 a minute are a blur on screen: an option
 * that asks the clip for them costs more the faster they are, so half time
 * wins there.
 */
export function blurCost(period: number): number {
  return Math.max(0, (60 / period - 190) / 80)
}

/** Add the blur cost to each option. */
function withBlur(t: Target): Target {
  return { options: t.options.map(o => ({ ...o, cost: o.cost + blurCost(o.period) })) }
}

/** Which tempos a clip may take besides one stroke per target. */
export interface TargetRules { half?: boolean, double?: boolean }

function beatTarget(slot: Slot, tr: TargetRules): Target {
  if (slot.inGap || !slot.beats.length || !(slot.beatPeriod > 0))
    return { options: [] }
  const p = slot.beatPeriod
  const e = slot.energy
  const options: TargetOption[] = [{ times: slot.beats, period: p, cost: 0, ratio: 1 }]
  // Half time: a stroke every two beats. Natural for calm parts.
  if (tr.half !== false && (slot.beats.length >= 2 || p < 0.6))
    options.push({ times: everyOther(slot.beats), period: 2 * p, cost: e < 0.45 ? 0.05 : 0.3, ratio: 0.5 })
  // Double time: two strokes a beat. Only plausible when the beat is slow
  // enough that it isn't a blur on screen (at most ~230 strokes a minute).
  if (tr.double !== false && p >= DOUBLE_MIN_PERIOD)
    options.push({ times: withMidpoints(slot.beats, p, slot.end), period: p / 2, cost: e > 0.65 ? 0.25 : 0.55, ratio: 2 })
  return { options }
}

/** Spacing this far off its median (log: ~35%) makes a run of device strokes uneven. */
const IRREGULAR = 0.3
const IRREGULAR_BEAT_COST = 0.15

function irregular(times: readonly number[]): boolean {
  const d: number[] = []
  for (let i = 1; i < times.length; i++)
    d.push(times[i] - times[i - 1])
  if (d.length < 3)
    return false
  const m = median(d)
  return d.some(x => Math.abs(Math.log(x / m)) > IRREGULAR)
}

function refTarget(slot: Slot, ref: readonly Stroke[], tr: TargetRules): Target | null {
  // The bottoms the device reaches inside this slot.
  const times: number[] = []
  let periods: number[] = []
  for (const s of ref) {
    if (s.start >= slot.end)
      break
    if (s.start >= slot.start - 1e-6) {
      times.push(s.start)
      periods.push(s.end - s.start)
    }
  }
  if (!times.length)
    return null
  if (times.length < 2 && slot.end - slot.start > 1.5 * (periods[0] ?? 1))
    return null
  periods = periods.slice(0, 8)
  const p = periodOf(times, median(periods))
  const options: TargetOption[] = [{ times, period: p, cost: 0, ratio: 1 }]
  if (tr.half !== false && times.length >= 3)
    options.push({ times: everyOther(times), period: 2 * p, cost: 0.4, ratio: 0.5 })
  if (tr.double !== false && p >= DOUBLE_MIN_PERIOD)
    options.push({ times: withMidpoints(times, p, slot.end), period: p / 2, cost: 0.6, ratio: 2 })
  return { options }
}

/**
 * The target for every slot. A slot where the reference script rests gets
 * no target (a held shot) when it's a gap in the music too, and the beats
 * otherwise.
 */
export function targetsFor(slots: readonly Slot[], ref: readonly Stroke[] | null, tr: TargetRules = {}): Target[] {
  return slots.map((slot) => {
    if (ref) {
      const t = refTarget(slot, ref, tr)
      if (t && irregular(t.options[0].times) && slot.beats.length >= 3 && slot.beatPeriod > 0) {
        // The device strokes unevenly here (single and double strokes mixed):
        // no clip at one speed follows that, but one can follow the beat
        // under it. Offer the beats too, a little dearer.
        const beats = beatTarget(slot, tr).options.map(o => ({ ...o, cost: o.cost + IRREGULAR_BEAT_COST }))
        return withBlur({ options: [...t.options, ...beats] })
      }
      if (t)
        return withBlur(t)
    }
    return withBlur(beatTarget(slot, tr))
  })
}
