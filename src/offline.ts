import type { Cut } from './planner'
import { rampAt } from './ramps'
import { heardSpans } from './scene'
import { sourceTimeAt } from './schedule'

/**
 * The fast export's schedule, the pure part: how many frames the file has,
 * which cuts to get ready ahead of drawing them, and the clips' sound as
 * stretches to mix offline (fast.ts does the decoding and mixing).
 */

/** Frames in a file `length` seconds long: the last one shows at the song's end. */
export function frameCount(length: number, fps: number): number {
  return Math.max(1, Math.ceil(length * fps - 1e-6))
}

/** The cuts starting after t and within `ahead` seconds of it: their decoders get going now. */
export function upcoming(cuts: readonly Cut[], t: number, ahead: number): number[] {
  const out: number[] = []
  for (let i = 0; i < cuts.length; i++) {
    const s = cuts[i].start
    if (s > t + ahead)
      break
    if (s > t)
      out.push(i)
  }
  return out
}

/**
 * A stretch of the song with one group on screen, whose clips are heard:
 * for each of its cuts, where in its clip the stretch starts and ends, and
 * its speed over it as a playback rate to automate (a ramp's knots in
 * between: [song time, rate, ramp to it]).
 */
export interface SoundSpan {
  start: number
  end: number
  cuts: number[]
  from: number[]
  to: number[]
  rates: [number, number, boolean][][]
}

export function offlineSpans(cuts: readonly Cut[], length: number): SoundSpan[] {
  const out: SoundSpan[] = []
  for (const h of heardSpans(cuts)) {
    const start = Math.max(0, h.start)
    const end = Math.min(length, h.end)
    if (!(end > start))
      continue
    const idx = Array.from({ length: h.group.n }, (_, k) => h.group.first + k)
    out.push({
      start,
      end,
      cuts: idx,
      from: idx.map(i => Math.max(0, sourceTimeAt(cuts[i], start))),
      to: idx.map(i => Math.max(0, sourceTimeAt(cuts[i], end))),
      rates: idx.map((i) => {
        const c = cuts[i]
        const r: [number, number, boolean][] = [[start, c.rate * rampAt(c.ramp, start), false]]
        for (const k of c.ramp ?? []) {
          if (k.t > start && k.t < end)
            r.push([k.t, c.rate * k.m, true])
        }
        if (c.ramp?.length)
          r.push([end, c.rate * rampAt(c.ramp, end), true])
        return r
      }),
    })
  }
  return out
}

/** "3.4× real time", "real time". */
export function speedLabel(x: number): string {
  if (!(x > 0))
    return ''
  return x >= 1.15 ? `${x < 10 ? x.toFixed(1) : Math.round(x)}× real time` : x >= 0.85 ? 'about real time' : `${x.toFixed(1)}× real time`
}
