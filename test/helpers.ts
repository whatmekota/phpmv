import type { Action } from '../src/strokes.ts'
import type { MusicAnalysis } from '../src/types.ts'

/** Even strokes from `t0` to `t1` seconds at `spm`, bottoms at `lo`, tops at `hi`. */
export function strokesScript(t0: number, t1: number, spm: number, lo = 0, hi = 100): Action[] {
  const period = 60 / spm
  const out: Action[] = []
  for (let t = t0; t <= t1 + 1e-9; t += period) {
    out.push({ at: Math.round(t * 1000), pos: lo })
    if (t + period / 2 <= t1 + 1e-9)
      out.push({ at: Math.round((t + period / 2) * 1000), pos: hi })
  }
  return out
}

/** A plain 4/4 analysis: `bpm` for `duration` s, loudness per beat from `energyAt(t)`. */
export function analysis(duration: number, bpm: number, energyAt: (t: number) => number = () => -12, opts: Partial<MusicAnalysis> = {}): MusicAnalysis {
  const p = 60 / bpm
  const beats: number[] = []
  for (let t = 0; t < duration - 1e-9; t += p)
    beats.push(Math.round(t * 1000) / 1000)
  return {
    duration,
    bpm,
    beats,
    energy: beats.map(energyAt),
    centroid: beats.map(() => 10),
    strength: beats.map(() => 1),
    barPos: beats.map((_, i) => i % 4),
    confidence: 0.8,
    gaps: [],
    barConfidence: [],
    sections: [],
    ...opts,
  }
}
