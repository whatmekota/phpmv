import type { Slot } from './cuts'
import type { ClipProfile, Run } from './strokes'
import type { TargetOption } from './targets'
import { median, roomOf, strokeSpeed } from './strokes'
import { intensityOf } from './taste'

/**
 * How well a piece of a clip fits a cut: the heart of clip choice.
 *
 * A candidate is a clip, a stroke to start on and a target option. Its
 * playback speed is worked out so its strokes land on the target times: the
 * span of its first m strokes is stretched onto the span of the cut's m
 * target strokes, first bottom on the first target and last on the last.
 * That speed is held to the nudge range (0.85–1.15 by default; a nudge
 * past ±15% shows); what is left over is a misfit. The clip's start is
 * set back from that first bottom by the lead to the first target, so the
 * stroke bottoms out on it: usually the cut itself, on the beat.
 *
 * Lower cost is better. The weights were picked so that, roughly:
 * a 10% nudge ≈ 0.1, half time instead of one-a-beat ≈ 0.05–0.4,
 * strokes a tenth of a period off the beat on average ≈ 0.4,
 * a misfit of 10% past the nudge range ≈ 0.6, a still tail of half the cut ≈ 0.75,
 * strokes plainly off the beat (a fifth of a period or more) ≈ 2.3 and up.
 */

export interface FitOptions {
  /** How far the playback speed may be nudged, 0–0.25 (0.15 = 0.85–1.15). */
  maxNudge: number
  /**
   * Clip intensity following the music: `weight` 0-1, and the pool's range
   * of stroke speed (taste.speedRange). Needs the slot's `want`.
   */
  intensity?: { weight: number, lo: number, hi: number }
}

export interface Fit {
  /** Index of its first stroke in the clip's strokes. */
  stroke: number
  /** The target option it fits, or -1 for a held shot. */
  option: number
  /** Playback speed. */
  rate: number
  /** Where in the clip the cut starts, seconds. */
  from: number
  cost: number
  /** Clip strokes per beat (or device stroke), as the option says; 0 for a held shot. */
  ratio: number
  /** Strokes per minute as shown (after the nudge). */
  spm: number
  /** Mean distance of its stroke bottoms from the targets, in periods (0 = on the beat). */
  error: number
  /** How hard it goes, 0-1 against the pool (with o.intensity), else -1. */
  intensity: number
  /**
   * What missing the music's intensity costs: kept apart from `cost` (the
   * beat fit), so it only chooses among pieces that fit the beat about as
   * well as the best (see the planner).
   */
  taste: number
}

/** Up to this much cost for a clip as far as can be from the music's intensity (at full weight). */
const W_INTENSITY = 0.9

/** A segment's intensity (0-1, or -1 without a range) and what missing the slot's wish costs. */
function intensityCost(speed: number, slot: Slot, o: FitOptions): { x: number, cost: number } {
  const t = o.intensity
  if (!t)
    return { x: -1, cost: 0 }
  const x = intensityOf(speed, t)
  return { x, cost: slot.want === undefined || t.weight <= 0 ? 0 : W_INTENSITY * t.weight * Math.abs(x - slot.want) }
}

const W_NUDGE = 1.2
const W_MISFIT = 6
const W_PHASE = 4
const W_STILL = 1.5
const W_DEPTH = 0.6
/**
 * Strokes landing more than a tenth of a period off the targets on average
 * show as out of sync; from a fifth they may as well be random. That costs
 * this much on top, so that nothing variety or freshness asks for (the
 * planner's penalties) brings in a clip that is plainly off the beat while
 * one on it is to be had.
 */
const W_OFF = 1.5
const offCost = (error: number) => W_OFF * Math.max(0, Math.min(1, (error - 0.1) / 0.1))

/** Speed for a wanted stretch `raw`, held to the nudge range, and what holding it costs. */
export function nudge(raw: number, maxNudge: number, lean = 1): { rate: number, cost: number, misfit: number } {
  const lo = 1 - maxNudge
  const hi = 1 + maxNudge
  const rate = Math.max(lo, Math.min(hi, raw))
  const misfit = Math.abs(Math.log(raw / rate))
  return { rate, misfit, cost: W_NUDGE * Math.abs(Math.log(rate / lean)) + W_MISFIT * misfit }
}

/** The depth a cut wants: deeper strokes for louder music. */
const depthFor = (energy: number) => 35 + 55 * energy

/** Mean depth of strokes [from, to]. */
function meanAmp(clip: ClipProfile, from: number, to: number): number {
  let sum = 0
  for (let i = from; i <= to; i++)
    sum += clip.strokes[i].amp
  return sum / Math.max(1, to - from + 1)
}

function depthCost(amp: number, energy: number): number {
  return W_DEPTH * Math.abs(amp - depthFor(energy)) / 100 + (amp < 20 ? 1.5 : 0)
}

/** A held shot (no rhythm): any steady action, slower and deeper preferred, at its own speed. */
export function fitHeld(clip: ClipProfile, j: number, slot: Slot, o: FitOptions = { maxNudge: 0 }): Fit | null {
  const s = clip.strokes[j]
  if (!s)
    return null
  const dur = slot.end - slot.start
  const from = s.start
  if (from + dur > roomOf(clip, j).hi)
    return null
  const end = clip.chainEnd[j]
  const active = Math.min(1, (clip.strokes[end].end - from) / dur)
  const periods: number[] = []
  for (let i = j; i <= Math.min(end, j + 6); i++)
    periods.push(clip.strokes[i].end - clip.strokes[i].start)
  const period = median(periods)
  const amp = meanAmp(clip, j, Math.min(end, j + 6))
  let cost = W_STILL * (1 - active) + Math.max(0, 0.7 - period) * 1.2
  cost += depthCost(amp, Math.min(slot.energy, 0.5))
  let speed = 0
  for (let i = j; i <= Math.min(end, j + 6); i++)
    speed += strokeSpeed(clip.strokes[i]) / (Math.min(end, j + 6) - j + 1)
  const ic = intensityCost(speed, slot, o)
  return { stroke: j, option: -1, rate: 1, from, cost, ratio: 0, spm: 60 / period, error: 0, intensity: ic.x, taste: ic.cost }
}

/** The clip's stroke j against target option `opt` of a slot; null when it can't fit at all. */
export function fitStroke(clip: ClipProfile, j: number, slot: Slot, opt: TargetOption, optIndex: number, o: FitOptions): Fit | null {
  const strokes = clip.strokes
  if (j < 0 || j >= strokes.length)
    return null
  const times = opt.times
  const m = times.length - 1
  const chainEnd = clip.chainEnd[j]
  const avail = chainEnd - j + 1
  // Strokes of the clip we can line up with targets (each stroke ends on the next target).
  const mm = Math.min(m, avail)
  if (m >= 1 && mm < Math.max(1, Math.ceil(m * 0.6)))
    return null
  const bottomAt = (k: number) => (k === 0 ? strokes[j].start : strokes[j + k - 1].end)

  let raw: number
  let period: number
  if (mm >= 1) {
    const src = bottomAt(mm) - bottomAt(0)
    raw = src / (times[mm] - times[0])
    period = src / mm
  }
  else {
    period = strokes[j].end - strokes[j].start
    raw = period / opt.period
  }
  const n = nudge(raw, o.maxNudge, slot.lean)
  const rate = n.rate
  const lead = times[0] - slot.start
  const from = strokes[j].start - lead * rate
  // Within the clip, or within its stretch in a clips pool.
  const room = roomOf(clip, j)
  if (from < room.lo - ROOM_SLACK_S)
    return null
  const dur = slot.end - slot.start
  const srcEnd = from + dur * rate
  if (srcEnd > room.hi + (clip.windows ? ROOM_SLACK_S : 0))
    return null

  // How far the clip's bottoms land from the targets once played at `rate`.
  let err = 0
  for (let k = 1; k <= mm; k++) {
    const shown = times[0] + (bottomAt(k) - bottomAt(0)) / rate
    err += Math.min(0.5, Math.abs(shown - times[k]) / opt.period)
  }
  const error = mm ? err / mm : 0

  // Action all the way through the cut, not a stroke or two and then stillness.
  const activeEnd = strokes[chainEnd].end
  const active = Math.min(1, Math.max(0, (activeEnd - from) / (srcEnd - from)))

  const amp = meanAmp(clip, j, j + Math.max(0, mm - 1))
  let speed = 0
  for (let k = j; k <= j + Math.max(0, mm - 1); k++)
    speed += strokeSpeed(strokes[k]) / Math.max(1, mm)
  const ic = intensityCost(speed * rate, slot, o)
  const cost = opt.cost + n.cost + W_PHASE * error + offCost(error) + W_STILL * (1 - active) + depthCost(amp, slot.energy)
  return { stroke: j, option: optIndex, rate, from, cost, ratio: opt.ratio, spm: (60 * rate) / period, error, intensity: ic.x, taste: ic.cost }
}

/** A piece may start or end this far past its clip's stretch (an A–B mark is a frame or two off a stroke). */
const ROOM_SLACK_S = 0.04
/** A run whose stretch is too short for the cut (a clips pool): behind every run that has room. */
const W_NO_ROOM = 5

/**
 * A quick guess at how well a run could fit an option, from its median
 * period alone: used to pick the few runs worth a close look.
 */
export function estimateRun(clip: ClipProfile, run: Run, slot: Slot, opt: TargetOption | null, o: FitOptions): number {
  const dur = slot.end - slot.start
  const reach = clip.strokes[clip.chainEnd[run.from]].end - run.start
  let cost = 0
  let rate = 1
  if (opt) {
    // The stretch of the run nearest the wanted tempo (it drifts between `fast` and `slow`).
    const wanted = opt.period * (slot.lean ?? 1)
    const period = Math.max(run.fast ?? run.period, Math.min(run.slow ?? run.period, wanted))
    const n = nudge(period / opt.period, o.maxNudge, slot.lean)
    rate = n.rate
    cost += opt.cost + n.cost + depthCost(run.amp, slot.energy)
  }
  else {
    cost += Math.max(0, 0.7 - run.period) * 1.2 + depthCost(run.amp, Math.min(slot.energy, 0.5))
  }
  if (reach < dur * rate)
    cost += W_STILL * (1 - reach / (dur * rate))
  // A clips pool: the cut has to fit in what's left of the run's stretch, even played at the slowest the nudge allows.
  if (clip.windows && roomOf(clip, run.from).hi - run.start < dur * (1 - o.maxNudge))
    cost += W_NO_ROOM
  return cost
}

/** Starts whose tempo is within this much (log: 2.5%) of each other are as good as each other. */
const SAME_TEMPO = 0.025
/** Strokes of a run looked at for starts; a longer run is sampled. */
const SCAN = 600

/**
 * Which strokes of a run to start a cut on: the ones from which the next
 * strokes run nearest the option's tempo (so the clip needs the least
 * nudge and its strokes stay on the targets), spread over the run. Starts
 * about as good as each other are drawn by `rand`, so a steady run gives
 * any of its strokes; `taken` (a piece already shown) puts a start last.
 */
export function bestStarts(
  clip: ClipProfile,
  run: Run,
  opt: TargetOption,
  count: number,
  rand: () => number,
  lean = 1,
  taken?: (from: number, to: number) => boolean,
): number[] {
  const strokes = clip.strokes
  const m = Math.max(1, opt.times.length - 1)
  const need = Math.max(1, Math.ceil(m * 0.6))
  const len = run.to - run.from + 1
  const stride = Math.max(1, Math.ceil(len / SCAN))
  const scored: { j: number, key: number }[] = []
  for (let j = run.from + Math.floor(rand() * stride); j <= run.to; j += stride) {
    const mm = Math.min(m, clip.chainEnd[j] - j + 1)
    if (mm < need)
      continue
    const span = strokes[j + mm - 1].end - strokes[j].start
    const off = Math.abs(Math.log(span / mm / opt.period / lean))
    // Short of strokes for the whole cut: behind the ones that have them.
    const short = mm < m ? 2 : 0
    const used = taken?.(strokes[j].start, strokes[j].start + span) ? 1000 : 0
    scored.push({ j, key: Math.floor(off / SAME_TEMPO) + short + used + rand() })
  }
  scored.sort((a, b) => a.key - b.key)
  // Spread out: no two starts within half a cut of each other.
  const apart = Math.max(1, Math.ceil(m / 2))
  const out: number[] = []
  for (const s of scored) {
    if (out.length >= count)
      break
    if (out.every(j => Math.abs(j - s.j) >= apart))
      out.push(s.j)
  }
  return out
}
