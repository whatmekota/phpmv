/**
 * Strokes in a script: where each one bottoms out, how long it takes and how
 * deep it goes, and the steady stretches (runs) a clip can be cut from.
 *
 * A stroke here is a whole cycle, bottom to the next bottom, as playhound
 * counts strokes per minute. The bottom is where the beat lands: it is where
 * a beat bar puts its marker, and what music.script puts on the beat.
 */

/** A funscript action: `at` ms, `pos` 0–100. */
export interface Action { at: number, pos: number }

/** Sorted, finite, clamped, one point per time (the later wins). */
export function cleanActions(raw: readonly { at: number, pos: number }[]): Action[] {
  const ok = raw
    .filter(a => Number.isFinite(a?.at) && Number.isFinite(a?.pos))
    .map(a => ({ at: Math.round(a.at), pos: Math.max(0, Math.min(100, a.pos)) }))
    .sort((a, b) => a.at - b.at)
  const out: Action[] = []
  for (const a of ok) {
    if (out.length && out[out.length - 1].at === a.at)
      out[out.length - 1] = a
    else
      out.push(a)
  }
  return out
}

export interface Turn {
  /** ms: where the stroke arrives at its extreme. */
  at: number
  /** ms: where it leaves again (later than `at` after a hold there). */
  leave: number
  pos: number
  kind: 'top' | 'bottom'
}

/**
 * Tops and bottoms, with hysteresis: a wiggle smaller than `minAmp` is not a
 * turn. A turn is placed where the stroke arrives at its extreme, not where a
 * flat stretch there ends, since the arrival is what the eye (and the beat)
 * catches.
 */
export function turningPoints(actions: readonly Action[], minAmp = 8): Turn[] {
  const out: Turn[] = []
  if (actions.length < 2)
    return out
  /** A candidate extreme: where it was first reached and last held. */
  interface Ext { at: number, leave: number, pos: number }
  const at = (a: Action): Ext => ({ at: a.at, leave: a.at, pos: a.pos })
  const turn = (e: Ext, kind: Turn['kind']) => out.push({ at: e.at, leave: e.leave, pos: e.pos, kind })
  let dir: 0 | 1 | -1 = 0
  let ext = at(actions[0])
  // Before the first turn: the lowest and highest so far, either may be it.
  let lo = at(actions[0])
  let hi = at(actions[0])
  for (let i = 1; i < actions.length; i++) {
    const a = actions[i]
    if (dir === 0) {
      if (a.pos - lo.pos >= minAmp) {
        turn(lo, 'bottom')
        dir = 1
        ext = at(a)
      }
      else if (hi.pos - a.pos >= minAmp) {
        turn(hi, 'top')
        dir = -1
        ext = at(a)
      }
      else {
        if (a.pos < lo.pos)
          lo = at(a)
        else if (a.pos === lo.pos)
          lo.leave = a.at
        if (a.pos > hi.pos)
          hi = at(a)
        else if (a.pos === hi.pos)
          hi.leave = a.at
      }
      continue
    }
    if (dir === 1) {
      if (a.pos > ext.pos) {
        ext = at(a)
      }
      else if (a.pos === ext.pos) {
        ext.leave = a.at
      }
      else if (ext.pos - a.pos >= minAmp) {
        turn(ext, 'top')
        dir = -1
        ext = at(a)
      }
    }
    else {
      if (a.pos < ext.pos) {
        ext = at(a)
      }
      else if (a.pos === ext.pos) {
        ext.leave = a.at
      }
      else if (a.pos - ext.pos >= minAmp) {
        turn(ext, 'bottom')
        dir = 1
        ext = at(a)
      }
    }
  }
  if (dir !== 0)
    turn(ext, dir === 1 ? 'top' : 'bottom')
  return out
}

/** A longer stay at the bottom is a hold: the next stroke starts when it leaves. */
const HOLD_MS = 400

export interface Stroke {
  /** Bottom to the next bottom, seconds. */
  start: number
  end: number
  /** How deep: the top above the two bottoms, 0–100. */
  amp: number
  /** Where its first bottom is, 0–100: a big stroke bottoms out lower than an off-beat flick between two. */
  pos: number
}

export interface StrokeOptions {
  /** A smaller move isn't a stroke. */
  minAmp?: number
  /**
   * A turn needs a move back this big first (default minAmp): raising it
   * absorbs small flicks into the stroke around them, keeping tops and
   * bottoms alternating, rather than dropping strokes afterwards.
   */
  hysteresis?: number
  /** A longer bottom-to-bottom is a pause, not a stroke (seconds). */
  maxPeriod?: number
  /** A shorter one is a buzz, not a stroke (seconds). */
  minPeriod?: number
}

/** Every stroke, bottom to bottom; pauses and buzzes are left out (so the list has holes). */
export function strokesOf(actions: readonly Action[], opts: StrokeOptions = {}): Stroke[] {
  const minAmp = opts.minAmp ?? 8
  const maxPeriod = opts.maxPeriod ?? 2.5
  const minPeriod = opts.minPeriod ?? 0.12
  const turns = turningPoints(actions, Math.max(minAmp, opts.hysteresis ?? minAmp))
  const out: Stroke[] = []
  let lastBottom: Turn | null = null
  let top = -1
  for (const t of turns) {
    if (t.kind === 'top') {
      top = Math.max(top, t.pos)
      continue
    }
    if (lastBottom && top >= 0) {
      // After a hold at the bottom the stroke starts where it leaves it.
      const held = lastBottom.leave - lastBottom.at > HOLD_MS
      const start = (held ? lastBottom.leave : lastBottom.at) / 1000
      const end = t.at / 1000
      const amp = top - (lastBottom.pos + t.pos) / 2
      const period = end - start
      if (period <= maxPeriod && period >= minPeriod && amp >= minAmp)
        out.push({ start, end, amp, pos: lastBottom.pos })
    }
    lastBottom = t
    top = -1
  }
  return out
}

export function median(values: readonly number[]): number {
  if (!values.length)
    return 0
  const s = [...values].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

/** A steady stretch: strokes back to back at about one tempo. */
export interface Run {
  /** Stroke indices, `to` inclusive. */
  from: number
  to: number
  /** Seconds. */
  start: number
  end: number
  /** Median stroke period, seconds. */
  period: number
  /** Mean depth, 0–100. */
  amp: number
  /**
   * The fastest and slowest it gets for a while: the shortest and longest
   * mean period over any 8 strokes of it (a run drifts within its
   * tolerance, so a stretch of it may suit a tempo its median doesn't).
   */
  fast: number
  slow: number
}

/** Strokes a stretch needs to count as the run's tempo there. */
const TEMPO_WINDOW = 8

export interface RunOptions {
  /** How far a stroke's period may stray from the run's before it starts a new one (0.2 = 20%). */
  tolerance?: number
  /** Shallower strokes break a run: a still part, not action. */
  minAmp?: number
  /** Shorter runs are dropped. */
  minStrokes?: number
}

/** Two strokes touch (one ends where the next starts). */
const touches = (a: Stroke, b: Stroke) => Math.abs(b.start - a.end) < 0.002

/**
 * Split the strokes into steady runs. A run breaks at a pause, a still part,
 * or a tempo change that lasts: one odd stroke (a scripter's slip) is let
 * through when the next one is back on tempo.
 */
export function runsOf(strokes: readonly Stroke[], opts: RunOptions = {}): Run[] {
  const tol = Math.log(1 + (opts.tolerance ?? 0.18))
  const minAmp = opts.minAmp ?? 15
  const minStrokes = opts.minStrokes ?? 3
  const out: Run[] = []
  let from = -1
  let periods: number[] = []
  const close = (to: number) => {
    if (from >= 0 && to - from + 1 >= minStrokes) {
      let amp = 0
      for (let k = from; k <= to; k++)
        amp += strokes[k].amp
      const w = Math.min(TEMPO_WINDOW, to - from + 1)
      let fast = Infinity
      let slow = 0
      for (let k = from; k + w - 1 <= to; k++) {
        const p = (strokes[k + w - 1].end - strokes[k].start) / w
        fast = Math.min(fast, p)
        slow = Math.max(slow, p)
      }
      out.push({ from, to, start: strokes[from].start, end: strokes[to].end, period: median(periods), amp: amp / (to - from + 1), fast, slow })
    }
    from = -1
    periods = []
  }
  for (let i = 0; i < strokes.length; i++) {
    const s = strokes[i]
    const p = s.end - s.start
    if (s.amp < minAmp) {
      close(i - 1)
      continue
    }
    if (from < 0) {
      from = i
      periods = [p]
      continue
    }
    if (!touches(strokes[i - 1], s)) {
      close(i - 1)
      from = i
      periods = [p]
      continue
    }
    const ref = median(periods.slice(-6))
    if (Math.abs(Math.log(p / ref)) > tol) {
      const next = strokes[i + 1]
      const backOnTempo = next && touches(s, next) && next.amp >= minAmp && Math.abs(Math.log((next.end - next.start) / ref)) <= tol
      if (!backOnTempo) {
        close(i - 1)
        from = i
        periods = [p]
        continue
      }
    }
    periods.push(p)
  }
  close(strokes.length - 1)
  return out
}

/** What a clip's script says about its motion: the planner's view of a clip. */
export interface ClipProfile {
  id: string
  /** Seconds; the video's length, or the script's when unknown. */
  duration: number
  strokes: Stroke[]
  runs: Run[]
  /** For each stroke, the last stroke of the unbroken chain it starts (strokes back to back). */
  chainEnd: number[]
  /** Its script, packed (ms and 0-100), for where the stroke is at any moment (match cuts). */
  at: Int32Array
  pos: Uint8Array
  /** Portrait picture, when known: for split-screen panels. */
  portrait?: boolean
  /**
   * A clips pool (clipPool.ts): the stretches of the video that may be
   * shown, seconds, sorted and apart. Only strokes inside them are kept,
   * and a piece never runs out of the one it starts in. None: all of it.
   */
  windows?: { start: number, end: number }[]
  /** With windows: which one each stroke is in. */
  winOf?: number[]
}

/**
 * Where a piece starting on stroke j may run, seconds of the clip: its
 * window in a clips pool, else the whole clip (short of its last moment).
 */
export function roomOf(clip: Pick<ClipProfile, 'duration' | 'windows' | 'winOf'>, j: number): { lo: number, hi: number } {
  const w = clip.windows?.[clip.winOf?.[j] ?? -1]
  return w ? { lo: w.start, hi: Math.min(w.end, clip.duration) } : { lo: 0, hi: clip.duration - 0.1 }
}

/** For each stroke, the last stroke of the unbroken chain it starts (strokes back to back, deep enough). */
export function chainEnds(strokes: readonly Stroke[]): number[] {
  const chainEnd = Array.from<number>({ length: strokes.length })
  for (let i = strokes.length - 1; i >= 0; i--) {
    const next = strokes[i + 1]
    chainEnd[i] = next && touches(strokes[i], next) && next.amp >= 15 && strokes[i].amp >= 15 ? chainEnd[i + 1] : i
  }
  return chainEnd
}

/** Read a clip's stroke script into what the planner needs. */
export function profileClip(id: string, actions: readonly Action[], durationS: number | null): ClipProfile {
  const clean = cleanActions(actions)
  const strokes = strokesOf(clean, { minAmp: 10 })
  const runs = runsOf(strokes)
  const chainEnd = chainEnds(strokes)
  const scriptEnd = clean.length ? clean[clean.length - 1].at / 1000 : 0
  const duration = durationS && durationS > 0 ? durationS : scriptEnd
  const at = Int32Array.from(clean, a => a.at)
  const pos = Uint8Array.from(clean, a => Math.round(a.pos))
  return { id, duration, strokes, runs, chainEnd, at, pos }
}

/** playhound's stroke profile of a video (library.strokes, API 5): times in ms. */
export interface HostStrokes {
  duration: number
  strokes: readonly { at: number, top: number, end: number, depth: number }[]
}

/**
 * The same view of a clip from playhound's stroke profile, which it keeps
 * between runs: no script to read and parse for every clip of the pool.
 *
 * It has each stroke's bottom, top and depth but not the script's points, so:
 * - a hold at the bottom (the way up much longer than the way down, by
 *   over HOLD_MS) is taken off the stroke's start, as strokesOf does with
 *   the points before it;
 * - where the stroke is at any moment (match cuts) is read off straight
 *   lines bottom to top to bottom, the bottom put low in the range.
 */
export function profileFromStrokes(id: string, host: HostStrokes, durationS: number | null): ClipProfile {
  const strokes: Stroke[] = []
  const at: number[] = []
  const pos: number[] = []
  const point = (ms: number, p: number) => {
    if (at.length && ms <= at[at.length - 1])
      return
    at.push(Math.round(ms))
    pos.push(Math.round(Math.max(0, Math.min(100, p))))
  }
  for (const s of host.strokes) {
    if (!(s.end > s.top && s.top > s.at))
      continue
    const down = s.end - s.top
    const held = s.top - s.at - down > HOLD_MS
    const startMs = held ? s.top - down : s.at
    const bottom = Math.max(0, Math.min(10, 100 - s.depth))
    point(s.at, bottom)
    if (held)
      point(startMs, bottom)
    point(s.top, bottom + s.depth)
    point(s.end, bottom)
    const period = (s.end - startMs) / 1000
    if (period <= 2.5 && period >= 0.12 && s.depth >= 10)
      strokes.push({ start: startMs / 1000, end: s.end / 1000, amp: s.depth, pos: bottom })
  }
  const runs = runsOf(strokes)
  const chainEnd = chainEnds(strokes)
  const duration = durationS && durationS > 0 ? durationS : host.duration / 1000
  return { id, duration, strokes, runs, chainEnd, at: Int32Array.from(at), pos: Uint8Array.from(pos) }
}

/**
 * Where a clip's stroke is at `t` seconds of it, 0-100, and which way it
 * moves (1 up, -1 down, 0 still): what a match cut lines up.
 */
export function phaseAt(clip: Pick<ClipProfile, 'at' | 'pos'>, t: number): { pos: number, dir: -1 | 0 | 1 } {
  const ms = t * 1000
  const n = clip.at.length
  if (!n)
    return { pos: 50, dir: 0 }
  if (ms <= clip.at[0])
    return { pos: clip.pos[0], dir: 0 }
  if (ms >= clip.at[n - 1])
    return { pos: clip.pos[n - 1], dir: 0 }
  let lo = 0
  let hi = n - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (clip.at[mid] <= ms)
      lo = mid
    else
      hi = mid
  }
  const a = clip.pos[lo]
  const b = clip.pos[hi]
  const pos = a + ((b - a) * (ms - clip.at[lo])) / (clip.at[hi] - clip.at[lo])
  return { pos, dir: b > a ? 1 : b < a ? -1 : 0 }
}

/** A stroke's speed, position units a second (a full stroke at 120/min is 400). */
export const strokeSpeed = (s: Stroke) => (2 * s.amp) / Math.max(0.05, s.end - s.start)

/** Index of the first stroke starting at or after `t` (seconds); strokes.length if none. */
export function firstStrokeFrom(strokes: readonly Stroke[], t: number): number {
  let lo = 0
  let hi = strokes.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (strokes[mid].start < t - 1e-6)
      lo = mid + 1
    else
      hi = mid
  }
  return lo
}

/** Where the script is at `t` ms, by straight lines between points. */
export function positionAt(actions: readonly Action[], t: number): number {
  if (!actions.length)
    return 50
  if (t <= actions[0].at)
    return actions[0].pos
  const last = actions[actions.length - 1]
  if (t >= last.at)
    return last.pos
  let lo = 0
  let hi = actions.length - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (actions[mid].at <= t)
      lo = mid
    else
      hi = mid
  }
  const a = actions[lo]
  const b = actions[hi]
  return a.pos + ((b.pos - a.pos) * (t - a.at)) / (b.at - a.at)
}
