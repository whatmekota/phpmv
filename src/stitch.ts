import type { Cut } from './planner'
import { sourceSpan } from './planner'
import { unwarp } from './ramps'
import type { Action } from './strokes'
import { positionAt } from './strokes'

/**
 * A device script that follows the clips: each cut's piece of its clip's own
 * script, moved to where the cut plays and stretched by its speed, joined
 * end to end.
 *
 * At a cut the two scripts rarely agree on where the stroke is, and a jump
 * there would slam the device. So around each cut point the last BLEND_MS of
 * one and the first of the next are replaced by a straight move between
 * them, and a final pass keeps every move under a speed limit by making it
 * shallower (its timing kept, as playhound's own music script does).
 */

/** Each side of a cut point given over to the join, ms. */
export const BLEND_MS = 90
/** The fastest move allowed, position units per ms: a full stroke in 150 ms. */
export const MAX_SPEED = 100 / 150

export interface StitchOptions {
  blendMs?: number
  maxSpeed?: number
}

/** One cut's piece of its clip's script, in song ms, with points at both ends. */
export function piece(cut: Cut, actions: readonly Action[]): Action[] {
  const startMs = cut.start * 1000
  const endMs = cut.end * 1000
  const fromMs = cut.from * 1000
  const toMs = fromMs + sourceSpan(cut) * 1000
  // Clip time back to song time, through the cut's speed ramp.
  const map = (at: number) => unwarp(cut.ramp, cut.start, (at - fromMs) / 1000 / cut.rate) * 1000
  const out: Action[] = [{ at: startMs, pos: positionAt(actions, fromMs) }]
  for (const a of actions) {
    if (a.at <= fromMs)
      continue
    if (a.at >= toMs)
      break
    out.push({ at: map(a.at), pos: a.pos })
  }
  out.push({ at: endMs, pos: positionAt(actions, toMs) })
  return out
}

/** Keep every move under `maxSpeed` (units/ms) by shortening it; times stay. */
export function limitSpeed(actions: Action[], maxSpeed: number): Action[] {
  for (let i = 1; i < actions.length; i++) {
    const prev = actions[i - 1]
    const a = actions[i]
    const dt = a.at - prev.at
    const room = maxSpeed * dt
    if (Math.abs(a.pos - prev.pos) > room)
      a.pos = prev.pos + Math.sign(a.pos - prev.pos) * room
  }
  return actions
}

/**
 * Stitch the cuts' scripts. `scriptOf` gives a clip's stroke actions (empty
 * for none: that cut holds still at the middle).
 */
export function stitch(cuts: readonly Cut[], scriptOf: (video: string) => readonly Action[], opts: StitchOptions = {}): Action[] {
  const blend = opts.blendMs ?? BLEND_MS
  const maxSpeed = opts.maxSpeed ?? MAX_SPEED
  const pieces = cuts.map((c) => {
    const actions = scriptOf(c.video)
    return actions.length ? piece(c, actions) : [{ at: c.start * 1000, pos: 50 }, { at: c.end * 1000, pos: 50 }]
  })
  // Half-width of the join at the end of cut i: short cuts give less to it,
  // so their own strokes still show.
  const lenMs = (i: number) => (cuts[i].end - cuts[i].start) * 1000
  const join = (i: number) => Math.min(blend, lenMs(i) / 4, lenMs(i + 1) / 4)
  const out: Action[] = []
  for (let i = 0; i < pieces.length; i++) {
    const p = pieces[i]
    const head = i > 0 ? cuts[i].start * 1000 + join(i - 1) : -Infinity
    const tail = i + 1 < pieces.length ? cuts[i].end * 1000 - join(i) : Infinity
    if (i > 0)
      out.push({ at: head, pos: positionAt(p, head) })
    for (const a of p) {
      if (a.at > head && a.at < tail)
        out.push(a)
    }
    if (i + 1 < pieces.length)
      out.push({ at: tail, pos: positionAt(p, tail) })
  }
  // Whole ms, strictly increasing.
  const clean: Action[] = []
  for (const a of out) {
    const at = Math.round(a.at)
    if (clean.length && at <= clean[clean.length - 1].at)
      continue
    clean.push({ at, pos: Math.max(0, Math.min(100, a.pos)) })
  }
  return limitSpeed(clean, maxSpeed).map(a => ({ at: a.at, pos: Math.round(a.pos) }))
}

/** A .funscript file for these actions. */
export function funscript(actions: readonly Action[], title: string): string {
  return JSON.stringify({
    version: '1.0',
    inverted: false,
    range: 100,
    metadata: { title, creator: 'phpmv', description: 'Made with phpmv for playhound' },
    actions: actions.map(a => ({ at: Math.round(a.at), pos: Math.round(a.pos) })),
  })
}
