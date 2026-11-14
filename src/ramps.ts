/**
 * Speed ramps: the picture at half speed into a drop, snapping back to its
 * speed on the first kick, and a little faster through the build-up before.
 *
 * Half speed keeps the strokes on the beat: a clip stroking on every beat
 * strokes on every other one. A fraction in between would leave its
 * strokes between beats, so a slow-down is always a half. The build-up's
 * speed-up goes through the fit instead (buildUps: those cuts lean their
 * speed nudge to the fast side), so its strokes stay exactly on the beat.
 *
 * A ramp is a speed multiplier over song time, straight lines between knots
 * (1 outside them). A clip under a ramp is at `from + rate * integral of m`:
 * its own time runs at rate * m. The stroke fit works in that warped time
 * (warpTimes, onBeatTargets), so the clip's bottoms land on the beats.
 */

export interface Knot {
  /** Song seconds. */
  t: number
  /** Speed multiplier. */
  m: number
}

export type RampMode = 'off' | 'subtle' | 'strong'

/** The multiplier at t. */
export function rampAt(ramp: readonly Knot[] | undefined, t: number): number {
  if (!ramp?.length || t <= ramp[0].t || t >= ramp[ramp.length - 1].t)
    return 1
  for (let i = 1; i < ramp.length; i++) {
    if (t <= ramp[i].t) {
      const a = ramp[i - 1]
      const b = ramp[i]
      return b.t > a.t ? a.m + ((b.m - a.m) * (t - a.t)) / (b.t - a.t) : b.m
    }
  }
  return 1
}

/** ∫ m dt from t0 to t1 (t1 ≥ t0): the clip time that passes, per unit of rate. */
export function integral(ramp: readonly Knot[] | undefined, t0: number, t1: number): number {
  if (t1 <= t0)
    return t1 - t0 < 0 ? -integral(ramp, t1, t0) : 0
  if (!ramp?.length)
    return t1 - t0
  // Breakpoints: the knots inside, and the ends.
  const pts = [t0, ...ramp.map(k => k.t).filter(t => t > t0 && t < t1), t1]
  let sum = 0
  for (let i = 1; i < pts.length; i++)
    sum += ((rampAt(ramp, pts[i - 1] + 1e-9) + rampAt(ramp, pts[i] - 1e-9)) / 2) * (pts[i] - pts[i - 1])
  return sum
}

/** The song time t at which ∫ m from t0 reaches `tau` (the inverse of integral). */
export function unwarp(ramp: readonly Knot[] | undefined, t0: number, tau: number): number {
  if (!ramp?.length)
    return t0 + tau
  let lo = t0
  let hi = t0 + Math.max(tau, 0) * 3 + 1
  while (integral(ramp, t0, hi) < tau)
    hi = t0 + (hi - t0) * 2
  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2
    if (integral(ramp, t0, mid) < tau)
      lo = mid
    else
      hi = mid
  }
  return (lo + hi) / 2
}

/** Song times as warped times from `start`: start + ∫m. What the fit lines the clip up with. */
export function warpTimes(ramp: readonly Knot[] | undefined, start: number, times: readonly number[]): number[] {
  return times.map(t => start + integral(ramp, start, t))
}

/** The knots that matter between start and end (with the multiplier at both ends), or undefined when it stays 1. */
export function clipRamp(ramp: readonly Knot[], start: number, end: number): Knot[] | undefined {
  const inside = ramp.filter(k => k.t > start && k.t < end)
  const a = rampAt(ramp, start)
  const b = rampAt(ramp, end - 1e-6)
  if (!inside.length && Math.abs(a - 1) < 1e-9 && Math.abs(b - 1) < 1e-9)
    return undefined
  return [{ t: start, m: a }, ...inside, { t: end, m: b }]
}

/** Song times as warped times, without the ones a half-speed stretch steps over (it strokes every other beat). */
export function onBeatTargets(ramp: readonly Knot[] | undefined, start: number, times: readonly number[]): number[] {
  const w = warpTimes(ramp, start, times)
  if (!ramp?.length || w.length < 3)
    return w
  const d: number[] = []
  for (let i = 1; i < w.length; i++)
    d.push(w[i] - w[i - 1])
  const typical = [...d].sort((x, y) => x - y)[Math.floor(d.length * 0.75)]
  const out = [w[0]]
  for (let i = 1; i < w.length; i++) {
    if (w[i] - out[out.length - 1] >= 0.75 * typical)
      out.push(w[i])
  }
  return out
}

/**
 * The song's ramp: half speed over the last beat into each drop (two when
 * strong), snapping back on it. Empty when off.
 */
export function speedRamp(
  facts: { drops: readonly number[] },
  beatAt: (t: number) => number,
  mode: RampMode,
): Knot[] {
  if (mode === 'off' || !facts.drops.length)
    return []
  const knots: Knot[] = []
  let prev = 0
  for (const d of [...facts.drops].sort((x, y) => x - y)) {
    const span = (mode === 'strong' ? 2 : 1) * beatAt(d)
    const into = d - span
    if (into <= prev + 0.05)
      continue
    knots.push({ t: into, m: 1 }, { t: into + 0.002, m: 0.5 }, { t: d - 0.002, m: 0.5 }, { t: d, m: 1 })
    prev = d
  }
  return knots
}

/**
 * The build-ups: up to four bars before each drop's slow-down (within the
 * breakdown it ends, if there is one), with how far their clips' speed
 * should lean to the fast side: half the nudge, or all of it when strong.
 */
export function buildUps(
  facts: { drops: readonly number[], breakdowns: readonly { start: number, end: number }[], builds?: readonly { start: number, end: number }[] },
  beatAt: (t: number) => number,
  mode: RampMode,
  nudge: number,
): { start: number, end: number, lean: number }[] {
  if (mode === 'off')
    return []
  const out: { start: number, end: number, lean: number }[] = []
  let prev = 0
  for (const d of [...facts.drops].sort((x, y) => x - y)) {
    const p = beatAt(d)
    const end = d - (mode === 'strong' ? 2 : 1) * p
    const bd = facts.breakdowns.find(b => Math.abs(b.end - d) < 4 * p + 0.5)
    // A build playhound named, ending on this drop: all of it (up to eight bars).
    const build = facts.builds?.find(b => Math.abs(b.end - d) < p)
    const start = Math.max(prev, build ? Math.max(build.start, end - 32 * p) : bd ? Math.max(bd.start, end - 16 * p) : end - 16 * p)
    if (end - start > p)
      out.push({ start, end, lean: 1 + (mode === 'strong' ? 1 : 0.5) * nudge })
    prev = d
  }
  return out
}
