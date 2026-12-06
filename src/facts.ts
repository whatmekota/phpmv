import type { Cut, LeftOut } from './planner'
import type { MusicAnalysis, MusicSection } from './types'
import { beatIntensity } from './cuts'

/**
 * What the page says about a song and a plan, worked out from the data:
 * the song's facts (breakdowns, drops), its energy strip, whether the clip
 * pool is big enough, which key does what, and moving between cuts. Pure.
 */

export interface SongFacts {
  bpm: number
  duration: number
  clarity: 'clear' | 'fairly clear' | 'unclear'
  /** Stretches with no beat, or a long quiet one: seconds. */
  breakdowns: { start: number, end: number }[]
  /** Where the beat comes back in after a breakdown: seconds. With sections, where each drop starts. */
  drops: number[]
  /** Rising into a drop (playhound's sections; none without them). */
  builds: { start: number, end: number }[]
  /** The song's shape as playhound hears it (API 5), same kinds joined; null without it. */
  sections: MusicSection[] | null
}

/** A quiet stretch this long counts as a breakdown. */
const QUIET_S = 8
const QUIET = 0.3

/** playhound's sections, checked and with neighbours of a kind joined; null when there are none worth going by. */
export function sectionsOf(a: Pick<MusicAnalysis, 'sections' | 'duration'>): MusicSection[] | null {
  const raw = a.sections
  if (!Array.isArray(raw) || !raw.length)
    return null
  const out: MusicSection[] = []
  for (const s of raw) {
    if (!s || !(s.end > s.start) || typeof s.kind !== 'string')
      continue
    const last = out[out.length - 1]
    if (last && last.kind === s.kind && s.start <= last.end + 0.05) {
      const span = s.end - last.start
      out[out.length - 1] = { ...last, end: s.end, level: (last.level * (last.end - last.start) + s.level * (s.end - s.start)) / span }
    }
    else {
      out.push({ ...s })
    }
  }
  // One verse from end to end says nothing: the song was too even to tell apart.
  return out.length > 1 ? out : null
}

/** The section at `t`; undefined past the ends. */
export function sectionAt(sections: readonly MusicSection[], t: number): MusicSection | undefined {
  return sections.find(s => t >= s.start - 1e-6 && t < s.end - 1e-6)
}

export function songFacts(a: MusicAnalysis): SongFacts {
  const clarity = a.confidence >= 0.5 ? 'clear' : a.confidence >= 0.25 ? 'fairly clear' : 'unclear'
  const sections = sectionsOf(a)
  if (sections) {
    // A drop: where a drop section starts (not one the song opens with: nothing came before it).
    return {
      bpm: a.bpm,
      duration: a.duration,
      clarity,
      breakdowns: sections.filter(s => s.kind === 'breakdown').map(s => ({ start: s.start, end: s.end })),
      drops: sections.filter(s => s.kind === 'drop' && s.start > 1).map(s => s.start),
      builds: sections.filter(s => s.kind === 'build').map(s => ({ start: s.start, end: s.end })),
      sections,
    }
  }
  const x = beatIntensity(a)
  const spans: { start: number, end: number }[] = a.gaps.filter(g => g.end - g.start >= 2).map(g => ({ ...g }))
  // Long quiet stretches with a beat are breakdowns too.
  for (let i = 0; i < a.beats.length;) {
    if (x[i] >= QUIET) {
      i++
      continue
    }
    let j = i
    while (j + 1 < a.beats.length && x[j + 1] < QUIET)
      j++
    const start = a.beats[i]
    const end = j + 1 < a.beats.length ? a.beats[j + 1] : a.duration
    if (end - start >= QUIET_S)
      spans.push({ start, end })
    i = j + 1
  }
  spans.sort((p, q) => p.start - q.start)
  const breakdowns: { start: number, end: number }[] = []
  for (const s of spans) {
    const last = breakdowns[breakdowns.length - 1]
    if (last && s.start <= last.end + 0.5)
      last.end = Math.max(last.end, s.end)
    else
      breakdowns.push({ ...s })
  }
  // A drop: where the beat comes back in, within 4 s after a breakdown (not one that runs to the end).
  const drops: number[] = []
  for (const b of breakdowns) {
    if (b.end >= a.duration - 1)
      continue
    const i = a.beats.findIndex((t, k) => t >= b.end - 0.05 && t <= b.end + 4 && x[k] >= QUIET)
    if (i >= 0)
      drops.push(a.beats[i])
  }
  return {
    bpm: a.bpm,
    duration: a.duration,
    clarity,
    breakdowns,
    drops,
    builds: [],
    sections: null,
  }
}

/** The song's energy in `n` even bins, 0–1 (the loudest beat in each; 0 with no beat). */
export function energyBins(a: MusicAnalysis, n: number): number[] {
  const out = Array.from<number>({ length: Math.max(1, n) }).fill(0)
  if (!(a.duration > 0))
    return out
  const x = beatIntensity(a)
  const inGap = (t: number) => a.gaps.some(g => t >= g.start && t < g.end)
  a.beats.forEach((t, i) => {
    const b = Math.min(out.length - 1, Math.floor((t / a.duration) * out.length))
    if (!inGap(t))
      out[b] = Math.max(out[b], x[i])
  })
  return out
}

/** A word on the clip pool for a song this long: null when it's fine. */
export function poolAdvice(count: number, durationS: number): { level: 'error' | 'warn', text: string } | null {
  if (count === 0)
    return { level: 'error', text: 'No scripted videos match these filters.' }
  if (count < 3)
    return { level: 'warn', text: `Only ${count} clip${count === 1 ? '' : 's'}: the same ones will keep coming back.` }
  // About a cut every 3 s at most; a clip shown more than ~4 times feels repetitive.
  const cuts = durationS > 0 ? durationS / 3 : 0
  if (cuts && count * 4 < cuts)
    return { level: 'warn', text: `${count} clips for a ${Math.round(durationS / 60)} min song: clips will repeat. Widen the filters for more variety.` }
  return null
}

/**
 * What Use every video says after a plan about the videos (a clips pool's
 * clips) that got no cut anyway: the most telling first as the text, the
 * rest as the detail. Null when every one got a cut.
 */
export function leftNotice(
  left: readonly LeftOut[],
  room: number,
  o: { clips: boolean, name: (l: LeftOut) => string, unread?: readonly string[], sampled?: number, max?: number },
): { text: string, detail?: string } | null {
  const noun = (n: number) => (o.clips ? `clip${n === 1 ? '' : 's'}` : `video${n === 1 ? '' : 's'}`)
  const names = (list: readonly string[]) => (list.length <= 3 ? list.join(', ') : `${list.slice(0, 3).join(', ')} and ${list.length - 3} more`)
  const of = (why: LeftOut['why']) => left.filter(l => l.why === why).map(o.name)
  const lines: string[] = []
  const crowded = of('room')
  if (crowded.length)
    lines.push(`The song has room for ${room} cuts; ${crowded.length} ${noun(crowded.length)} didn’t fit: ${names(crowded)}.`)
  if (o.sampled)
    lines.push(`Only ${o.max ?? 400} ${noun(2)} are read for one PMV: ${o.sampled} more were left out.`)
  const still = of('still')
  if (still.length)
    lines.push(`Nothing moves in ${still.length === 1 ? 'the script of' : 'the scripts of'} ${names(still)}, so ${still.length === 1 ? 'it’s' : 'they’re'} left out.`)
  if (o.unread?.length)
    lines.push(`Couldn’t read ${o.unread.length === 1 ? 'the script of' : 'the scripts of'} ${names(o.unread)}, so ${o.unread.length === 1 ? 'it’s' : 'they’re'} left out.`)
  const place = of('place')
  if (place.length)
    lines.push(`No cut could take ${names(place)}: too short for the cuts, banned, or kept out by a part’s tags.`)
  if (!lines.length)
    return null
  const [text, ...rest] = lines
  if (crowded.length || o.sampled)
    rest.push('More cuts (Cuts, under the pace cards) or a longer song make room for more.')
  return rest.length ? { text, detail: rest.join(' ') } : { text }
}

export type KeyAction = 'play' | 'reshuffle' | 'lock' | 'prev' | 'next' | 'help' | 'mute' | 'muteMusic' | 'clipLouder' | 'clipQuieter' | 'louder' | 'quieter' | 'like' | 'ban' | 'undo' | 'delete'

/** What a key does on the page; null when it isn't ours (or the user is typing). Esc is never ours: it's panic. */
export function keyAction(e: { key: string, ctrlKey?: boolean, metaKey?: boolean, altKey?: boolean, shiftKey?: boolean }, typing: boolean): KeyAction | null {
  if (typing)
    return null
  // Ctrl+Z (Cmd+Z): undo; any other modifier key isn't ours.
  if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'z' || e.key === 'Z'))
    return 'undo'
  if (e.ctrlKey || e.metaKey || e.altKey)
    return null
  switch (e.key) {
    case ' ': return 'play'
    case 'r': case 'R': return 'reshuffle'
    case 'l': case 'L': return 'lock'
    case 'ArrowLeft': return 'prev'
    case 'ArrowRight': return 'next'
    case '?': return 'help'
    // M: the picked cut's clip (or the music, with no cut picked); Shift+M always the music.
    case 'm': case 'M': return e.shiftKey ? 'muteMusic' : 'mute'
    case '[': return 'clipQuieter'
    case ']': return 'clipLouder'
    case 'u': case 'U': return 'like'
    case 'd': case 'D': return 'ban'
    case 'Delete': case 'Backspace': return 'delete'
    case 'ArrowUp': case '+': case '=': return 'louder'
    case 'ArrowDown': case '-': return 'quieter'
    default: return null
  }
}

/**
 * How many cuts a plan has, said one way everywhere: `cuts` the planned cuts
 * (a split screen's panels are one cut; flash parts' deck runs aren't
 * cuts), `changes` how often the picture changes (every flash cut too).
 */
export function cutCounts(shots: readonly Cut[], shown: readonly Cut[]): { cuts: number, changes: number } {
  const planned = new Set(shots.filter(s => s.lane === undefined).map(s => s.start.toFixed(3)))
  const changes = new Set(shown.map(c => c.start.toFixed(3)))
  return { cuts: planned.size, changes: changes.size }
}

/** Which planned cut (1-based, as cutCounts counts them) shot i is; 0 for a deck run. */
export function cutNumber(shots: readonly Cut[], i: number): number {
  const s = shots[i]
  if (!s || s.lane !== undefined)
    return 0
  const starts = [...new Set(shots.filter(x => x.lane === undefined).map(x => x.start))].sort((a, b) => a - b)
  return starts.findIndex(t => Math.abs(t - s.start) < 1e-6) + 1
}

/**
 * The planned cut before or after `selected`, in time order (deck runs that
 * start together in deck order). With none selected, the one at `t`.
 */
export function neighbourShot(shots: readonly Cut[], selected: number, dir: 1 | -1, t = 0): number {
  if (!shots.length)
    return -1
  const order = shots.map((s, i) => i).sort((p, q) => shots[p].start - shots[q].start || (shots[p].lane ?? -1) - (shots[q].lane ?? -1))
  const at = order.indexOf(selected)
  if (at < 0) {
    const k = order.findIndex(i => shots[i].end > t)
    return order[k < 0 ? order.length - 1 : k]
  }
  return order[Math.max(0, Math.min(order.length - 1, at + dir))]
}

/** Why a cut is where it is, in a few words; '' when it isn't known (a deck's run, an older project). */
export function whyWords(c: Pick<Cut, 'why' | 'onStroke'>): string {
  if (!c.why)
    return ''
  const where = c.why === 'drop' ? 'cut on the drop' : c.why === 'bar' ? 'cut on a bar line' : c.why === 'beat' ? 'cut on a beat' : 'held shot: no beat here'
  return c.onStroke ? `${where}, as a stroke bottoms out` : where
}

/** The tempo of the music under [start, end), beats a minute: from the beats there, else the song's. */
export function localBpm(a: Pick<MusicAnalysis, 'beats' | 'bpm'>, start: number, end: number): number {
  const d: number[] = []
  let prev = -1
  for (const t of a.beats) {
    if (t >= end + 1e-6)
      break
    if (t >= start - 1e-6) {
      if (prev >= 0)
        d.push(t - prev)
      prev = t
    }
  }
  if (d.length < 2)
    return a.bpm
  d.sort((x, y) => x - y)
  const m = d[d.length >> 1]
  return m > 0 ? 60 / m : a.bpm
}

/** A plan at a glance: what the planner managed, for the line over the timeline. */
export interface PlanSummary {
  /** Clip pieces chosen (cuts, panels and deck runs). */
  pieces: number
  /** Of those fitted to a rhythm: the share whose strokes land on the beat (within a twentieth of a period), 0-1. */
  onBeat: number
  /** Their mean speed change, 0-0.25. */
  nudge: number
  /** Pieces shown before in this PMV. */
  again: number
  /** Different videos shown. */
  videos: number
  /** Cuts (not deck runs) that start on a device stroke bottom, and how many cuts there are with a rhythm. */
  onStroke: number
  rhythmic: number
}

export function planSummary(shots: readonly Cut[], shown: readonly Cut[] = shots): PlanSummary {
  const fitted = shots.filter(c => c.ratio > 0)
  const starts = new Map<string, Cut>()
  for (const c of shown) {
    if (c.why && c.why !== 'held')
      starts.set(c.start.toFixed(3), c)
  }
  return {
    pieces: shots.length,
    onBeat: fitted.length ? fitted.filter(c => c.error < 0.05).length / fitted.length : 0,
    nudge: fitted.length ? fitted.reduce((n, c) => n + Math.abs(c.rate - 1), 0) / fitted.length : 0,
    again: shots.filter(c => c.again).length,
    videos: new Set(shots.map(c => c.video)).size,
    onStroke: [...starts.values()].filter(c => c.onStroke).length,
    rhythmic: starts.size,
  }
}

/** The summary as a line: "96% on the beat · speed ±2% · 31 videos · 4 repeats · 52 of 54 cuts on a stroke". */
export function summaryWords(s: PlanSummary): string {
  if (!s.pieces)
    return ''
  const parts = [`${Math.round(s.onBeat * 100)}% on the beat`, `speed ±${Math.round(s.nudge * 100)}%`, `${s.videos} video${s.videos === 1 ? '' : 's'}`]
  if (s.again)
    parts.push(`${s.again} repeat${s.again === 1 ? '' : 's'}`)
  if (s.onStroke)
    parts.push(`${s.onStroke} of ${s.rhythmic} cuts on a stroke`)
  return parts.join(' · ')
}
