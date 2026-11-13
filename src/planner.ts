import type { Slot } from './cuts'
import type { Fit, FitOptions } from './fit'
import type { ClipProfile, Run } from './strokes'
import type { Target } from './targets'
import { estimateRun, fitHeld, fitStroke } from './fit'
import { rng } from './rng'

/**
 * Picking a clip segment for every cut.
 *
 * Cut by cut, in order: every run of every clip in the pool gets a quick
 * estimate (fit.estimateRun) plus the variety penalties and a little seeded
 * noise; the best few dozen get a close look, a handful of starting strokes
 * each (fit.fitStroke); the best of those wins. The noise is what Reshuffle
 * changes: candidates within about JITTER of each other take turns.
 *
 * Variety:
 * - never the same video twice in a row (nor next to a locked cut's video);
 * - a video used in the last few cuts costs more the more recently it was;
 * - a video used more than its share so far costs more;
 * - no piece of a video is shown twice, unless nothing else fits (a small
 *   pool), when the reuse is allowed but still costs.
 */

export interface Cut {
  /** Song seconds. */
  start: number
  end: number
  /** Library id of the clip. */
  video: string
  /** Where in the clip the cut starts, seconds. */
  from: number
  /** Playback speed of the clip. */
  rate: number
  /** Kept as is by Reshuffle. */
  locked?: boolean
  /**
   * The deck it plays on. On a planned run in flash cuts: the deck whose
   * run it is. On a cut as shown (lanes.ts): the deck that shows it.
   */
  lane?: number
  /** On a cut as shown: the index of the planned cut (or run) it shows. */
  shot?: number
  /** Its length in bars (0 for a held shot). */
  bars: number
  /** Clip strokes per beat or device stroke (0 for a held shot), the shown strokes/min, and how far off the beat they land (periods). */
  ratio: number
  spm: number
  error: number
}

export interface PlanInput {
  slots: readonly Slot[]
  targets: readonly Target[]
  clips: readonly ClipProfile[]
  seed: number
  fit: FitOptions
  /** Locked cuts to keep, matched to slots by their start, end and deck. */
  keep?: readonly Cut[]
  /**
   * A video may come back only after this many slots (1, the default:
   * never twice in a row). Flash cuts need at least decks − 1, since that
   * many runs play at once.
   */
  repeatAfter?: number
}

/** Close calls within this much cost are a coin toss, decided by the seed. */
const JITTER = 0.35
/** Runs looked at closely per cut. */
const SHORTLIST = 40
/** Starting strokes tried per run. */
const STARTS_PER_RUN = 6
/** How many recent cuts make a video "just used". */
const RECENT = 8
/** Two pieces of a video this close count as the same piece. */
const OVERLAP_MARGIN_S = 0.5
/**
 * Variety weights: a video shown in the cut before last costs W_RECENT, less
 * the longer ago; each use past its fair share costs W_OVERUSE. Kept below
 * a clear tempo misfit, so variety picks among clips that fit rather than
 * putting in one that doesn't.
 */
const W_RECENT = 0.8
const W_OVERUSE = 0.35
/** Cost of showing a piece already shown (when nothing else fits). */
const REUSE_COST = 2.5

interface Used { from: number, to: number }

interface State {
  used: Map<string, Used[]>
  lastAt: Map<string, number>
  count: Map<string, number>
}

function remember(st: State, cut: Cut, index: number) {
  const list = st.used.get(cut.video) ?? []
  list.push({ from: cut.from, to: cut.from + (cut.end - cut.start) * cut.rate })
  st.used.set(cut.video, list)
  st.lastAt.set(cut.video, Math.max(st.lastAt.get(cut.video) ?? -Infinity, index))
  st.count.set(cut.video, (st.count.get(cut.video) ?? 0) + 1)
}

function overlaps(st: State, video: string, from: number, to: number): boolean {
  const list = st.used.get(video)
  if (!list)
    return false
  return list.some(u => from < u.to + OVERLAP_MARGIN_S && to > u.from - OVERLAP_MARGIN_S)
}

/** What choosing this video for cut `index` costs in variety. */
function varietyCost(st: State, video: string, index: number, poolSize: number): number {
  let cost = 0
  const last = st.lastAt.get(video)
  const window = Math.min(RECENT, Math.max(1, poolSize - 1))
  if (last !== undefined) {
    const d = Math.abs(index - last)
    if (d <= window)
      cost += (W_RECENT * (window - d + 1)) / window
  }
  const fair = index / Math.max(1, poolSize)
  cost += W_OVERUSE * Math.max(0, (st.count.get(video) ?? 0) - fair)
  return cost
}

function cutOf(slot: Slot, clip: ClipProfile, f: Fit): Cut {
  return {
    start: slot.start,
    end: slot.end,
    video: clip.id,
    from: f.from,
    rate: f.rate,
    bars: slot.bars,
    ratio: f.ratio,
    spm: Math.round(f.spm),
    error: Math.round(f.error * 100) / 100,
    ...(slot.lane !== undefined ? { lane: slot.lane } : {}),
  }
}

interface Pick { cut: Cut, total: number }

/** The best segment for one slot, or null when no clip has anything usable. */
function pickFor(
  index: number,
  input: PlanInput,
  st: State,
  banned: ReadonlySet<string>,
  rand: () => number,
  avoid?: { video: string, from: number },
): Cut | null {
  const slot = input.slots[index]
  const target = input.targets[index]
  const clips = input.clips
  const poolSize = clips.length
  const dur = slot.end - slot.start
  const options = target?.options ?? []

  for (const strict of [true, false]) {
    // Shortlist runs by a quick estimate.
    const short: { clip: ClipProfile, run: Run, score: number, variety: number }[] = []
    for (const clip of clips) {
      if (banned.has(clip.id) && poolSize > banned.size)
        continue
      const variety = varietyCost(st, clip.id, index, poolSize)
      for (const run of clip.runs) {
        let est = Infinity
        if (options.length) {
          for (const opt of options)
            est = Math.min(est, estimateRun(clip, run, slot, opt, input.fit))
        }
        else {
          est = estimateRun(clip, run, slot, null, input.fit)
        }
        short.push({ clip, run, score: est + variety + rand() * JITTER, variety })
      }
    }
    short.sort((a, b) => a.score - b.score)
    short.length = Math.min(short.length, SHORTLIST)

    let best: Pick | null = null
    for (const { clip, run, variety } of short) {
      const len = run.to - run.from + 1
      const step = Math.max(1, Math.ceil(len / STARTS_PER_RUN))
      const offset = Math.floor(rand() * step)
      for (let j = run.from + offset; j <= run.to; j += step) {
        const fits: Fit[] = []
        if (options.length) {
          options.forEach((opt, k) => {
            const f = fitStroke(clip, j, slot, opt, k, input.fit)
            if (f)
              fits.push(f)
          })
        }
        else {
          const f = fitHeld(clip, j, slot)
          if (f)
            fits.push(f)
        }
        for (const f of fits) {
          const to = f.from + dur * f.rate
          if (avoid && avoid.video === clip.id && Math.abs(avoid.from - f.from) < dur * f.rate)
            continue
          let total = f.cost + variety + rand() * JITTER
          if (overlaps(st, clip.id, f.from, to)) {
            if (strict)
              continue
            total += REUSE_COST
          }
          if (!best || total < best.total)
            best = { cut: cutOf(slot, clip, f), total }
        }
      }
    }
    if (best)
      return best.cut
  }
  return fallback(index, input, st, banned, rand)
}

/**
 * Nothing fits by its strokes (a tiny pool, or clips with only short bursts
 * of action): any long-enough clip, somewhere random, at its own speed;
 * slowed down to cover the cut if it's too short.
 */
function fallback(index: number, input: PlanInput, st: State, banned: ReadonlySet<string>, rand: () => number): Cut | null {
  const slot = input.slots[index]
  const dur = slot.end - slot.start
  const clips = input.clips.filter(c => c.duration > 0.5 && (!banned.has(c.id) || input.clips.length <= banned.size))
  if (!clips.length)
    return null
  const scored = clips.map(c => ({ c, score: varietyCost(st, c.id, index, input.clips.length) + rand() * 0.5 }))
  scored.sort((a, b) => a.score - b.score)
  const clip = scored[0].c
  const rate = Math.max(0.5, Math.min(1, (clip.duration - 0.2) / dur))
  const room = Math.max(0, clip.duration - 0.2 - dur * rate)
  return {
    start: slot.start,
    end: slot.end,
    video: clip.id,
    from: rand() * room,
    rate,
    bars: slot.bars,
    ratio: 0,
    spm: 0,
    error: 0,
  }
}

/** The videos within `span` slots either side: not to be shown again so soon. */
function bannedAround(cuts: readonly (Cut | null | undefined)[], index: number, span = 1): Set<string> {
  const banned = new Set<string>()
  for (let d = 1; d <= span; d++) {
    const prev = cuts[index - d]
    const next = cuts[index + d]
    if (prev)
      banned.add(prev.video)
    if (next)
      banned.add(next.video)
  }
  return banned
}

/** Locked cuts by the slot they start on. */
function lockedBySlot(input: PlanInput): (Cut | null)[] {
  const out: (Cut | null)[] = input.slots.map(() => null)
  for (const k of input.keep ?? []) {
    if (!k.locked)
      continue
    // The slot starting where it did (on its deck); of several, the one ending where it did.
    const same = input.slots.map((s, i) => ({ s, i })).filter(({ s }) => Math.abs(s.start - k.start) < 0.06 && s.lane === k.lane)
    const hit = same.find(({ s }) => Math.abs(s.end - k.end) < 0.06) ?? same[0]
    if (hit && !out[hit.i]) {
      const s = hit.s
      out[hit.i] = { ...k, start: s.start, end: s.end, bars: s.bars }
    }
  }
  return out
}

/** A clip segment for every slot. Slots no clip can fill are left out (with an empty pool, all of them). */
export function plan(input: PlanInput): Cut[] {
  const rand = rng(input.seed)
  const st: State = { used: new Map(), lastAt: new Map(), count: new Map() }
  const cuts = lockedBySlot(input)
  cuts.forEach((c, i) => {
    if (c)
      remember(st, c, i)
  })
  for (let i = 0; i < input.slots.length; i++) {
    if (cuts[i])
      continue
    const c = pickFor(i, input, st, bannedAround(cuts, i, input.repeatAfter), rand)
    if (c) {
      cuts[i] = c
      remember(st, c, i)
    }
  }
  return cuts.filter((c): c is Cut => !!c)
}

/**
 * Another segment for one cut, keeping the rest: what "Another clip" does.
 * Null when there's nothing else that fits.
 */
export function repick(input: PlanInput, cuts: readonly Cut[], index: number, attempt: number): Cut | null {
  const slotOf = (c: Cut) => input.slots.findIndex(s => Math.abs(s.start - c.start) < 0.06 && Math.abs(s.end - c.end) < 0.06 && s.lane === c.lane)
  const slotIndex = slotOf(cuts[index])
  if (slotIndex < 0)
    return null
  const rand = rng((input.seed ^ Math.imul(index + 1, 0x9E3779B1) ^ Math.imul(attempt + 1, 0x85EBCA6B)) >>> 0)
  const st: State = { used: new Map(), lastAt: new Map(), count: new Map() }
  cuts.forEach((c, i) => {
    if (i !== index)
      remember(st, c, slotOf(c))
  })
  const banned = bannedAround(cuts, index, input.repeatAfter)
  const current = cuts[index]
  const c = pickFor(slotIndex, input, st, banned, rand, { video: current.video, from: current.from })
  return c ? { ...c, locked: current.locked } : null
}
