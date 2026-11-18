import type { MusicAnalysis } from './types'
import { median } from './strokes'

/**
 * The beat grid at half or double the detected tempo, for when the beat
 * tracker hears a song an octave off (as playhound's own music motion lets
 * the user pick ×2 or ÷2). Everything downstream (cuts, bars, the clips'
 * stroke targets, the device's music script, the timeline) then uses the
 * adjusted grid. Pure.
 */

export type TempoFactor = 0.5 | 1 | 2

/** A running beat count with every downbeat on a multiple of four (as playhound's beatNumbers). */
function beatNumbers(barPos: readonly number[]): number[] {
  const out: number[] = []
  for (let i = 0; i < barPos.length; i++) {
    if (i === 0) {
      out.push(barPos[0] ?? 0)
      continue
    }
    const skip = (((barPos[i] - barPos[i - 1] - 1) % 4) + 4) % 4
    out.push(out[i - 1] + 1 + skip)
  }
  return out
}

const inGap = (a: Pick<MusicAnalysis, 'gaps'>, t: number) => a.gaps.some(g => t >= g.start && t < g.end)

/**
 * Half: every other beat, the ones on the downbeats and the bars' third
 * beats (barPos 0 and 2), so every other old downbeat is a new one; each
 * kept beat takes the louder and stronger of its pair. Double: a beat
 * between each pair (not inside a gap, nor across a break in the beats),
 * its values the pair's mean; the old downbeats stay downbeats, a bar
 * being four of the new beats. Gaps, duration and confidence stay.
 */
export function scaleTempo(a: MusicAnalysis, factor: TempoFactor): MusicAnalysis {
  if (factor === 1 || a.beats.length < 2)
    return a
  return withShape(a, regrid(a, factor))
}

/** The song's shape (API 5) on a new beat grid: bar confidence from the nearest old beat (none when the old grid had none), each section's first beat found again. */
function withShape(old: MusicAnalysis, a: MusicAnalysis): MusicAnalysis {
  const out = { ...a }
  if (old.barConfidence?.length === old.beats.length) {
    let k = 0
    out.barConfidence = a.beats.map((t) => {
      while (k + 1 < old.beats.length && Math.abs(old.beats[k + 1] - t) <= Math.abs(old.beats[k] - t))
        k++
      return old.barConfidence![k]
    })
  }
  else {
    out.barConfidence = []
  }
  if (old.sections)
    out.sections = old.sections.map(s => ({ ...s, beat: a.beats.findIndex(t => t >= s.start - 0.04 && t < s.end - 0.04) }))
  return out
}

function regrid(a: MusicAnalysis, factor: TempoFactor): MusicAnalysis {
  const n = beatNumbers(a.barPos)
  if (factor === 0.5) {
    const beats: number[] = []
    const energy: number[] = []
    const strength: number[] = []
    const centroid: number[] = []
    const barPos: number[] = []
    for (let i = 0; i < a.beats.length; i++) {
      if (n[i] % 2 !== 0)
        continue
      // Its pair: the next beat, when it's the off one.
      const j = i + 1 < a.beats.length && n[i + 1] === n[i] + 1 ? i + 1 : -1
      beats.push(a.beats[i])
      energy.push(j >= 0 ? Math.max(a.energy[i], a.energy[j]) : a.energy[i])
      strength.push(j >= 0 ? Math.max(a.strength[i], a.strength[j]) : a.strength[i])
      centroid.push(a.centroid[i])
      barPos.push((n[i] / 2) % 4)
    }
    return { ...a, bpm: a.bpm / 2, beats, energy, strength, centroid, barPos }
  }
  // Double.
  const steps: number[] = []
  for (let i = 1; i < a.beats.length; i++)
    steps.push(a.beats[i] - a.beats[i - 1])
  const typical = median(steps)
  const beats: number[] = []
  const energy: number[] = []
  const strength: number[] = []
  const centroid: number[] = []
  const barPos: number[] = []
  for (let i = 0; i < a.beats.length; i++) {
    beats.push(a.beats[i])
    energy.push(a.energy[i])
    strength.push(a.strength[i])
    centroid.push(a.centroid[i])
    barPos.push((2 * n[i]) % 4)
    if (i + 1 >= a.beats.length)
      continue
    const mid = (a.beats[i] + a.beats[i + 1]) / 2
    // Not across a break in the beats, nor inside a gap.
    if (a.beats[i + 1] - a.beats[i] > 1.8 * typical || inGap(a, mid))
      continue
    beats.push(mid)
    energy.push((a.energy[i] + a.energy[i + 1]) / 2)
    strength.push((a.strength[i] + a.strength[i + 1]) / 2)
    centroid.push((a.centroid[i] + a.centroid[i + 1]) / 2)
    barPos.push((2 * n[i] + 1) % 4)
  }
  return { ...a, bpm: a.bpm * 2, beats, energy, strength, centroid, barPos }
}

/** Device strokes per beat the song card offers. */
export type StrokesPerBeat = 0.5 | 1 | 2

/**
 * The device's stroke rate for `spb` strokes a beat at `bpm`, held under
 * the user's speed ceiling: the most strokes a beat (halving) that fit it.
 * `limited` when it had to give way.
 */
export function strokeRate(bpm: number, spb: number, ceiling: number): { spb: number, rate: number, limited: boolean } {
  let k = spb
  while (k > 0.125 && bpm * k > ceiling)
    k /= 2
  return { spb: k, rate: bpm * k, limited: k !== spb }
}

/** The band music.script should stroke in to hit `rate` strokes a minute: a tenth either side. */
export function strokeBand(rate: number): { bandLo: number, bandHi: number } {
  return { bandLo: Math.round(rate * 0.9), bandHi: Math.round(rate * 1.1) }
}
