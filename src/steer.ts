import type { SongFacts } from './facts'
import type { ClipProfile } from './strokes'
import type { MusicAnalysis } from './types'

/**
 * Steering the plan without editing cuts: how busy the cuts are and which
 * clips may come in, by the song's parts (drops, builds, breakdowns, the
 * rest), by stretches painted on the timeline, and overall (Cuts: fewer or
 * more); and pieces pinned to open every drop, build or breakdown. All of
 * it is applied afresh at every plan, so it holds through Reshuffle, as
 * locks do. Pure.
 */

/** How busy the cuts are: as the pace sets them, busier (half as long), calmer (twice as long), or held as long as they go. */
export type CutsWord = 'set' | 'busier' | 'calmer' | 'hold'
export const CUTS_WORDS: readonly CutsWord[] = ['set', 'busier', 'calmer', 'hold']

/** A rule for a part of the song, or a painted stretch. */
export interface SteerRule {
  cuts: CutsWord
  /** Only clips with any of these tags here (lower case); empty for any. */
  tags: string[]
  /** And those clips nowhere else. */
  keep: boolean
}

export type PartKind = 'drop' | 'build' | 'breakdown' | 'other'
export const PART_KINDS: readonly PartKind[] = ['drop', 'build', 'breakdown', 'other']
export type Parts = Record<PartKind, SteerRule>

export const NO_RULE: SteerRule = { cuts: 'set', tags: [], keep: false }
export const NO_PARTS: Parts = { drop: NO_RULE, build: NO_RULE, breakdown: NO_RULE, other: NO_RULE }

/** A stretch painted on the timeline, song seconds, with its own rule. */
export interface Zone extends SteerRule {
  id: string
  start: number
  end: number
}

/** A piece pinned to open every part of a kind (each drop, build or breakdown). */
export interface Pin {
  id: string
  video: string
  /** Seconds of the video. */
  from: number
  to: number
  part: Exclude<PartKind, 'other'>
  title?: string
}

/** Cuts: fewer to more, overall: −2 (four times as long) to 2 (a quarter as long). */
export const DENSITY_MIN = -2
export const DENSITY_MAX = 2

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)
const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : Number.NaN)
const tagList = (x: unknown) => (Array.isArray(x) ? [...new Set(x.filter((t): t is string => typeof t === 'string').map(t => t.trim().toLowerCase()).filter(Boolean))].slice(0, 20) : [])

export function readRule(x: unknown): SteerRule {
  const o = isObj(x) ? x : {}
  return {
    cuts: CUTS_WORDS.includes(o.cuts as CutsWord) ? o.cuts as CutsWord : 'set',
    tags: tagList(o.tags),
    keep: o.keep === true,
  }
}

export function readParts(x: unknown): Parts {
  const o = isObj(x) ? x : {}
  return { drop: readRule(o.drop), build: readRule(o.build), breakdown: readRule(o.breakdown), other: readRule(o.other) }
}

export const readDensity = (x: unknown) => Math.round(Math.max(DENSITY_MIN, Math.min(DENSITY_MAX, Number.isFinite(num(x)) ? num(x) : 0)))

export function readZones(x: unknown): Zone[] {
  if (!Array.isArray(x))
    return []
  const out: Zone[] = []
  for (const z of x) {
    if (!isObj(z) || typeof z.id !== 'string')
      continue
    const start = num(z.start)
    const end = num(z.end)
    if (!(start >= 0) || !(end > start))
      continue
    out.push({ id: z.id, start, end, ...readRule(z) })
  }
  return out.sort((a, b) => a.start - b.start).slice(0, 60)
}

export function readPins(x: unknown): Pin[] {
  if (!Array.isArray(x))
    return []
  const out: Pin[] = []
  for (const p of x) {
    if (!isObj(p) || typeof p.id !== 'string' || typeof p.video !== 'string' || !p.video)
      continue
    const from = num(p.from)
    const to = num(p.to)
    const part = p.part === 'drop' || p.part === 'build' || p.part === 'breakdown' ? p.part : null
    if (!(from >= 0) || !(to > from) || !part)
      continue
    out.push({ id: p.id, video: p.video, from, to, part, ...(typeof p.title === 'string' ? { title: p.title.slice(0, 200) } : {}) })
  }
  return out.slice(0, 12)
}

/** Whether a rule changes anything. */
export const ruleSet = (r: SteerRule) => r.cuts !== 'set' || r.tags.length > 0

/** The song's drops, builds and breakdowns as stretches, in order. */
export interface PartSpan { kind: Exclude<PartKind, 'other'>, start: number, end: number }

/** Without playhound's sections, a drop runs until the next breakdown, at most this long. */
const DROP_S = 30

/**
 * Where the song's parts are: playhound's sections when it names them,
 * else the breakdowns found by loudness and a stretch after each drop.
 * Everything else is 'other'.
 */
export function partSpans(f: Pick<SongFacts, 'sections' | 'breakdowns' | 'drops' | 'duration'>): PartSpan[] {
  if (f.sections) {
    return f.sections
      .filter(s => s.kind === 'drop' || s.kind === 'build' || s.kind === 'breakdown')
      .map(s => ({ kind: s.kind as PartSpan['kind'], start: s.start, end: s.end }))
  }
  const out: PartSpan[] = f.breakdowns.map(b => ({ kind: 'breakdown' as const, start: b.start, end: b.end }))
  for (const d of f.drops) {
    const next = f.breakdowns.find(b => b.start > d + 0.5)
    out.push({ kind: 'drop', start: d, end: Math.min(next?.start ?? f.duration, d + DROP_S, f.duration) })
  }
  return out.sort((a, b) => a.start - b.start)
}

export function partAt(spans: readonly PartSpan[], t: number): PartKind {
  return spans.find(s => t >= s.start - 1e-6 && t < s.end - 1e-6)?.kind ?? 'other'
}

export function zoneAt(zones: readonly Zone[], t: number): Zone | undefined {
  // The last painted wins where two overlap.
  for (let i = zones.length - 1; i >= 0; i--) {
    if (t >= zones[i].start - 1e-6 && t < zones[i].end - 1e-6)
      return zones[i]
  }
  return undefined
}

/** The rule at time t: a painted stretch's where it says something, else its part's. */
export function ruleAt(t: number, spans: readonly PartSpan[], parts: Parts, zones: readonly Zone[]): SteerRule {
  const part = parts[partAt(spans, t)]
  const z = zoneAt(zones, t)
  if (!z)
    return part
  return { cuts: z.cuts !== 'set' ? z.cuts : part.cuts, tags: z.tags.length ? z.tags : part.tags, keep: z.tags.length ? z.keep : part.keep }
}

/** Busier halves a cut's length, calmer doubles it. */
const SHIFT: Record<CutsWord, number> = { set: 0, busier: 1, calmer: -1, hold: 0 }

/**
 * For each beat: how many times its cut length is halved (negative:
 * doubled), from the overall density and the rule there, and whether its
 * cuts are held as long as they go (no flash cuts there either).
 */
export function beatSteer(a: Pick<MusicAnalysis, 'beats'>, spans: readonly PartSpan[], parts: Parts, zones: readonly Zone[], density: number): { shift: number[], hold: boolean[] } {
  const shift: number[] = []
  const hold: boolean[] = []
  for (const t of a.beats) {
    const r = ruleAt(t + 1e-3, spans, parts, zones)
    hold.push(r.cuts === 'hold')
    shift.push(Math.max(-3, Math.min(3, density + SHIFT[r.cuts])))
  }
  return { shift, hold }
}

/** Nothing steers the cut lengths: placeCuts as it always was. */
export const steersCuts = (s: { shift: readonly number[], hold: readonly boolean[] }) => s.shift.some(x => x !== 0) || s.hold.some(Boolean)

/** A cut length in beats, halved `shift` times (doubled when negative), at least a beat. */
export function shiftBeats(beats: number, shift: number): number {
  return Math.max(1, Math.round(beats * 2 ** -shift))
}

/**
 * The clips each slot may take, by the rules where it starts: a section's
 * or a painted stretch's tags, and none of the tags kept for elsewhere.
 * Null where any clip of the pool will do. `tagsOf` gives a video's tags.
 */
export function slotPools(
  slots: readonly { start: number, end: number }[],
  pool: readonly ClipProfile[],
  tagsOf: (video: string) => readonly string[],
  spans: readonly PartSpan[],
  parts: Parts,
  zones: readonly Zone[],
): (ClipProfile[] | null)[] {
  // Tags kept for a part or a stretch: those clips appear nowhere else.
  const kept: { tags: string[], here: (t: number) => boolean }[] = []
  for (const k of PART_KINDS) {
    const r = parts[k]
    if (r.keep && r.tags.length)
      kept.push({ tags: r.tags, here: t => partAt(spans, t) === k && !zoneAt(zones, t)?.tags.length })
  }
  for (const z of zones) {
    if (z.keep && z.tags.length)
      kept.push({ tags: z.tags, here: t => zoneAt(zones, t) === z })
  }
  const any = (video: string, tags: readonly string[]) => {
    const has = tagsOf(video)
    return tags.some(t => has.includes(t))
  }
  const cache = new Map<string, ClipProfile[] | null>()
  return slots.map((s) => {
    const t = s.start + Math.min(0.05, (s.end - s.start) / 2)
    const r = ruleAt(t, spans, parts, zones)
    const not = kept.filter(k => !k.here(t)).flatMap(k => k.tags).filter(x => !r.tags.includes(x))
    if (!r.tags.length && !not.length)
      return null
    const key = `${r.tags.join(',')}|${not.join(',')}`
    if (!cache.has(key)) {
      const list = pool.filter(c => (!r.tags.length || any(c.id, r.tags)) && !(not.length && any(c.id, not)))
      cache.set(key, list.length === pool.length ? null : list)
    }
    return cache.get(key)!
  })
}

/**
 * The slots a pin opens: the first cut of every part of its kind (deck 0
 * in flash cuts, the first panel in a split screen), by slot index.
 */
export function pinSlots(slots: readonly { start: number, lane?: number, panel?: number }[], spans: readonly PartSpan[], pin: Pick<Pin, 'part'>): number[] {
  const out: number[] = []
  for (const sp of spans) {
    if (sp.kind !== pin.part)
      continue
    let best = -1
    slots.forEach((s, i) => {
      if (Math.abs(s.start - sp.start) > 0.12 || (s.lane ?? 0) !== 0 || (s.panel ?? 0) !== 0)
        return
      if (best < 0 || Math.abs(s.start - sp.start) < Math.abs(slots[best].start - sp.start))
        best = i
    })
    if (best >= 0)
      out.push(best)
  }
  return out
}

/**
 * The stretch "Reshuffle this part" plans again, around time t: the
 * painted stretch there, else the song part (a drop, build or breakdown),
 * else what lies between parts.
 */
export function partAround(t: number, spans: readonly PartSpan[], zones: readonly Zone[], duration: number): { start: number, end: number, kind: PartKind | 'zone' } {
  const z = zoneAt(zones, t)
  if (z)
    return { start: z.start, end: z.end, kind: 'zone' }
  const s = spans.find(x => t >= x.start - 1e-6 && t < x.end - 1e-6)
  if (s)
    return { start: s.start, end: s.end, kind: s.kind }
  const before = spans.filter(x => x.end <= t + 1e-6).reduce((m, x) => Math.max(m, x.end), 0)
  const after = spans.filter(x => x.start > t).reduce((m, x) => Math.min(m, x.start), duration)
  return { start: before, end: after, kind: 'other' }
}

/** A painted stretch's ends moved onto the nearest beats (bar lines when one is within half a bar). */
export function snapZone(start: number, end: number, beats: readonly number[], downs: readonly number[], duration: number): { start: number, end: number } {
  const nearest = (list: readonly number[], t: number) => list.reduce((best, b) => (Math.abs(b - t) < Math.abs(best - t) ? b : best), Number.POSITIVE_INFINITY)
  const beat = beats.length > 1 ? (beats[beats.length - 1] - beats[0]) / (beats.length - 1) : 0.5
  // A bar line within a beat, else the nearest beat.
  const snap = (t: number) => {
    const d = nearest(downs, t)
    if (Math.abs(d - t) <= beat)
      return d
    const b = nearest(beats, t)
    return Number.isFinite(b) ? b : t
  }
  let a = Math.max(0, snap(Math.min(start, end)))
  let b = Math.min(duration, snap(Math.max(start, end)))
  if (b - a < 0.5) {
    a = Math.max(0, Math.min(start, end))
    b = Math.min(duration, Math.max(start, end, a + 0.5))
  }
  return { start: a, end: b }
}

/** In a few words, for a painted stretch's label: "busier · #hard". */
export function ruleWords(r: SteerRule): string {
  const cuts = r.cuts === 'busier' ? 'busier' : r.cuts === 'calmer' ? 'calmer' : r.cuts === 'hold' ? 'hold' : ''
  const tags = r.tags.length ? r.tags.map(t => `#${t}`).join(' ') + (r.keep ? ' only here' : '') : ''
  return [cuts, tags].filter(Boolean).join(' · ')
}
