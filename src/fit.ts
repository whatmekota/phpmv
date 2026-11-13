import type { Slot } from './cuts'
import type { ClipProfile, Run } from './strokes'
import type { TargetOption } from './targets'
import { median } from './strokes'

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
 * a misfit of 10% past the nudge range ≈ 0.6, a still tail of half the cut ≈ 0.75.
 */

export interface FitOptions {
  /** How far the playback speed may be nudged, 0–0.25 (0.15 = 0.85–1.15). */
  maxNudge: number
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
}

const W_NUDGE = 1.2
const W_MISFIT = 6
const W_PHASE = 4
const W_STILL = 1.5
const W_DEPTH = 0.6

/** Speed for a wanted stretch `raw`, held to the nudge range, and what holding it costs. */
export function nudge(raw: number, maxNudge: number): { rate: number, cost: number, misfit: number } {
  const lo = 1 - maxNudge
  const hi = 1 + maxNudge
  const rate = Math.max(lo, Math.min(hi, raw))
  const misfit = Math.abs(Math.log(raw / rate))
  return { rate, misfit, cost: W_NUDGE * Math.abs(Math.log(rate)) + W_MISFIT * misfit }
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
export function fitHeld(clip: ClipProfile, j: number, slot: Slot): Fit | null {
  const s = clip.strokes[j]
  if (!s)
    return null
  const dur = slot.end - slot.start
  const from = s.start
  if (from + dur > clip.duration - 0.1)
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
  return { stroke: j, option: -1, rate: 1, from, cost, ratio: 0, spm: 60 / period, error: 0 }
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
  const n = nudge(raw, o.maxNudge)
  const rate = n.rate
  const lead = times[0] - slot.start
  const from = strokes[j].start - lead * rate
  if (from < 0)
    return null
  const dur = slot.end - slot.start
  const srcEnd = from + dur * rate
  if (srcEnd > clip.duration - 0.1)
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
  const cost = opt.cost + n.cost + W_PHASE * error + W_STILL * (1 - active) + depthCost(amp, slot.energy)
  return { stroke: j, option: optIndex, rate, from, cost, ratio: opt.ratio, spm: (60 * rate) / period, error }
}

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
    const n = nudge(run.period / opt.period, o.maxNudge)
    rate = n.rate
    cost += opt.cost + n.cost + depthCost(run.amp, slot.energy)
  }
  else {
    cost += Math.max(0, 0.7 - run.period) * 1.2 + depthCost(run.amp, Math.min(slot.energy, 0.5))
  }
  if (reach < dur * rate)
    cost += W_STILL * (1 - reach / (dur * rate))
  return cost
}
