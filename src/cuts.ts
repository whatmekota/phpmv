import type { Knot } from './ramps'
import type { Rules } from './rules'
import type { MusicAnalysis, MusicSection } from './types'
import { beatsFor, PRESETS } from './rules'
import { shiftBeats } from './steer'
import { median } from './strokes'

/**
 * Where the cuts go: on the music's bar lines, as long as the music is calm.
 *
 * The rules (src/rules.ts has their values per preset), roughly as an editor
 * cuts a PMV:
 * - a cut lands on a downbeat (or any beat, when the rules say so); calm
 *   passages get long cuts, intense ones short (lengths in beats);
 * - a cut keeps to the phrase: a 2-bar cut starts on an even bar, a 4-bar
 *   one on a multiple of four, counted from where the music (re)started, so
 *   the cuts fall where the music turns;
 * - when the music jumps up (a drop), a cut lands right on it;
 * - a stretch without rhythm is one held shot (split if very long), or
 *   keeps cutting;
 * - flash cuts: in intense steady parts (a drop's kicks), or everywhere,
 *   a cut every beat or two between a few clips that keep playing (decks,
 *   see laneRunSlots);
 * - no cut is longer than MAX_CUT_S, or shorter than the rules' minimum.
 *
 * Deterministic: the same analysis and rules give the same cuts, so a
 * reshuffle (a new seed) changes only the clips, and locked cuts stay put.
 */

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
  /** Its length in bars (0.25 a beat, 0.5, 1, 2, 4), or 0 for a held shot. */
  bars: number
  /** A flash cut: shown from a deck that keeps playing (see laneRunSlots). */
  flash?: boolean
  /** For a deck's run of one clip in flash cuts: which deck. */
  lane?: number
  /** How hard its clip should go, 0-1 (taste.intensityTargets). */
  want?: number
  /** A speed ramp over it (ramps.ts). */
  ramp?: Knot[]
  /** A build-up: its clip's speed nudge leans to this (1.075 = 7.5% fast), so it plays a little faster, strokes still on the beat. */
  lean?: number
  /** Split screen: this panel of `panels`, side by side; its clip should be portrait. */
  panel?: number
  panels?: number
  /** Why the cut is where it is (refineCuts): a bar line, a beat, a drop, or a held shot where there's no beat. */
  why?: CutWhy
  /** It starts on one of the device's stroke bottoms. */
  onStroke?: boolean
}

export type CutWhy = 'bar' | 'beat' | 'drop' | 'held'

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

/** Bar lines surer than this (playhound's barConfidence, 0–1) are gone by. */
export const BAR_SURE = 0.3

/**
 * Where the bar lines are sure, per beat: playhound's barConfidence (API
 * 5) when it has one, else null (not known: the whole song is judged by
 * its beat confidence, as before).
 */
function barSure(a: Pick<MusicAnalysis, 'beats' | 'barConfidence'>): boolean[] | null {
  const c = a.barConfidence
  return Array.isArray(c) && c.length === a.beats.length ? c.map(x => x >= BAR_SURE) : null
}

/**
 * Beat indices that start bars. Falls back to every fourth beat when the bar
 * lines aren't to be trusted. With playhound's bar confidence, that is
 * judged stretch by stretch: where the downbeat isn't clear, bars are
 * counted in fours from where the stretch (or the song's section) starts,
 * which is where the music itself turns, rather than from a guessed one.
 */
export function downbeats(a: Pick<MusicAnalysis, 'beats' | 'barPos' | 'confidence' | 'barConfidence' | 'sections'>): number[] {
  const marked: number[] = []
  for (let i = 0; i < a.beats.length; i++) {
    if (a.barPos[i] === 0)
      marked.push(i)
  }
  const sure = barSure(a)
  if (sure) {
    const starts = new Set((a.sections ?? []).map(s => s.beat).filter(b => b >= 0))
    const out: number[] = []
    let count = 0
    for (let i = 0; i < a.beats.length; i++) {
      if (sure[i]) {
        if (a.barPos[i] === 0)
          out.push(i)
        count = 0
        continue
      }
      // Unsure: in fours from where the unsure stretch, or a section, starts.
      if (i === 0 || sure[i - 1] || starts.has(i))
        count = 0
      if (count % 4 === 0)
        out.push(i)
      count++
    }
    return out
  }
  if (a.confidence >= 0.2 && marked.length >= a.beats.length / 8)
    return marked
  const every: number[] = []
  for (let i = 0; i < a.beats.length; i += 4)
    every.push(i)
  return every
}

/**
 * How hard the music goes for cutting, per beat: its intensity, bent by
 * the section it is in when playhound names them. A drop cuts short
 * whatever its loudness (at least `intenseFrom`), a breakdown long (under
 * `calmBelow`), and a build shortens as it goes, from calm to intense over
 * its last quarter. Elsewhere the intensity as it is.
 */
export function cutIntensity(a: Pick<MusicAnalysis, 'beats'>, intensity: readonly number[], sections: readonly MusicSection[] | null | undefined, r: Pick<Rules, 'calmBelow' | 'intenseFrom' | 'sections'>): number[] {
  if (!sections?.length || !r.sections)
    return [...intensity]
  const out = [...intensity]
  let k = 0
  for (let i = 0; i < a.beats.length; i++) {
    const t = a.beats[i]
    while (k + 1 < sections.length && t >= sections[k].end - 1e-6)
      k++
    const s = sections[k]
    if (t < s.start - 1e-6 || t >= s.end)
      continue
    if (s.kind === 'drop') {
      out[i] = Math.max(out[i], Math.min(1, r.intenseFrom + 0.02))
    }
    else if (s.kind === 'breakdown') {
      out[i] = Math.min(out[i], Math.max(0, r.calmBelow - 0.02))
    }
    else if (s.kind === 'build') {
      const along = (t - s.start) / Math.max(0.1, s.end - s.start)
      const lo = Math.max(0, r.calmBelow - 0.02)
      const hi = Math.min(1, r.intenseFrom + 0.02)
      // In steps of a quarter of the build, so a cut's length holds for a phrase.
      out[i] = lo + (hi - lo) * Math.min(1, Math.floor(along * 4) / 3)
    }
  }
  return out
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

/** Split [start, end) into near-equal held shots no longer than `most` seconds (MAX_HELD_S). */
function held(a: MusicAnalysis, intensity: number[], start: number, end: number, most = MAX_HELD_S): Slot[] {
  const parts = Math.max(1, Math.ceil((end - start) / most))
  const out: Slot[] = []
  for (let p = 0; p < parts; p++) {
    const s = start + ((end - start) * p) / parts
    const e = start + ((end - start) * (p + 1)) / parts
    out.push(slotOf(a, intensity, s, e, 0, true))
  }
  return out
}

/**
 * How many portrait clips side by side, for the rule and the pool: auto
 * when the pool is mostly portrait (3 with enough of them, else 2), 2 or 3
 * when asked and there are that many; 0 for none.
 */
export function panelsFor(rule: Rules['split'], portrait: number, pool: number): number {
  if (rule === 'off' || portrait < 2)
    return 0
  if (rule === 'auto')
    return portrait / Math.max(1, pool) >= 0.4 ? (portrait >= 3 ? 3 : 2) : 0
  const want = rule === '3' ? 3 : 2
  return portrait >= want ? want : 2
}

/**
 * Split screen: each cut outside the flash parts (only the intense ones,
 * if asked) becomes `panels` slots side by side, panel 0 to panels - 1.
 */
export function splitSlots(display: readonly Slot[], panels: number, onlyIntense: boolean, intenseFrom: number): Slot[] {
  if (panels < 2)
    return [...display]
  const out: Slot[] = []
  for (const s of display) {
    if (s.flash || (onlyIntense && (s.inGap || s.energy < intenseFrom))) {
      out.push(s)
      continue
    }
    for (let k = 0; k < panels; k++)
      out.push({ ...s, panel: k, panels })
  }
  return out
}

/** Steady beats: every spacing over [first, last+1] within 15% of their median. */
function steady(a: MusicAnalysis, first: number, last: number): boolean {
  const d: number[] = []
  for (let i = first + 1; i <= Math.min(a.beats.length - 1, last + 1); i++)
    d.push(a.beats[i] - a.beats[i - 1])
  if (d.length < 2)
    return false
  const m = median(d)
  return d.every(x => Math.abs(Math.log(x / m)) < 0.15)
}

/** Every beat as a unit of its own (for cuts on any beat), with long pauses held as gaps. */
function beatUnits(a: MusicAnalysis, intensity: number[]): Bar[] {
  const n = a.beats.length
  const inGap = a.beats.map(t => a.gaps.some(g => t >= g.start && t < g.end))
  const out: Bar[] = []
  for (let i = 0; i < n; i++) {
    const local = periodOver(a, Math.max(0, i - 2), Math.min(n - 1, i + 1))
    const end = i + 1 < n ? a.beats[i + 1] : Math.min(a.duration, a.beats[i] + local)
    const quiet = end - (a.beats[i] + local)
    if (quiet > Math.max(1, local * 1.5)) {
      out.push({ first: i, last: i, start: a.beats[i], end: a.beats[i] + local, intensity: intensity[i], inGap: inGap[i] })
      out.push({ first: i + 1, last: i, start: a.beats[i] + local, end, intensity: 0, inGap: true })
    }
    else {
      out.push({ first: i, last: i, start: a.beats[i], end, intensity: intensity[i], inGap: inGap[i] })
    }
  }
  return out
}

/** How many beats a unit holds. */
const beatCount = (u: Bar) => Math.max(1, u.last - u.first + 1)

/** What steers placeCuts beyond the rules (steer.ts, clipPool.ts). */
export interface PlaceOptions {
  /** Per beat: how many times its cut length is halved (negative: doubled). */
  shift?: readonly number[]
  /** Per beat: cuts as long as they go there, and no flash cuts. */
  hold?: readonly boolean[]
  /** No cut longer than this, seconds (a pool of short clips). */
  maxCutS?: number
}

/**
 * The cuts for a piece of music: contiguous slots from 0 to its end.
 * Without enough beats to go on, even 4-second shots.
 */
export function placeCuts(a: MusicAnalysis, r: Rules = PRESETS.normal, o: PlaceOptions = {}): Slot[] {
  const duration = a.duration
  const maxCut = Math.min(MAX_CUT_S, o.maxCutS ?? MAX_CUT_S)
  const maxHeld = Math.min(MAX_HELD_S, o.maxCutS ?? MAX_HELD_S)
  const shiftAt = (u: Bar) => o.shift?.[u.first] ?? 0
  const holdAt = (u: Bar) => !!o.hold?.[u.first]
  /** Units that cut alike: a cut doesn't run on from one into another. */
  const steerOf = (u: Bar) => (holdAt(u) ? 'h' : String(shiftAt(u)))
  if (!(duration > 0))
    return []
  if (a.beats.length < 8) {
    const out: Slot[] = []
    const parts = Math.max(1, Math.round(duration / Math.min(4, maxCut)))
    for (let p = 0; p < parts; p++)
      out.push({ start: (duration * p) / parts, end: (duration * (p + 1)) / parts, beats: [], beatPeriod: 0, energy: 0.5, inGap: true, bars: 0 })
    return out
  }
  const intensity = beatIntensity(a)
  const byBar = r.snap === 'bar'
  const beatInGap = a.beats.map(t => a.gaps.some(g => t >= g.start && t < g.end))
  // How long cuts are goes by the song's sections too; a slot's own energy (how deep its clip should stroke) stays the music's.
  const forCuts = cutIntensity(a, intensity, a.sections, r)
  const units = byBar ? barsOf(a, forCuts) : beatUnits(a, forCuts)
  const slots: Slot[] = []
  const push = (s: Slot) => {
    if (s.end - s.start > 1e-6)
      slots.push(s)
  }
  const period = a.bpm > 0 ? 60 / a.bpm : 0.5

  /** A stretch with no beat: held, or cut at the in-between length. */
  function gap(start: number, end: number) {
    if (r.gaps === 'hold') {
      for (const s of held(a, intensity, start, end, maxHeld))
        push(s)
      return
    }
    const piece = Math.min(maxHeld, Math.max(r.minCutS, r.midBeats * period))
    const parts = Math.max(1, Math.round((end - start) / piece))
    for (let p = 0; p < parts; p++)
      push(slotOf(a, intensity, start + ((end - start) * p) / parts, start + ((end - start) * (p + 1)) / parts, 0, true))
  }

  // Which units flash: steady stretches of at least two bars, everywhere or
  // only where intense. Where the beat is uneven no clip at one speed could
  // stay on it for a deck's whole run: normal cuts there.
  const flash = units.map((u) => {
    if (u.inGap || r.flash === 'off' || holdAt(u))
      return false
    const isSteady = steady(a, u.first, Math.min(a.beats.length - 1, u.first + 7))
    return r.flash === 'always' ? isSteady : isSteady && u.intensity >= r.intenseFrom
  })
  {
    for (let k = 0; k < units.length;) {
      if (!flash[k]) {
        k++
        continue
      }
      let j = k
      let beats = 0
      while (j < units.length && flash[j])
        beats += beatCount(units[j++])
      if (beats < 8) {
        for (let x = k; x < j; x++)
          flash[x] = false
      }
      k = j
    }
  }

  // Before the first unit: the intro, held (or folded into the first cut when short).
  let cursor = 0
  if (units.length && units[0].start >= 1.2) {
    gap(0, units[0].start)
    cursor = units[0].start
  }

  // Unit count since the music (re)started, for keeping cuts on phrase lines.
  let phraseStart = 0
  let k = 0
  while (k < units.length) {
    const unit = units[k]
    const start = cursor
    if (unit.inGap) {
      let j = k
      while (j + 1 < units.length && units[j + 1].inGap)
        j++
      gap(start, units[j].end)
      cursor = units[j].end
      k = j + 1
      phraseStart = k
      continue
    }

    if (flash[k]) {
      let j = k
      while (j + 1 < units.length && flash[j + 1])
        j++
      const first = unit.first
      const last = units[j].last
      const end = units[j].end
      // A cut every flashBeats beats, longer if that would be too short to see.
      const p = periodOver(a, first, last)
      let step = r.flashBeats
      while (step * p < Math.max(r.minCutS, 0.25) && step < 16)
        step *= 2
      // A beat inside a gap (a bar running into a break) ends the flash cuts: the rest is held.
      let stop = last + 1
      for (let i = first; i <= last; i++) {
        if (beatInGap[i]) {
          stop = i
          break
        }
      }
      for (let i = first; i < stop; i += step) {
        const s = i === first ? start : a.beats[i]
        const e = i + step < stop ? a.beats[i + step] : stop <= last ? a.beats[stop] : end
        push({ ...slotOf(a, intensity, s, e, step / 4, false), flash: true })
      }
      if (stop <= last)
        gap(stop === first ? start : a.beats[stop], end)
      cursor = end
      k = j + 1
      continue
    }

    // Look a bar ahead too: a cut that starts calm right before the music
    // lifts should already be short.
    const aheadUnits = byBar ? 1 : 4
    let ahead = unit.intensity
    if (k + aheadUnits < units.length && !units[k + aheadUnits].inGap)
      ahead = units[k + aheadUnits].intensity
    // A bar counts as four beats here even when a short bar was folded into it.
    const beatLen = (unit.end - unit.start) / (byBar ? 4 : beatCount(unit))
    // Held here (steer.ts): as long as a cut goes; else busier or calmer than the rules by halves.
    let want = holdAt(unit) ? r.maxBeats : Math.max(r.minBeats, Math.min(r.maxBeats, shiftBeats(beatsFor(Math.max(unit.intensity, (unit.intensity + ahead) / 2), r), shiftAt(unit))))
    // Keep cuts within reach in seconds whatever the tempo (and the clips' lengths).
    const floorBeats = o.maxCutS ? Math.max(1, r.minBeats) : Math.max(4, r.minBeats)
    while (want > floorBeats && beatLen * want > maxCut)
      want = Math.floor(want / 2)
    while (want < r.maxBeats && beatLen * want < r.minCutS)
      want *= 2

    if (byBar && want < 4) {
      // Under a bar: split it into pieces of two beats (or one).
      const chunk = want >= 2 ? 2 : 1
      for (let i = unit.first; i <= unit.last; i += chunk) {
        const s = i === unit.first ? start : a.beats[i]
        const e = i + chunk <= unit.last ? a.beats[i + chunk] : unit.end
        push(slotOf(a, intensity, s, e, chunk / 4, false))
      }
      cursor = unit.end
      k++
      continue
    }

    // In units: whole bars (1, 2, 4, 8…), or beats.
    let len = byBar ? 2 ** Math.floor(Math.log2(want / 4)) : want
    // On the phrase: a 2-bar cut starts on an even bar, a 4-bar one on a multiple of four.
    if (byBar) {
      while (len > 1 && (k - phraseStart) % len !== 0)
        len /= 2
    }
    // Stop early at a gap, a flash part, a drop, or where the music wants shorter cuts.
    const per = byBar ? 4 : 1
    let take = 1
    while (take < len && k + take < units.length) {
      const next = units[k + take]
      if (next.inGap || flash[k + take])
        break
      if (r.drops && next.intensity - units[k + take - 1].intensity >= DROP)
        break
      // Into a part (or a painted stretch) that cuts differently.
      if (steerOf(next) !== steerOf(unit))
        break
      const nextWants = holdAt(next) ? Number.POSITIVE_INFINITY : shiftBeats(beatsFor(next.intensity, r), shiftAt(next)) / per
      if (nextWants < take + 1 && nextWants < len)
        break
      take++
    }
    // Bar cuts are 1, 2 or 4 bars: one stopped at three keeps two.
    if (byBar && take === 3)
      take = 2
    const end = units[k + take - 1].end
    let beats = 0
    for (let x = k; x < k + take; x++)
      beats += beatCount(units[x])
    push(slotOf(a, intensity, start, end, beats / 4, false))
    cursor = end
    k += take
  }

  // After the last unit: the outro.
  if (duration - cursor > 0.05) {
    if (duration - cursor < 1.2 && slots.length) {
      const last = slots[slots.length - 1]
      slots[slots.length - 1] = { ...slotOf(a, intensity, last.start, duration, last.bars, last.inGap), ...(last.flash ? { flash: true } : {}) }
    }
    else {
      gap(cursor, duration)
    }
  }
  return mergeTiny(a, intensity, slots, Math.min(MIN_CUT_S, r.minCutS))
}

/** Fold slots too short to show into the one before (or after, for the first). */
function mergeTiny(a: MusicAnalysis, intensity: number[], slots: Slot[], min: number): Slot[] {
  const out: Slot[] = []
  const keep = (s: Slot, from: Slot) => (from.flash ? { ...s, flash: true } : s)
  for (const s of slots) {
    if (s.end - s.start < min && out.length) {
      const prev = out[out.length - 1]
      out[out.length - 1] = keep(slotOf(a, intensity, prev.start, s.end, prev.bars, prev.inGap), prev)
    }
    else {
      out.push(s)
    }
  }
  if (out.length > 1 && out[0].end - out[0].start < min) {
    const [first, second] = out
    out.splice(0, 2, keep(slotOf(a, intensity, first.start, second.end, second.bars, second.inGap), second))
  }
  return out
}

/**
 * The decks' runs in flash parts: each of `decks` lanes plays one clip for
 * deckBars bars, then the next, the lanes' changes staggered so that only
 * one changes at a time and the others cover for it while it does. Each
 * run is a slot of its own for the planner, so its clip is fitted (and
 * nudged, and phase-aligned) over the whole run exactly like a normal cut:
 * whichever deck is on top shows a stroke bottoming out on the beat.
 */
export function laneRunSlots(a: MusicAnalysis, display: readonly Slot[], r: Rules): Slot[] {
  const intensity = beatIntensity(a)
  const out: Slot[] = []
  const G = Math.max(1, r.deckBars * 4)
  const L = Math.max(2, r.decks)
  for (let i = 0; i < display.length;) {
    if (!display[i].flash) {
      i++
      continue
    }
    let j = i
    while (j + 1 < display.length && display[j + 1].flash)
      j++
    const R0 = display[i].start
    const R1 = display[j].end
    i = j + 1
    const all: number[] = []
    a.beats.forEach((t, b) => {
      if (t >= R0 - 1e-6 && t < R1 - 1e-6)
        all.push(b)
    })
    // One clip at one speed can't follow a tempo change: where the beat
    // clearly changes speed (for at least two beats, at least 8 beats on
    // from the last change), every deck starts a new run.
    const step = (b: number) => a.beats[all[b]] - a.beats[all[b - 1]]
    const parts = [0]
    for (let b = 5; b + 1 < all.length; b++) {
      const ref = median([step(b - 4), step(b - 3), step(b - 2), step(b - 1)])
      const off = (x: number) => Math.abs(Math.log(x / ref)) > 0.15
      if (off(step(b)) && off(step(b + 1)) && b - parts[parts.length - 1] >= 8)
        parts.push(b)
    }
    parts.push(all.length)
    for (let p = 0; p + 1 < parts.length; p++)
      lanesOver(p === 0 ? R0 : a.beats[all[parts[p]]], p + 2 < parts.length ? a.beats[all[parts[p + 1]]] : R1, all.slice(parts[p], parts[p + 1]))
  }
  return out

  /** Staggered runs for every deck over [R0, R1), whose beats are `idx`. */
  function lanesOver(R0: number, R1: number, idx: number[]) {
    for (let lane = 0; lane < L; lane++) {
      const off = Math.round((lane * G) / L)
      const cuts = [R0]
      for (let b = off; b < idx.length; b += G) {
        const t = a.beats[idx[b]]
        if (t > R0 + 1e-6)
          cuts.push(t)
      }
      // A last run shorter than half a run joins the one before it.
      if (cuts.length > 1) {
        const lastBeats = idx.filter(b => a.beats[b] >= cuts[cuts.length - 1] - 1e-6).length
        if (lastBeats < G / 2)
          cuts.pop()
      }
      cuts.push(R1)
      for (let c = 0; c + 1 < cuts.length; c++)
        out.push({ ...slotOf(a, intensity, cuts[c], cuts[c + 1], r.deckBars, false), lane })
    }
  }
}

export interface RefineOptions {
  /** Where the device's strokes bottom out, song seconds, ascending (its script's; none when it follows the clips). */
  bottoms?: readonly number[] | null
  /** Where the beat comes back in after a breakdown (facts.songFacts). */
  drops?: readonly number[]
}

/** A cut already this close to a stroke bottom is on it. */
const ON_STROKE_S = 0.02

/** Index of the value nearest `t` in an ascending list; -1 when empty. */
function nearest(list: readonly number[], t: number): number {
  if (!list.length)
    return -1
  let lo = 0
  let hi = list.length - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (list[mid] <= t)
      lo = mid
    else
      hi = mid
  }
  return Math.abs(list[hi] - t) < Math.abs(list[lo] - t) ? hi : lo
}

/**
 * The cuts placed by the music, put right by what else is known:
 *
 * - a cut on every drop (where the beat comes back in after a breakdown):
 *   the nearest cut moves there when it's within a beat or so, else the cut
 *   it falls in is split there, so the picture changes as the drop hits and
 *   not at the bar line the beat tracker happened to count;
 * - flash cuts on the device's stroke bottoms (rules.flashOn): where it
 *   strokes slower than the flash cuts would go (every other beat, say),
 *   the clip changes on every bottom rather than on bottoms and tops alike;
 * - every cut onto the device's nearest stroke bottom, when one is within
 *   half a beat (rules.onStrokes): a beat tracker and a scripter rarely
 *   agree to the frame, and a cut a moment off the stroke shows.
 *
 * Each slot also learns why it is where it is, for the page. Deterministic.
 */
export function refineCuts(a: MusicAnalysis, slots: readonly Slot[], r: Rules, o: RefineOptions = {}): Slot[] {
  if (!slots.length)
    return []
  const intensity = beatIntensity(a)
  const typical = a.bpm > 0 ? 60 / a.bpm : 0.5
  const minLen = Math.max(0.25, Math.min(MIN_CUT_S, r.minCutS))
  const bottoms = o.bottoms?.length ? o.bottoms : null
  interface Seg { start: number, end: number, inGap: boolean, flash?: boolean, drop?: boolean, period: number }
  let segs: Seg[] = slots.map(s => ({ start: s.start, end: s.end, inGap: s.inGap, period: s.beatPeriod || typical, ...(s.flash ? { flash: true } : {}) }))

  // A cut on every drop.
  if (r.drops) {
    for (const d of o.drops ?? []) {
      const at = segs.findIndex(s => Math.abs(s.start - d) <= 0.06)
      if (at >= 0) {
        segs[at].drop = true
        continue
      }
      const i = segs.findIndex(s => d > s.start && d < s.end)
      if (i < 0 || segs[i].flash)
        continue
      const s = segs[i]
      const near = 1.5 * s.period
      if (i > 0 && d - s.start <= near && s.end - d >= minLen && !segs[i - 1].flash) {
        // Just after a cut: that cut waits for the drop.
        segs[i - 1].end = d
        s.start = d
        s.drop = true
      }
      else if (i + 1 < segs.length && s.end - d <= near && d - s.start >= minLen && !segs[i + 1].flash) {
        // Just before one: it comes early, on the drop.
        s.end = d
        segs[i + 1].start = d
        segs[i + 1].drop = true
      }
      else if (d - s.start >= minLen && s.end - d >= minLen) {
        segs.splice(i, 1, { ...s, end: d }, { ...s, start: d, drop: true })
      }
      // From the drop on there's a beat again, whatever the bar it fell in was.
      const hit = segs.find(x => x.start === d)
      if (hit?.inGap && a.beats.filter(t => t >= d - 1e-6 && t < hit.end - 1e-6).length >= 2)
        hit.inGap = false
    }
  }

  // Flash cuts on the device's stroke bottoms.
  if (bottoms && r.flashOn === 'stroke') {
    const out: Seg[] = []
    for (let i = 0; i < segs.length;) {
      if (!segs[i].flash) {
        out.push(segs[i++])
        continue
      }
      let j = i
      while (j + 1 < segs.length && segs[j + 1].flash)
        j++
      const stretch = segs.slice(i, j + 1)
      const R0 = stretch[0].start
      const R1 = stretch[stretch.length - 1].end
      i = j + 1
      const inside = bottoms.filter(t => t >= R0 - ON_STROKE_S && t < R1 - minLen)
      const gaps: number[] = []
      for (let k = 1; k < inside.length; k++)
        gaps.push(inside[k] - inside[k - 1])
      const sp = median(gaps)
      // How long a flash cut is here, as placed on the beats.
      const cutLen = median(stretch.map(s => s.end - s.start))
      if (inside.length < 4 || !(sp > 0)) {
        out.push(...stretch)
        continue
      }
      // Never faster than the beats would cut: every k-th bottom.
      const every = Math.max(1, Math.round(cutLen / sp))
      const pts = [R0]
      const first = inside[0] - R0 <= ON_STROKE_S ? every : 0
      for (let k = first; k < inside.length; k += every) {
        if (inside[k] - pts[pts.length - 1] >= minLen)
          pts.push(inside[k])
      }
      pts.push(R1)
      // Where the device rests, the beats carry on.
      const all: number[] = []
      for (let k = 0; k + 1 < pts.length; k++) {
        all.push(pts[k])
        if (pts[k + 1] - pts[k] > 2.5 * Math.max(cutLen, every * sp)) {
          for (const s of stretch) {
            if (s.start - all[all.length - 1] >= 0.6 * cutLen && pts[k + 1] - s.start >= 0.6 * cutLen)
              all.push(s.start)
          }
        }
      }
      all.push(R1)
      for (let k = 0; k + 1 < all.length; k++) {
        const from = stretch.find(s => all[k] < s.end - 1e-6) ?? stretch[stretch.length - 1]
        out.push({ ...from, start: all[k], end: all[k + 1], drop: k === 0 && stretch[0].drop })
      }
    }
    segs = out
  }

  // Every cut onto the nearest stroke bottom within half a beat.
  const onStroke = segs.map(() => false)
  if (bottoms) {
    for (let i = 1; i < segs.length; i++) {
      const b = segs[i].start
      const k = nearest(bottoms, b)
      const t = bottoms[k]
      const off = Math.abs(t - b)
      if (off <= ON_STROKE_S) {
        onStroke[i] = true
        continue
      }
      if (!r.onStrokes || off > 0.5 * Math.min(segs[i].period, segs[i - 1].period))
        continue
      if (t - segs[i - 1].start < minLen || segs[i].end - t < minLen)
        continue
      segs[i - 1].end = t
      segs[i].start = t
      onStroke[i] = true
    }
    if (segs.length && Math.abs(bottoms[nearest(bottoms, segs[0].start)] - segs[0].start) <= ON_STROKE_S)
      onStroke[0] = true
  }

  // A bar line is one for saying so only where playhound is sure of it.
  const sure = barSure(a)
  const downs = downbeats(a).filter(i => !sure || sure[i]).map(i => a.beats[i])
  return segs.map((g, i) => {
    let count = 0
    for (const t of a.beats) {
      if (t >= g.start - 0.06 && t < g.end - 0.06)
        count++
    }
    const bars = g.inGap ? 0 : Math.max(1, count) / 4
    const k = nearest(downs, g.start)
    const why: CutWhy = g.drop ? 'drop' : g.inGap ? 'held' : k >= 0 && Math.abs(downs[k] - g.start) <= 0.5 * g.period && !g.flash ? 'bar' : 'beat'
    return {
      ...slotOf(a, intensity, g.start, g.end, bars, g.inGap),
      ...(g.flash ? { flash: true } : {}),
      why,
      ...(onStroke[i] ? { onStroke: true } : {}),
    }
  })
}
