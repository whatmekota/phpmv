import type { Action, Stroke } from './strokes'
import type { MusicAnalysis } from './types'
import { cleanActions, median, runsOf, strokesOf } from './strokes'

/**
 * The beats of a PMV, read off its script.
 *
 * A PMV's script already encodes its music: the scripter put a stroke on the
 * beat, faster where the music is faster, harder where it is louder, and
 * stopped where it breaks down. So its stroke bottoms are beats, its tempo
 * changes are the music's, and its pauses are gaps. Bars aren't marked; each
 * steady section is counted in fours from its first stroke, since scripters
 * start a pattern on a downbeat.
 *
 * Scripters also stroke double time in a fast song's busy parts and half
 * time in slow ones; a section is brought to a beat level of 0.3–1.1 s
 * (55–200 bpm) by taking every other bottom or adding midpoints, so cut
 * lengths in bars stay sensible.
 *
 * The result has the shape of music.analyse's, so cut placement treats both
 * the same way.
 */

/** Beats closer than this are one beat. */
const SAME_BEAT_S = 0.05
/** A pause longer than this between strokes is a gap in the music. */
const GAP_S = 1.5

function beatLevel(times: number[], period: number): { times: number[], period: number } {
  let t = times
  let p = period
  while (p < 0.3 && t.length > 2) {
    t = t.filter((_, i) => i % 2 === 0)
    p *= 2
  }
  if (p > 1.1) {
    const out: number[] = []
    for (let i = 0; i < t.length; i++) {
      out.push(t[i])
      if (i + 1 < t.length)
        out.push((t[i] + t[i + 1]) / 2)
    }
    t = out
    p /= 2
  }
  return { times: t, period: p }
}

/** Loudness stand-in for a stroke: its speed in position units a second, as dB against a brisk 400/s. */
function strokeEnergy(s: Stroke | undefined): number {
  if (!s)
    return -30
  const speed = (2 * s.amp) / Math.max(0.05, s.end - s.start)
  return 20 * Math.log10(Math.max(5, speed) / 400)
}

/** The stroke under time t: the last starting at or before it. */
function strokeAt(strokes: readonly Stroke[], t: number): Stroke | undefined {
  let lo = 0
  let hi = strokes.length - 1
  let found: Stroke | undefined
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (strokes[mid].start <= t + 1e-6) {
      found = strokes[mid]
      lo = mid + 1
    }
    else {
      hi = mid - 1
    }
  }
  return found
}

/** Beats from a script; null when it has too few strokes to say. */
export function analysisFromScript(raw: readonly Action[], durationS: number): MusicAnalysis | null {
  const actions = cleanActions(raw)
  const strokes = strokesOf(actions, { minAmp: 6 })
  if (strokes.length < 8)
    return null
  const lastAt = actions.length ? actions[actions.length - 1].at / 1000 : 0
  const duration = Math.max(durationS || 0, lastAt)
  const sections = runsOf(strokes, { tolerance: 0.2, minAmp: 0, minStrokes: 1 })

  const beats: number[] = []
  const barPos: number[] = []
  const energy: number[] = []
  const gaps: { start: number, end: number }[] = []
  let count = 0
  let prevEnd = 0
  for (const sec of sections) {
    const bottoms: number[] = []
    for (let i = sec.from; i <= sec.to; i++)
      bottoms.push(strokes[i].start)
    bottoms.push(strokes[sec.to].end)
    const level = beatLevel(bottoms, sec.period)
    const pause = sec.start - prevEnd
    // A new phrase after a pause. A section that runs straight on (a tempo
    // change) keeps counting, so no bar is cut short where it changes.
    if (pause > SAME_BEAT_S)
      count = 0
    if (pause > Math.max(GAP_S, 2 * level.period))
      gaps.push({ start: prevEnd, end: sec.start })
    for (const t of level.times) {
      if (beats.length && t <= beats[beats.length - 1] + SAME_BEAT_S)
        continue
      beats.push(t)
      barPos.push(count % 4)
      energy.push(strokeEnergy(strokeAt(strokes, t)))
      count++
    }
    prevEnd = sec.end
  }
  if (duration - prevEnd > GAP_S)
    gaps.push({ start: prevEnd, end: duration })
  if (beats.length < 8)
    return null

  const d: number[] = []
  for (let i = 1; i < beats.length; i++) {
    const g = beats[i] - beats[i - 1]
    if (!gaps.some(x => beats[i - 1] >= x.start - SAME_BEAT_S && beats[i] <= x.end + SAME_BEAT_S))
      d.push(g)
  }
  const period = median(d) || 0.5
  // How steady it is: spread of the beat spacing around each section's own.
  const dev = median(d.map((g, i) => (i ? Math.abs(Math.log(g / d[i - 1])) : 0)))
  const confidence = Math.max(0, Math.min(1, 1 - dev * 4))
  return {
    duration,
    bpm: 60 / period,
    beats,
    energy,
    centroid: beats.map(() => 0),
    strength: beats.map(() => 1),
    barPos,
    confidence,
    gaps,
  }
}

export type BeatSource = 'auto' | 'audio' | 'script'

/**
 * Which beats to cut a Re-video on. Auto prefers the soundtrack's (it knows
 * the bar lines) when they are clear, and the script's otherwise.
 */
export function chooseBeats(audio: MusicAnalysis | null, script: MusicAnalysis | null, pref: BeatSource): { analysis: MusicAnalysis, from: 'audio' | 'script' } | null {
  if (pref === 'audio')
    return audio ? { analysis: audio, from: 'audio' } : script ? { analysis: script, from: 'script' } : null
  if (pref === 'script')
    return script ? { analysis: script, from: 'script' } : audio ? { analysis: audio, from: 'audio' } : null
  if (audio && (audio.confidence >= 0.35 || !script))
    return { analysis: audio, from: 'audio' }
  return script ? { analysis: script, from: 'script' } : null
}
