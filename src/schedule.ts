import type { Cut } from './planner'
import { integral } from './ramps'

/**
 * When each cut plays, for the player. Pure: the player asks it, every
 * frame, which cut is on, which come next, and where in its clip a cut
 * should be at a given song time.
 */

/** The cut playing at song time `t` (the last one starting at or before it); -1 before the first. */
export function cutIndexAt(cuts: readonly Cut[], t: number): number {
  let lo = 0
  let hi = cuts.length - 1
  let found = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (cuts[mid].start <= t + 1e-6) {
      found = mid
      lo = mid + 1
    }
    else {
      hi = mid - 1
    }
  }
  return found
}

/** Where cut's clip should be at song time t, seconds (its speed ramp included). */
export function sourceTimeAt(cut: Cut, t: number): number {
  return cut.from + cut.rate * integral(cut.ramp, cut.start, t)
}

/** Cuts to have ready from the one at index `i`: it and the next `ahead`. */
export function window(cuts: readonly Cut[], i: number, ahead: number): number[] {
  const out: number[] = []
  for (let k = Math.max(0, i); k < cuts.length && k <= i + ahead; k++)
    out.push(k)
  return out
}

/** Where to park a cut's clip before it plays: `preroll` seconds early (at its speed), so it's moving when it shows. Null when that would start before the clip does. */
export function prerollFrom(cut: Cut, preroll: number): number | null {
  const at = cut.from - preroll * cut.rate
  return at >= 0 ? at : null
}

/** A clip this close to where its cut wants it is on it, seconds (a thirtieth of a stroke at 150 a minute). */
export const ON_TIME_S = 0.012
/** How hard a drifting clip is pulled back: its speed bends by this share of the drift (in seconds), so it closes in about a third of a second. */
const PULL = 3
/** The most a clip's speed bends: on screen (it must not show), and hidden before its cut (nobody sees it, so whatever gets it there). */
export const BEND_SHOWN = 0.12
export const BEND_HIDDEN = 0.5

/**
 * The speed correction for a clip drifting off its cut. `drift` is how far
 * ahead it is, seconds. Within `snap` its speed bends to pull it back, by
 * up to `bend`; beyond, it's sought.
 *
 * A clip starts late by however long its decoder takes to get going, a
 * different time for every file: pulled back too gently (it was ±5%, at
 * half the drift) a clip 60 ms late was still 30 ms late a second on, and
 * side by side in a split screen each panel was off the beat by its own
 * amount. Now a hidden clip is pulled onto its cut before it shows, and a
 * shown one within a few hundred ms.
 */
export function correction(drift: number, snap = 0.25, bend = BEND_SHOWN): { seek: boolean, factor: number } {
  if (Math.abs(drift) > snap)
    return { seek: true, factor: 1 }
  if (Math.abs(drift) < ON_TIME_S)
    return { seek: false, factor: 1 }
  return { seek: false, factor: 1 - Math.max(-bend, Math.min(bend, drift * PULL)) }
}

/** "1:05.2" */
export function clock(s: number, tenths = false): string {
  if (!Number.isFinite(s) || s < 0)
    s = 0
  const m = Math.floor(s / 60)
  const sec = s - m * 60
  const whole = Math.floor(sec)
  const base = `${m}:${String(whole).padStart(2, '0')}`
  return tenths ? `${base}.${Math.floor((sec - whole) * 10)}` : base
}
