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

/**
 * A gentle speed correction for a clip drifting off its cut: within `snap`
 * seconds the speed bends (at most ±5%) to pull it back; beyond, it's sought.
 */
export function correction(drift: number, snap = 0.25): { seek: boolean, factor: number } {
  if (Math.abs(drift) > snap)
    return { seek: true, factor: 1 }
  if (Math.abs(drift) < 0.02)
    return { seek: false, factor: 1 }
  return { seek: false, factor: 1 - Math.max(-0.05, Math.min(0.05, drift * 0.5)) }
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
