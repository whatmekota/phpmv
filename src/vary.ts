import type { Action } from './strokes'

/**
 * Variation in the music's strokes, as playhound's own music motion has it:
 * now and then two quick strokes in the time of one, the way a fill does,
 * and some strokes that come up short. Only the device's script changes:
 * the cuts were planned on the plain strokes and still land on their bottoms
 * (a doubled stroke's middle bottom is an extra one, between two of them).
 *
 * The same stroke always gets the same answer for a seed, so a PMV played
 * again strokes the same way. Pure.
 */

/** A number in [0, 1) that is always the same for the same stroke and seed. */
function hash01(n: number, seed: number): number {
  let h = Math.imul(n ^ 0x9E3779B9, 0x85EBCA6B) ^ Math.imul(seed + 0x27D4EB2F, 0xC2B2AE35)
  h ^= h >>> 15
  h = Math.imul(h, 0x2C1B3C6D)
  h ^= h >>> 12
  h = Math.imul(h, 0x297A2D39)
  h ^= h >>> 15
  return (h >>> 0) / 4294967296
}

export interface StrokeVariation {
  /** 1 for a plain stroke, 2 for two strokes in its time. */
  times: 1 | 2
  /** How much of its depth the stroke uses, 0–1. */
  depth: number
}

/**
 * What stroke `n` does at `amount` (0–1) of variation. Doubles come in
 * pairs, starting on an even stroke (1 1 1 1 2 2 1 1), and only where
 * `canDouble`; a stroke not doubled may come up short. playhound's
 * strokeVariation, so the two feel alike.
 */
export function strokeVariation(n: number, amount: number, canDouble: boolean, seed = 0): StrokeVariation {
  const a = Math.min(1, Math.max(0, Number.isFinite(amount) ? amount : 0))
  if (a <= 0)
    return { times: 1, depth: 1 }
  const times = canDouble && hash01(Math.floor(n / 2), seed) < a * 0.3 ? 2 : 1
  const short = times === 1 && hash01(n, seed + 7) < a * 0.35
  const depth = short ? 1 - a * (0.35 + 0.25 * hash01(n, seed + 13)) : 1
  return { times, depth }
}

/** A stroke of the music's plan, ms: its bottom, its top, and the next bottom. */
export interface PlanStroke { at: number, top: number, end: number }

/** The action at t (within a few ms), by binary search; -1 for none. */
function actionAt(actions: readonly Action[], t: number): number {
  let lo = 0
  let hi = actions.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (actions[mid].at < t)
      lo = mid + 1
    else
      hi = mid
  }
  let best = -1
  for (const i of [lo - 1, lo]) {
    if (i >= 0 && i < actions.length && Math.abs(actions[i].at - t) <= 3 && (best < 0 || Math.abs(actions[i].at - t) < Math.abs(actions[best].at - t)))
      best = i
  }
  return best
}

/**
 * The music's script with variation in it. `strokes` are the strokes it was
 * made from; `maxSpm` the speed ceiling: a stroke is doubled only when its
 * halves stay under it (the ceiling is a full-depth stroke at that rate,
 * so a shallow stroke may double where a deep one can't).
 */
export function varyActions(actions: readonly Action[], strokes: readonly PlanStroke[], amount: number, maxSpm: number, seed = 0): Action[] {
  if (!(amount > 0) || !strokes.length || actions.length < 2)
    return [...actions]
  const out = actions.map(a => ({ ...a }))
  const drop = new Set<number>()
  const add: Action[] = []
  /** Position units a ms at the ceiling. */
  const limit = (100 * Math.max(1, maxSpm)) / 30000
  strokes.forEach((s, n) => {
    const iB = actionAt(actions, s.at)
    const iT = actionAt(actions, s.top)
    if (iB < 0 || iT <= iB)
      return
    const pB = actions[iB].pos
    const pT = actions[iT].pos
    const amp = Math.abs(pT - pB)
    const up = s.top - s.at
    const down = s.end - s.top
    if (amp < 5 || !(up > 0) || !(down > 0))
      return
    const canDouble = amp / (Math.min(up, down) / 2) <= limit
    const v = strokeVariation(n, amount, canDouble, seed)
    if (v.times === 2) {
      // Bottom, top, bottom, top, the next bottom: each leg half as long.
      const mid = s.at + (s.end - s.at) / 2
      drop.add(iT)
      add.push({ at: Math.round(s.at + up / 2), pos: pT }, { at: Math.round(mid), pos: pB }, { at: Math.round(mid + up / 2), pos: pT })
    }
    else if (v.depth < 1) {
      out[iT].pos = Math.round(pB + (pT - pB) * v.depth)
    }
  })
  const merged = [...out.filter((_, i) => !drop.has(i)), ...add].sort((a, b) => a.at - b.at)
  const clean: Action[] = []
  for (const a of merged) {
    if (clean.length && clean[clean.length - 1].at === a.at)
      clean[clean.length - 1] = a
    else
      clean.push(a)
  }
  return clean
}
