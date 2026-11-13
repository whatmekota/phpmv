import type { MusicAnalysis } from './types'
import { median } from './strokes'

/**
 * Where the cuts go: on the music's bar lines, as long as the music is calm.
 *
 * The rules, roughly as an editor cuts a PMV:
 * - a cut lands on a downbeat; loud, busy passages get 1-bar cuts (half a
 *   bar when the pace is frantic), calm ones 2 or 4 bars;
 * - a cut keeps to the phrase: a 2-bar cut starts on an even bar, a 4-bar
 *   one on a multiple of four, counted from where the music (re)started, so
 *   the cuts fall where the music turns;
 * - when the music jumps up (a drop), a cut lands right on it;
 * - a stretch without rhythm is one held shot (split if very long);
 * - no cut is longer than MAX_CUT_S, or shorter than MIN_CUT_S.
 *
 * Deterministic: the same analysis and pace give the same cuts, so a
 * reshuffle (a new seed) changes only the clips, and locked cuts stay put.
 */

export type Pace = 'calm' | 'normal' | 'frantic'

/** One cut's place in the music, before a clip is chosen for it. */
export interface Slot {
  /** Seconds. */
  start: number
  end: number
  /** Beat times inside [start, end), seconds. */
  beats: number[]
  /** The beat period here, seconds (0 in a gap with no beats). */
  beatPeriod: number
  /** How hard the music goes here, 0–1, against the rest of the track. */
  energy: number
  /** No rhythm worth following: a held shot. */
  inGap: boolean
  /** Its length in bars (0.5, 1, 2, 4), or 0 for a held shot. */
  bars: number
}

export const MAX_CUT_S = 9
export const MIN_CUT_S = 0.35
/** A held shot (no rhythm) is split past this. */
export const MAX_HELD_S = 8
/** The music is "jumping up" when a bar is this much harder than the one before. */
const DROP = 0.2

const clamp01 = (x: number) => Math.max(0, Math.min(1, x))

function percentile(values: readonly number[], p: number): number {
  if (!values.length)
    return 0
  const s = [...values].sort((a, b) => a - b)
  const i = Math.min(s.length - 1, Math.max(0, Math.round(p * (s.length - 1))))
  return s[i]
}

/**
 * How hard each beat goes, 0–1: mostly its loudness within the track's range
 * (5th–95th percentile, with a floor of 10 dB on the spread so a song that is
 * loud throughout sits mid-way instead of having its small swings blown up),
 * some of its punch; smoothed over ±2 beats.
 */
export function beatIntensity(a: Pick<MusicAnalysis, 'beats' | 'energy' | 'strength' | 'gaps'>): number[] {
  const n = a.beats.length
  const inGap = a.beats.map(t => a.gaps.some(g => t >= g.start && t < g.end))
  const pool = a.energy.filter((_, i) => !inGap[i])
  const src = pool.length ? pool : a.energy
  const p5 = percentile(src, 0.05)
  const p95 = percentile(src, 0.95)
  const mid = (p5 + p95) / 2
  const span = Math.max(p95 - p5, 10)
  const raw: number[] = []
  for (let i = 0; i < n; i++) {
    const e = clamp01(0.5 + ((a.energy[i] ?? mid) - mid) / span)
    const s = clamp01(((a.strength[i] ?? 1) - 0.5) / 1.5)
    raw.push(0.75 * e + 0.25 * s)
  }
  const out: number[] = []
  for (let i = 0; i < n; i++) {
    let sum = 0
    let k = 0
    for (let j = Math.max(0, i - 2); j <= Math.min(n - 1, i + 2); j++) {
      sum += raw[j]
      k++
    }
    out.push(k ? sum / k : 0.5)
  }
  return out
}

/** How many bars a cut lasts at this intensity and pace. */
export function barsFor(intensity: number, pace: Pace): number {
  if (pace === 'frantic')
    return intensity >= 0.78 ? 0.5 : intensity >= 0.5 ? 1 : 2
  if (pace === 'calm')
    return intensity >= 0.72 ? 2 : 4
  return intensity >= 0.68 ? 1 : intensity >= 0.4 ? 2 : 4
}

/** Beat indices that start bars. Falls back to every fourth beat when the bar lines aren't to be trusted. */
export function downbeats(a: Pick<MusicAnalysis, 'beats' | 'barPos' | 'confidence'>): number[] {
  const marked: number[] = []
  for (let i = 0; i < a.beats.length; i++) {
    if (a.barPos[i] === 0)
      marked.push(i)
  }
  if (a.confidence >= 0.2 && marked.length >= a.beats.length / 8)
    return marked
  const every: number[] = []
  for (let i = 0; i < a.beats.length; i += 4)
    every.push(i)
  return every
}

interface Bar {
  /** Beat index of its downbeat; its beats run to the next bar's. */
  first: number
  last: number
  start: number
  end: number
  intensity: number
  inGap: boolean
}

function barsOf(a: MusicAnalysis, intensity: number[]): Bar[] {
  const d = downbeats(a)
  const n = a.beats.length
  const inGap = a.beats.map(t => a.gaps.some(g => t >= g.start && t < g.end))
  const bars: Bar[] = []
  const period = a.bpm > 0 ? 60 / a.bpm : 0.5
  for (let k = 0; k < d.length; k++) {
    const first = d[k]
    const last = k + 1 < d.length ? d[k + 1] - 1 : n - 1
    const start = a.beats[first]
    let end = k + 1 < d.length ? a.beats[d[k + 1]] : Math.min(a.duration, a.beats[n - 1] + period)
    let sum = 0
    let gaps = 0
    const steps: number[] = []
    for (let i = first; i <= last; i++) {
      sum += intensity[i]
      if (inGap[i])
        gaps++
      if (i > first)
        steps.push(a.beats[i] - a.beats[i - 1])
    }
    const count = last - first + 1
    bars.push({ first, last, start, end, intensity: sum / count, inGap: gaps * 2 > count })
    // The beats stop well before the next bar (a pause in the music, or in a
    // script): the bar ends a beat after its last, and the rest is held.
    const local = steps.length ? median(steps) : period
    const quiet = end - (a.beats[last] + local)
    if (quiet > Math.max(1, local * 1.5)) {
      const cut = a.beats[last] + local
      bars[bars.length - 1].end = cut
      bars.push({ first: last + 1, last, start: cut, end, intensity: 0, inGap: true })
      end = cut
    }
  }
  return mergeShortBars(bars)
}

/**
 * A bar of one or two beats (the bar count jumped: a section came in on a
 * new footing) joins the bar before it, so no cut is a sliver.
 */
function mergeShortBars(bars: Bar[]): Bar[] {
  const out: Bar[] = []
  for (const b of bars) {
    const beats = b.last - b.first + 1
    const prev = out[out.length - 1]
    if (!b.inGap && beats <= 2 && prev && !prev.inGap && Math.abs(prev.end - b.start) < 1e-6) {
      const n = prev.last - prev.first + 1
      out[out.length - 1] = { ...prev, last: b.last, end: b.end, intensity: (prev.intensity * n + b.intensity * beats) / (n + beats) }
      continue
    }
    out.push(b)
  }
  // A short first bar joins the one after it instead.
  if (out.length > 1 && !out[0].inGap && !out[1].inGap && out[0].last - out[0].first + 1 <= 2) {
    const [a, b] = out
    out.splice(0, 2, { ...b, first: a.first, start: a.start, intensity: (a.intensity + b.intensity * 2) / 3 })
  }
  return out
}

/** The local beat period over beats [first, last], seconds. */
function periodOver(a: MusicAnalysis, first: number, last: number): number {
  const d: number[] = []
  for (let i = Math.max(1, first); i <= Math.min(a.beats.length - 1, last + 1); i++)
    d.push(a.beats[i] - a.beats[i - 1])
  return d.length ? median(d) : a.bpm > 0 ? 60 / a.bpm : 0.5
}

function slotOf(a: MusicAnalysis, intensity: number[], start: number, end: number, bars: number, inGap: boolean): Slot {
  const beats: number[] = []
  let sum = 0
  let first = -1
  let last = -1
  for (let i = 0; i < a.beats.length; i++) {
    const t = a.beats[i]
    if (t >= start - 1e-6 && t < end - 1e-6) {
      beats.push(t)
      sum += intensity[i]
      if (first < 0)
        first = i
      last = i
    }
  }
  const energy = beats.length ? sum / beats.length : 0.3
  const beatPeriod = inGap || first < 0 ? 0 : periodOver(a, first, last)
  return { start, end, beats, beatPeriod, energy, inGap, bars: inGap ? 0 : bars }
}

/** Split [start, end) into near-equal held shots no longer than MAX_HELD_S. */
function held(a: MusicAnalysis, intensity: number[], start: number, end: number): Slot[] {
  const parts = Math.max(1, Math.ceil((end - start) / MAX_HELD_S))
  const out: Slot[] = []
  for (let p = 0; p < parts; p++) {
    const s = start + ((end - start) * p) / parts
    const e = start + ((end - start) * (p + 1)) / parts
    out.push(slotOf(a, intensity, s, e, 0, true))
  }
  return out
}

/**
 * The cuts for a piece of music: contiguous slots from 0 to its end.
 * Without enough beats to go on, even 4-second shots.
 */
export function placeCuts(a: MusicAnalysis, pace: Pace = 'normal'): Slot[] {
  const duration = a.duration
  if (!(duration > 0))
    return []
  if (a.beats.length < 8) {
    const out: Slot[] = []
    const parts = Math.max(1, Math.round(duration / 4))
    for (let p = 0; p < parts; p++)
      out.push({ start: (duration * p) / parts, end: (duration * (p + 1)) / parts, beats: [], beatPeriod: 0, energy: 0.5, inGap: true, bars: 0 })
    return out
  }
  const intensity = beatIntensity(a)
  const bars = barsOf(a, intensity)
  const slots: Slot[] = []
  const push = (s: Slot) => {
    if (s.end - s.start > 1e-6)
      slots.push(s)
  }

  // Before the first bar: the intro, held (or folded into the first cut when short).
  let cursor = 0
  if (bars.length && bars[0].start > 0) {
    if (bars[0].start >= 1.2) {
      for (const s of held(a, intensity, 0, bars[0].start))
        push(s)
      cursor = bars[0].start
    }
  }

  // Bar count since the music (re)started, for keeping cuts on phrase lines.
  let phraseStart = 0
  let k = 0
  while (k < bars.length) {
    const bar = bars[k]
    const start = cursor
    if (bar.inGap) {
      let j = k
      while (j + 1 < bars.length && bars[j + 1].inGap)
        j++
      for (const s of held(a, intensity, start, bars[j].end))
        push(s)
      cursor = bars[j].end
      k = j + 1
      phraseStart = k
      continue
    }

    // Look a bar ahead too: a cut that starts calm right before the music
    // lifts should already be short.
    const ahead = k + 1 < bars.length && !bars[k + 1].inGap ? bars[k + 1].intensity : bar.intensity
    const barLen = bar.end - bar.start
    let want = barsFor(Math.max(bar.intensity, (bar.intensity + ahead) / 2), pace)
    // Keep cuts within reach in seconds whatever the tempo.
    while (want > 1 && barLen * want > MAX_CUT_S)
      want /= 2
    if (want < 1 && barLen * want < 0.9)
      want = 1

    if (want < 1) {
      // Half a bar: split it at its third beat.
      const mid = bar.first + 2 <= bar.last ? a.beats[bar.first + 2] : (bar.start + bar.end) / 2
      push(slotOf(a, intensity, start, mid, 0.5, false))
      push(slotOf(a, intensity, mid, bar.end, 0.5, false))
      cursor = bar.end
      k++
      continue
    }

    // On the phrase: a 2-bar cut starts on an even bar, a 4-bar one on a multiple of four.
    let len = want
    while (len > 1 && (k - phraseStart) % len !== 0)
      len /= 2
    // Stop early at a gap, at a drop, or where the music wants shorter cuts.
    let take = 1
    while (take < len && k + take < bars.length) {
      const next = bars[k + take]
      if (next.inGap)
        break
      if (next.intensity - bars[k + take - 1].intensity >= DROP)
        break
      if (barsFor(next.intensity, pace) < take + 1 && barsFor(next.intensity, pace) < len)
        break
      take++
    }
    // Cuts are 1, 2 or 4 bars: one stopped at three keeps two.
    if (take === 3)
      take = 2
    const end = bars[k + take - 1].end
    push(slotOf(a, intensity, start, end, take, false))
    cursor = end
    k += take
  }

  // After the last bar: the outro.
  if (duration - cursor > 0.05) {
    if (duration - cursor < 1.2 && slots.length) {
      const last = slots[slots.length - 1]
      slots[slots.length - 1] = slotOf(a, intensity, last.start, duration, last.bars, last.inGap)
    }
    else {
      for (const s of held(a, intensity, cursor, duration))
        push(s)
    }
  }
  return mergeTiny(a, intensity, slots)
}

/** Fold slots too short to show into the one before (or after, for the first). */
function mergeTiny(a: MusicAnalysis, intensity: number[], slots: Slot[]): Slot[] {
  const out: Slot[] = []
  for (const s of slots) {
    if (s.end - s.start < MIN_CUT_S && out.length) {
      const prev = out[out.length - 1]
      out[out.length - 1] = slotOf(a, intensity, prev.start, s.end, prev.bars, prev.inGap)
    }
    else {
      out.push(s)
    }
  }
  if (out.length > 1 && out[0].end - out[0].start < MIN_CUT_S) {
    const [first, second] = out
    out.splice(0, 2, slotOf(a, intensity, first.start, second.end, second.bars, second.inGap))
  }
  return out
}
