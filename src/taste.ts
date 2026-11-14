import type { Slot } from './cuts'
import type { ClipProfile } from './strokes'
import type { MusicSection } from './types'
import { strokeSpeed } from './strokes'

/**
 * What the planner weighs besides the beat: how hard a clip goes against
 * how hard the music goes (intensity), how a cut joins the one before
 * (match cuts), and what the user liked or banned. Pure.
 */

// ─── Intensity ─────────────────────────────────────────────────────────────

/** The pool's range of stroke speed (log, 10th–90th percentile), to put any segment on a 0–1 scale. */
export function speedRange(clips: readonly ClipProfile[]): { lo: number, hi: number } {
  const v: number[] = []
  for (const c of clips) {
    for (const r of c.runs) {
      for (let i = r.from; i <= r.to; i += Math.max(1, Math.floor((r.to - r.from + 1) / 8)))
        v.push(Math.log(strokeSpeed(c.strokes[i])))
    }
  }
  if (v.length < 4)
    return { lo: Math.log(150), hi: Math.log(900) }
  v.sort((a, b) => a - b)
  const lo = v[Math.floor(v.length * 0.1)]
  const hi = v[Math.floor(v.length * 0.9)]
  return hi - lo < 0.3 ? { lo: lo - 0.15, hi: hi + 0.15 } : { lo, hi }
}

/** A speed (units/s) on the pool's 0–1 scale. */
export function intensityOf(speed: number, range: { lo: number, hi: number }): number {
  return Math.max(0, Math.min(1, (Math.log(Math.max(1, speed)) - range.lo) / (range.hi - range.lo)))
}

/**
 * How hard each slot's clip should go, 0–1: the music's energy, calm in
 * breakdowns, the hardest from a drop for two bars, and rising through the
 * build-up (four bars) into it.
 */
export function intensityTargets(slots: readonly Slot[], facts: { drops: readonly number[], sections?: readonly MusicSection[] | null }, beat: number): number[] {
  const bar = 4 * Math.max(0.2, beat)
  const sections = facts.sections
  if (sections?.length) {
    // By the song's shape: the hardest clips through a drop (hardest of all as it lands), calm ones in a
    // breakdown, rising through a build from where the music is to nearly a drop's; else the music's energy.
    return slots.map((s) => {
      const mid = (s.start + s.end) / 2
      const sec = sections.find(x => mid >= x.start && mid < x.end)
      let want = s.inGap ? Math.min(0.25, s.energy) : s.energy
      if (sec?.kind === 'drop')
        want = Math.max(want, s.start < sec.start + 2 * bar ? 0.95 : 0.8)
      else if (sec?.kind === 'breakdown')
        want = Math.min(want, 0.25)
      else if (sec?.kind === 'build')
        want = Math.max(Math.min(want, 0.5), 0.4 + 0.5 * Math.min(1, (mid - sec.start) / Math.max(0.1, sec.end - sec.start)))
      else if (sec?.kind === 'intro' || sec?.kind === 'outro')
        want = Math.min(want, 0.6)
      return Math.max(0, Math.min(1, want))
    })
  }
  return slots.map((s) => {
    let want = s.inGap ? Math.min(0.25, s.energy) : s.energy
    for (const d of facts.drops) {
      const mid = (s.start + s.end) / 2
      if (s.start >= d - 0.05 && s.start < d + 2 * bar)
        want = Math.max(want, 0.95)
      else if (mid < d && mid >= d - 4 * bar)
        want = Math.max(want, 0.5 + 0.4 * (1 - (d - mid) / (4 * bar)))
    }
    return Math.max(0, Math.min(1, want))
  })
}

/**
 * How much beat fit taste may trade, from the strongest of its settings
 * (0-1): up to the middle (the default) next to none, so clips land on the
 * beat as well as without it; above, up to about a tenth of a beat.
 */
export function tasteSlack(strength: number): number {
  const s = Math.max(0, Math.min(1, strength))
  return s <= 0.5 ? 0.1 * s : 0.05 + 0.5 * (s - 0.5)
}

// ─── Match cuts ────────────────────────────────────────────────────────────

/**
 * How badly two moments of stroke join, 0–1.5: the position apart (0–1), and
 * half more when they move opposite ways. Top into top, bottom into bottom,
 * moving the same way, is 0.
 */
export function matchCost(a: { pos: number, dir: number }, b: { pos: number, dir: number }): number {
  return Math.abs(a.pos - b.pos) / 100 + (a.dir && b.dir && a.dir !== b.dir ? 0.5 : 0)
}

/** How far apart two pictures' average colours are, 0–1 (brightness counts most). */
export function colorCost(a: readonly number[] | null | undefined, b: readonly number[] | null | undefined): number {
  if (!a || !b)
    return 0
  const luma = (c: readonly number[]) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]
  const dl = Math.abs(luma(a) - luma(b)) / 255
  const dc = (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2])) / (3 * 255)
  return Math.min(1, 0.7 * dl * 2 + 0.3 * dc * 2)
}

// ─── Likes and bans ────────────────────────────────────────────────────────

/** A piece of a video the user liked or banned: `key` is its fingerprint (or library id), seconds of it. */
export interface Pref { key: string, from: number, to: number, title?: string }
export interface Prefs { likes: Pref[], bans: Pref[] }

export const NO_PREFS: Prefs = { likes: [], bans: [] }
/** Likes of the same video this close count as one place it's good. */
const NEAR_S = 15

export function readPrefs(x: unknown): Prefs {
  const list = (v: unknown): Pref[] => (Array.isArray(v) ? v : [])
    .filter((p): p is Pref => !!p && typeof p.key === 'string' && Number.isFinite(p.from) && Number.isFinite(p.to) && p.to > p.from)
    .map(p => ({ key: p.key, from: p.from, to: p.to, ...(typeof p.title === 'string' ? { title: p.title } : {}) }))
  const o = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>
  return { likes: list(o.likes).slice(-500), bans: list(o.bans).slice(-500) }
}

/** Add a piece, merging it with one of the same video it overlaps. */
export function addPref(list: readonly Pref[], p: Pref): Pref[] {
  const out: Pref[] = []
  let merged = { ...p }
  for (const q of list) {
    if (q.key === merged.key && q.from <= merged.to && merged.from <= q.to)
      merged = { ...merged, from: Math.min(q.from, merged.from), to: Math.max(q.to, merged.to) }
    else
      out.push(q)
  }
  return [...out, merged]
}

/** A piece of a banned range: never shown. */
export function isBanned(prefs: Prefs, key: string, from: number, to: number): boolean {
  return prefs.bans.some(b => b.key === key && from < b.to + 0.25 && to > b.from - 0.25)
}

/** What liking does to a candidate's cost: less for a liked video, less again near the liked piece. */
export function prefCost(prefs: Prefs, key: string, from: number, to: number): number {
  let cost = 0
  for (const l of prefs.likes) {
    if (l.key !== key)
      continue
    cost = Math.min(cost, -0.3)
    if (from < l.to + NEAR_S && to > l.from - NEAR_S)
      return -0.6
  }
  return cost
}
