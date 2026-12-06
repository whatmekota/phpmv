import type { CutWhy, Slot } from './cuts'
import type { Fit, FitOptions } from './fit'
import type { ClipProfile, Run } from './strokes'
import type { Knot } from './ramps'
import type { Target } from './targets'
import type { Prefs } from './taste'
import { bestStarts, estimateRun, fitHeld, fitStroke } from './fit'
import { integral, onBeatTargets } from './ramps'
import { rng } from './rng'
import { phaseAt } from './strokes'
import { colorCost, isBanned, matchCost, prefCost } from './taste'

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
 * - a piece of a video already shown costs (PlanInput.fresh): more the more
 *   of it was shown, the more recently and the more often. So a pool with
 *   enough pieces never repeats one, and a small pool repeats the piece
 *   shown longest ago that lands on the beat, rather than putting in a
 *   fresh one that doesn't.
 *
 * In a clips pool (clipPool.ts) each stretch a clip lends counts as one for
 * variety, as a video does otherwise: two clips of one long video are two
 * shots, not one shown twice. Pieces shown before are still told by the
 * video and its time, so a stretch saved twice isn't fresh twice.
 *
 * So a video can be left out two ways: it has no steady run at all (the
 * app keeps it out of the pool), or its best piece always costs more than
 * another video's plus the variety penalties (capped at VARIETY_MOST, below
 * a tempo misfit, on purpose). Use every video (PlanInput.useAll) fills
 * both in after the plan: see useEvery.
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
  /** A speed ramp over it: the clip is at from + rate * integral of the multiplier (ramps.ts). */
  ramp?: Knot[]
  /** Split screen: this panel of `panels`. */
  panel?: number
  panels?: number
  /** How hard its clip goes, 0-1 against the pool. */
  intensity?: number
  /** Its length in bars (0 for a held shot). */
  bars: number
  /** Why it is where it is, and whether it starts on a device stroke bottom (cuts.refineCuts). */
  why?: CutWhy
  onStroke?: boolean
  /** Its piece of the clip was shown before in this PMV (a small pool). */
  again?: boolean
  /** Clip strokes per beat or device stroke (0 for a held shot), the shown strokes/min, and how far off the beat they land (periods). */
  ratio: number
  spm: number
  error: number
}

export interface PlanInput {
  /** The clips a split screen's panels want: portrait (side by side, the default) or landscape (stacked, in a portrait frame). */
  panelShape?: 'portrait' | 'landscape'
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
  /** Match cuts, 0-1: how much a cut should join the one before (stroke phase, colour). */
  match?: number
  /**
   * Taste (intensity, match cuts, likes) chooses only among pieces whose
   * beat fit is within this much cost of the best one (taste.tasteSlack):
   * small, so the strokes land on the beat as well as without it.
   */
  tasteSlack?: number
  /** A video's average colour [r, g, b], when known, for match cuts. */
  colorOf?: (video: string) => readonly number[] | null | undefined
  /**
   * How much a piece not shown yet is worth against one already shown that
   * fits better, 0-1 (0.5 by default; rules.fresh).
   */
  fresh?: number
  /** Likes and bans, and the key they use for a video (its fingerprint, or its id). */
  prefs?: Prefs
  keyOf?: (video: string) => string
  /**
   * A pool of its own for some slots, by slot index: the clips a section's
   * or a painted stretch's rule lets in, or the one piece pinned there.
   * When nothing in it fits at all, the whole pool is tried.
   */
  slotPools?: readonly (readonly ClipProfile[] | null | undefined)[]
  /**
   * Use every video (a clips pool: every clip's stretch) at least once, as
   * far as the cuts go (pool.useAll). Clips in `clips` with no steady run
   * come in only then, once each, for their liveliest stretch; the plan
   * itself is made without them. Off (the default): the plan is as ever.
   */
  useAll?: boolean
}

/** A video (in a clips pool, a clip's stretch) Use every video couldn't give a cut. */
export interface LeftOut {
  video: string
  /** In a clips pool: its stretch, seconds of the video. */
  stretch?: { start: number, end: number }
  /** room: more of them than the song has cuts; still: nothing in its script moves; place: no cut could take it. */
  why: 'room' | 'still' | 'place'
}

export interface Planned {
  cuts: Cut[]
  /** Use every video: the ones left out anyway, in the pool's order. */
  left: LeftOut[]
  /** How many cuts (clips at once in a split screen, deck runs in flash cuts) the song has. */
  room: number
}

/** Up to this much cost for a cut joining the one before badly (at full weight). */
const W_MATCH = 0.6
const W_COLOR = 0.4

/** Clips by id, made once per pool. */
const byIdCache = new WeakMap<readonly ClipProfile[], Map<string, ClipProfile>>()
function clipById(clips: readonly ClipProfile[], id: string): ClipProfile | undefined {
  let m = byIdCache.get(clips)
  if (!m) {
    m = new Map(clips.map(c => [c.id, c]))
    byIdCache.set(clips, m)
  }
  return m.get(id)
}

/** How much of its clip a cut shows, seconds of the clip (its ramp included). */
export function sourceSpan(c: { start: number, end: number, rate: number, ramp?: Knot[] }): number {
  return c.rate * integral(c.ramp, c.start, c.end)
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
/**
 * Showing a piece already shown: from REUSE_LEAST (fresh 0) to REUSE_MOST
 * (fresh 1) for all of it, half that for a sliver of it; half more when it
 * was only just shown, fading over REUSE_MEMORY cuts; and a little more for
 * each further time (up to two). At the default (1.8) a fresh piece wins
 * unless it is plainly off the beat (fit.offCost: 3.5 or more with a tempo
 * out of the nudge's reach); at the most, a fresh piece off the beat is as
 * good as a repeat on it.
 */
const REUSE_LEAST = 0.2
const REUSE_MOST = 3.4
const REUSE_MEMORY = 16
/**
 * The most variety may cost: below a clear tempo misfit, so a small pool's
 * few clips that fit keep taking turns rather than one that doesn't coming in.
 */
const VARIETY_MOST = 1

const reuseBase = (fresh: number | undefined) => REUSE_LEAST + (REUSE_MOST - REUSE_LEAST) * Math.max(0, Math.min(1, fresh ?? 0.5))

interface Used { from: number, to: number, index: number }

interface State {
  /** Pieces shown, by video. */
  used: Map<string, Used[]>
  /** When each unit of variety (a video, or a clip's stretch) was last shown, and how often. */
  lastAt: Map<string, number>
  count: Map<string, number>
  /** A cut's unit of variety. */
  unit: (c: { video: string, from: number }) => string
}

/** A clip's stretch as a unit of variety. */
const stretchUnit = (video: string, w: { start: number }) => `${video}@${w.start.toFixed(2)}`

/** The unit of variety a run belongs to: its video, or the stretch it is in. */
function runUnit(clip: ClipProfile, run: Run): string {
  const w = clip.windows?.[clip.winOf?.[run.from] ?? -1]
  return w ? stretchUnit(clip.id, w) : clip.id
}

/** How many units of variety a pool has: its videos, a clips pool's stretches with action in them. */
const unitCache = new WeakMap<readonly ClipProfile[], number>()
function unitCount(clips: readonly ClipProfile[]): number {
  let n = unitCache.get(clips)
  if (n === undefined) {
    const set = new Set<string>()
    for (const c of clips) {
      if (!c.windows)
        set.add(c.id)
      for (const r of c.windows ? c.runs : [])
        set.add(runUnit(c, r))
    }
    n = set.size
    unitCache.set(clips, n)
  }
  return n
}

function newState(clips: readonly ClipProfile[]): State {
  return {
    used: new Map(),
    lastAt: new Map(),
    count: new Map(),
    unit(c) {
      const p = clipById(clips, c.video)
      const w = p?.windows?.find(x => c.from >= x.start - 0.05 && c.from < x.end)
      return w ? stretchUnit(c.video, w) : c.video
    },
  }
}

function remember(st: State, cut: Cut, index: number) {
  const list = st.used.get(cut.video) ?? []
  list.push({ from: cut.from, to: cut.from + sourceSpan(cut), index })
  st.used.set(cut.video, list)
  const u = st.unit(cut)
  st.lastAt.set(u, Math.max(st.lastAt.get(u) ?? -Infinity, index))
  st.count.set(u, (st.count.get(u) ?? 0) + 1)
}

/** Take a cut back out of what was shown (a panel dropped again). */
function forget(st: State, cut: Cut, index: number) {
  const list = st.used.get(cut.video)
  const at = list?.findIndex(u => u.index === index && u.from === cut.from) ?? -1
  if (list && at >= 0)
    list.splice(at, 1)
  const u = st.unit(cut)
  st.count.set(u, Math.max(0, (st.count.get(u) ?? 1) - 1))
}

function overlaps(st: State, video: string, from: number, to: number): boolean {
  const list = st.used.get(video)
  if (!list)
    return false
  return list.some(u => from < u.to + OVERLAP_MARGIN_S && to > u.from - OVERLAP_MARGIN_S)
}

/** What showing [from, to) of a video at cut `index` costs for having shown it before; 0 when it's fresh. */
function reuseCost(st: State, video: string, from: number, to: number, index: number, base: number): number {
  const list = st.used.get(video)
  if (!list)
    return 0
  let worst = 0
  let times = 0
  for (const u of list) {
    if (!(from < u.to + OVERLAP_MARGIN_S && to > u.from - OVERLAP_MARGIN_S))
      continue
    const share = Math.max(0, Math.min(1, (Math.min(to, u.to) - Math.max(from, u.from)) / Math.max(0.1, to - from)))
    const recent = Math.max(0, 1 - Math.abs(index - u.index) / REUSE_MEMORY)
    worst = Math.max(worst, base * (0.5 + 0.5 * share) * (1 + 0.5 * recent))
    times++
  }
  return times ? worst + 0.15 * base * Math.min(2, times - 1) : 0
}

/** How much of [from, to) of a video was shown already, 0-1 (pieces shown twice count twice, up to 1). */
function usedShare(st: State, video: string, from: number, to: number): number {
  const list = st.used.get(video)
  if (!list)
    return 0
  let sum = 0
  for (const u of list)
    sum += Math.max(0, Math.min(to, u.to) - Math.max(from, u.from))
  return Math.min(1, sum / Math.max(0.1, to - from))
}

/** What choosing this unit (a video, or a clip's stretch) for cut `index` costs in variety. */
function varietyCost(st: State, unit: string, index: number, poolSize: number): number {
  let cost = 0
  const last = st.lastAt.get(unit)
  const window = Math.min(RECENT, Math.max(1, poolSize - 1))
  if (last !== undefined) {
    const d = Math.abs(index - last)
    if (d <= window)
      cost += (W_RECENT * (window - d + 1)) / window
  }
  const fair = index / Math.max(1, poolSize)
  cost += W_OVERUSE * Math.max(0, (st.count.get(unit) ?? 0) - fair)
  return Math.min(VARIETY_MOST, cost)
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
    ...(slot.why ? { why: slot.why } : {}),
    ...(slot.onStroke ? { onStroke: true } : {}),
    ...(slot.lane !== undefined ? { lane: slot.lane } : {}),
    ...(slot.ramp ? { ramp: slot.ramp } : {}),
    ...(slot.panels ? { panel: slot.panel, panels: slot.panels } : {}),
    ...(f.intensity >= 0 ? { intensity: Math.round(f.intensity * 100) / 100 } : {}),
  }
}

interface Pick { cut: Cut, total: number }

/** Taste's room by default: see PlanInput.tasteSlack. */
const TASTE_SLACK = 0.05

/** The best segment for one slot, or null when no clip has anything usable. */
function pickFor(
  index: number,
  input: PlanInput,
  st: State,
  banned: ReadonlySet<string>,
  rand: () => number,
  avoid?: { video: string, from: number },
  prev?: Cut | null,
  whole = false,
): Cut | null {
  // This slot's own pool (a section's rule, a pin), when it has one.
  const own = whole ? null : input.slotPools?.[index]
  const best = bestFor(index, input, st, banned, rand, avoid, prev, own?.length ? own : input.clips)
  if (best)
    return best.cut
  // Nothing in the slot's own pool fits: the whole pool.
  if (own?.length)
    return pickFor(index, input, st, banned, rand, avoid, prev, true)
  return fallback(index, input, st, banned, rand)
}

/**
 * The best segment for one slot from `base`, with what it costs (beat fit,
 * variety, repeats, taste), or null when nothing in it fits by its strokes.
 * `win` keeps to one stretch of a clips pool's clip (Use every video).
 */
function bestFor(
  index: number,
  input: PlanInput,
  st: State,
  banned: ReadonlySet<string>,
  rand: () => number,
  avoid: { video: string, from: number } | undefined,
  prev: Cut | null | undefined,
  base: readonly ClipProfile[],
  win = -1,
  shortlist = SHORTLIST,
): Pick | null {
  const slot = input.slots[index]
  const target = input.targets[index]
  // A split-screen panel wants a portrait clip (a landscape one, stacked in a portrait frame), when there are any.
  const portrait = slot.panels ? base.filter(c => (input.panelShape === 'landscape' ? !c.portrait : c.portrait)) : []
  const clips = portrait.length ? portrait : base
  const poolSize = unitCount(clips)
  // Under a speed ramp the fit works in warped time: the targets and the
  // slot's end as the clip's clock sees them, so its strokes still land on the beat.
  const ramp = slot.ramp
  const warped: Slot = ramp ? { ...slot, end: slot.start + integral(ramp, slot.start, slot.end) } : slot
  const stretch = (warped.end - warped.start) / Math.max(1e-6, slot.end - slot.start)
  const options = (target?.options ?? []).map(o => (ramp ? { ...o, times: onBeatTargets(ramp, slot.start, o.times), period: o.period * stretch } : o))
  const dur = warped.end - warped.start
  const prefs = input.prefs
  const keyOf = (id: string) => input.keyOf?.(id) ?? id
  // Match cuts: where the cut before leaves its stroke (and its colour).
  const match = input.match ?? 0
  let leaving: { pos: number, dir: number } | null = null
  if (match > 0 && prev && slot.lane === undefined && prev.lane === undefined && !slot.panels && !prev.panels && Math.abs(prev.end - slot.start) < 0.02) {
    const pc = clipById(input.clips, prev.video)
    if (pc)
      leaving = phaseAt(pc, prev.from + sourceSpan(prev))
  }
  const prevColor = leaving && prev ? input.colorOf?.(prev.video) : null

  const reuse = reuseBase(input.fresh)

  // Shortlist runs by a quick estimate; a run mostly shown already is dearer.
  const short: { clip: ClipProfile, run: Run, score: number, variety: number }[] = []
  for (const clip of clips) {
    const isWhole = !clip.windows
    if (isWhole && banned.has(clip.id) && poolSize > banned.size)
      continue
    let variety = isWhole ? varietyCost(st, clip.id, index, poolSize) : 0
    const seen = st.used.has(clip.id)
    for (const run of clip.runs) {
      if (win >= 0 && clip.winOf?.[run.from] !== win)
        continue
      // A clips pool: each stretch is a unit of its own.
      if (!isWhole) {
        const unit = runUnit(clip, run)
        if (banned.has(unit) && poolSize > banned.size)
          continue
        variety = varietyCost(st, unit, index, poolSize)
      }
      let est = Infinity
      if (options.length) {
        for (const opt of options)
          est = Math.min(est, estimateRun(clip, run, warped, opt, input.fit))
      }
      else {
        est = estimateRun(clip, run, warped, null, input.fit)
      }
      if (seen)
        est += reuse * usedShare(st, clip.id, run.start, run.end)
      short.push({ clip, run, score: est + variety + rand() * JITTER, variety })
    }
  }
  short.sort((a, b) => a.score - b.score)
  short.length = Math.min(short.length, shortlist)

  const cands: { cut: Cut, total: number, taste: number }[] = []
  for (const { clip, run, variety } of short) {
    const taken = (from: number, to: number) => overlaps(st, clip.id, from, to)
    const fits: Fit[] = []
    if (options.length) {
      // For each tempo a clip may take: the stretches of the run nearest it.
      options.forEach((opt, k) => {
        for (const j of bestStarts(clip, run, opt, STARTS_PER_RUN, rand, slot.lean, taken)) {
          const f = fitStroke(clip, j, warped, opt, k, input.fit)
          if (f)
            fits.push(f)
        }
      })
    }
    else {
      const len = run.to - run.from + 1
      const step = Math.max(1, Math.ceil(len / STARTS_PER_RUN))
      for (let j = run.from + Math.floor(rand() * step); j <= run.to; j += step) {
        const f = fitHeld(clip, j, warped, input.fit)
        if (f)
          fits.push(f)
      }
    }
    for (const f of fits) {
      const to = f.from + dur * f.rate
      if (avoid && avoid.video === clip.id && Math.abs(avoid.from - f.from) < dur * f.rate)
        continue
      if (prefs && isBanned(prefs, keyOf(clip.id), f.from, to))
        continue
      const again = reuseCost(st, clip.id, f.from, to, index, reuse)
      const total = f.cost + variety + again + rand() * JITTER
      let taste = f.taste
      if (prefs)
        taste += prefCost(prefs, keyOf(clip.id), f.from, to)
      if (leaving)
        taste += match * (W_MATCH * matchCost(leaving, phaseAt(clip, f.from)) + (prevColor ? W_COLOR * colorCost(prevColor, input.colorOf?.(clip.id)) : 0))
      cands.push({ cut: again > 0 ? { ...cutOf(slot, clip, f), again: true } : cutOf(slot, clip, f), total, taste })
    }
  }
  if (cands.length) {
    // The best beat fit, then taste among those about as good.
    const floor = Math.min(...cands.map(c => c.total))
    let best: Pick | null = null
    for (const c of cands) {
      if (c.total > floor + (input.tasteSlack ?? TASTE_SLACK))
        continue
      if (!best || c.total + c.taste < best.total)
        best = { cut: c.cut, total: c.total + c.taste }
    }
    return best
  }
  return null
}

/**
 * Nothing fits by its strokes (a tiny pool, or clips with only short bursts
 * of action): any long-enough clip, somewhere random, at its own speed;
 * slowed down to cover the cut if it's too short.
 */
function fallback(index: number, input: PlanInput, st: State, banned: ReadonlySet<string>, rand: () => number): Cut | null {
  const slot = input.slots[index]
  const dur = slot.end - slot.start
  // Each clip as a whole, or each of its stretches in a clips pool.
  const spans = input.clips
    .flatMap(c => (c.windows ?? [{ start: 0, end: c.duration - 0.1 }]).map(w => ({ c, w, unit: c.windows ? stretchUnit(c.id, w) : c.id })))
    .filter(x => x.w.end - x.w.start > 0.4)
  const units = new Set(spans.map(x => x.unit)).size
  const open = spans.filter(x => !banned.has(x.unit) || units <= banned.size)
  if (!open.length)
    return null
  // The least shown first, and one long enough for the cut before one that isn't.
  const scored = open.map(x => ({ ...x, score: varietyCost(st, x.unit, index, units) + (x.w.end - x.w.start < dur * 0.5 ? 2 : 0) + rand() * 0.5 }))
  scored.sort((a, b) => a.score - b.score)
  const { c: clip, w } = scored[0]
  const len = w.end - w.start - 0.1
  const rate = Math.max(0.5, Math.min(1, len / dur))
  const room = Math.max(0, len - dur * rate)
  return {
    start: slot.start,
    end: slot.end,
    video: clip.id,
    from: w.start + rand() * room,
    rate,
    bars: slot.bars,
    ratio: 0,
    spm: 0,
    error: 0,
    ...(slot.lane !== undefined ? { lane: slot.lane } : {}),
    ...(slot.panels ? { panel: slot.panel, panels: slot.panels } : {}),
  }
}

/** The videos (a clips pool's stretches) within `span` slots either side: not to be shown again so soon. */
function bannedAround(st: State, cuts: readonly (Cut | null | undefined)[], index: number, span = 1): Set<string> {
  const banned = new Set<string>()
  for (let d = 1; d <= span; d++) {
    const prev = cuts[index - d]
    const next = cuts[index + d]
    if (prev)
      banned.add(st.unit(prev))
    if (next)
      banned.add(st.unit(next))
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
    const same = input.slots.map((s, i) => ({ s, i })).filter(({ s }) => Math.abs(s.start - k.start) < 0.06 && s.lane === k.lane && s.panel === k.panel)
    const hit = same.find(({ s }) => Math.abs(s.end - k.end) < 0.06) ?? same[0]
    if (hit && !out[hit.i]) {
      const s = hit.s
      // Its clip piece stays; a ramp there now is left off (it would move its strokes off the beat).
      const { ramp: _r, ...rest } = k
      out[hit.i] = { ...rest, start: s.start, end: s.end, bars: s.bars }
    }
  }
  return out
}

/** Strokes this far off the targets on average (periods) show as out of sync beside a panel that is on them. */
const PANEL_OFF = 0.12

/**
 * A split-screen panel whose clip isn't with the rhythm its slot has: its
 * strokes land off the targets, or nothing could be fitted at all (a clip
 * at its own pace). Side by side with panels that are on the beat it is the
 * one that looks wrong.
 */
function offBeat(input: PlanInput, i: number, c: Cut): boolean {
  if (!input.targets[i]?.options.length)
    return false
  return c.ratio === 0 || c.error >= PANEL_OFF
}

/** A clip segment for every slot. Slots no clip can fill are left out (with an empty pool, all of them). */
export function plan(input: PlanInput): Cut[] {
  return planFull(input).cuts
}

/**
 * The input without the clips that have no steady run (only Use every
 * video passes those in): the plan is made as if they weren't there. The
 * same input when every clip has one.
 */
function withRuns(input: PlanInput): PlanInput {
  const ok = (c: ClipProfile) => c.runs.length > 0
  if (input.clips.every(ok))
    return input
  const done = new Map<readonly ClipProfile[], ClipProfile[]>()
  const slotPools = input.slotPools?.map((p) => {
    if (!p)
      return p
    let q = done.get(p)
    if (!q) {
      q = p.filter(ok)
      done.set(p, q)
    }
    return q
  })
  return { ...input, clips: input.clips.filter(ok), ...(slotPools ? { slotPools } : {}) }
}

/** plan(), with what Use every video couldn't fit in. */
export function planFull(input: PlanInput): Planned {
  const rand = rng(input.seed)
  const st = newState(input.clips)
  const all = input
  input = withRuns(input)
  const cuts = lockedBySlot(input)
  cuts.forEach((c, i) => {
    if (c)
      remember(st, c, i)
  })
  const slots = input.slots
  for (let i = 0; i < slots.length; i++) {
    if (!cuts[i]) {
      let c = pickFor(i, input, st, bannedAround(st, cuts, i, input.repeatAfter), rand, undefined, cuts[i - 1])
      // A panel that came out off the beat (a small pool, most of it kept
      // for the panels around): any video but the ones beside it, the cut
      // before's included. On the beat matters more than a new face.
      if (c && slots[i].panels && offBeat(input, i, c)) {
        const beside = new Set<string>()
        for (let j = i - 1; j >= 0 && slots[j].start === slots[i].start; j--) {
          if (cuts[j])
            beside.add(st.unit(cuts[j]!))
        }
        const again = pickFor(i, input, st, beside, rand, undefined, cuts[i - 1])
        if (again && !offBeat(input, i, again))
          c = again
      }
      if (c) {
        cuts[i] = c
        remember(st, c, i)
      }
    }
    // The last panel of a split screen: panels still off the beat go, and
    // the rest share the frame (lanes.ts).
    if (slots[i].panels && (i + 1 >= slots.length || slots[i + 1].start !== slots[i].start)) {
      const group: number[] = []
      for (let j = i; j >= 0 && slots[j].start === slots[i].start; j--)
        group.push(j)
      const filled = group.filter(j => cuts[j])
      let off = filled.filter(j => !cuts[j]!.locked && offBeat(input, j, cuts[j]!))
      // None of them on it: the nearest stays, alone.
      if (off.length && off.length === filled.length) {
        const score = (j: number) => (cuts[j]!.ratio === 0 ? 1 : cuts[j]!.error)
        const best = off.reduce((x, y) => (score(y) < score(x) ? y : x))
        off = off.filter(j => j !== best)
      }
      for (const j of off) {
        forget(st, cuts[j]!, j)
        cuts[j] = null
      }
    }
  }
  const left = all.useAll ? useEvery(all, input, cuts, st) : []
  return { cuts: cuts.filter((c): c is Cut => !!c), left, room: slots.length }
}

// ─── Use every video ─────────────────────────────────────────────────────────

/** What Use every video gives a cut: a clip, and one of its stretches in a clips pool (-1: all of it). */
interface Unit { clip: ClipProfile, win: number, key: string }

/** The pool's units, in its order: its videos, or a clips pool's stretches. */
function unitsOf(clips: readonly ClipProfile[]): Unit[] {
  const out: Unit[] = []
  const seen = new Set<string>()
  for (const clip of clips) {
    const list = clip.windows ? clip.windows.map((w, win) => ({ clip, win, key: stretchUnit(clip.id, w) })) : [{ clip, win: -1, key: clip.id }]
    for (const u of list) {
      if (!seen.has(u.key)) {
        seen.add(u.key)
        out.push(u)
      }
    }
  }
  return out
}

/** Where a unit's pieces may come from, seconds of its video. */
function rangeOf(u: Unit): { lo: number, hi: number } {
  const w = u.win >= 0 ? u.clip.windows?.[u.win] : undefined
  return w ? { lo: w.start, hi: Math.min(w.end, u.clip.duration) } : { lo: 0, hi: u.clip.duration - 0.1 }
}

/** Placing a left-out unit: the cuts it gets a close look at (the best by a quick guess), and its runs looked at closely in each. */
const EVERY_LOOK = 24
const EVERY_SHORTLIST = 8
/** Taking a cut from a unit costs this much less for each time it shows besides (up to 3), and W_SPARE_AGAIN less when the cut repeats a piece. */
const W_SPARE = 0.1
const W_SPARE_AGAIN = 0.2
/** A liveliest stretch, off the beat, behind any piece that fits it; better in a held shot and a short cut. */
const LIVELY = 3
/** Less travel than this (position units, 0-100 a move) in all of a unit: nothing in it moves. */
const STILL_TRAVEL = 30

/** Index of the first point at or after `ms`. */
function pointFrom(at: Int32Array, ms: number): number {
  let lo = 0
  let hi = at.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (at[mid] < ms)
      lo = mid + 1
    else
      hi = mid
  }
  return lo
}

/** How far a unit's script moves in all of its range (position units). */
function travelOf(u: Unit): number {
  const { lo, hi } = rangeOf(u)
  const { at, pos } = u.clip
  let sum = 0
  for (let k = Math.max(1, pointFrom(at, lo * 1000)); k < at.length && at[k] <= hi * 1000; k++)
    sum += Math.abs(pos[k] - pos[k - 1])
  return sum
}

/**
 * A unit's liveliest stretch for a cut `dur` long: where its script moves
 * most over the cut, starting on a bottom (so the cut, on the beat, opens on
 * one), at its own speed, slowed down (to half) to cover the cut when the
 * unit is short. For a unit no steady run of which fits anywhere. Null when
 * it's too short for the cut even at half speed, or all of it is banned.
 */
function liveliest(u: Unit, dur: number, input: PlanInput): { from: number, rate: number } | null {
  const { lo, hi } = rangeOf(u)
  const len = hi - lo
  const rate = Math.min(1, (len - 0.05) / dur)
  if (len < 0.4 || rate < 0.5)
    return null
  const span = dur * rate
  const { at, pos } = u.clip
  const prefs = input.prefs
  const key = input.keyOf?.(u.clip.id) ?? u.clip.id
  const banned = (from: number) => !!prefs && isBanned(prefs, key, from, from + span)
  const a = pointFrom(at, lo * 1000)
  const b = pointFrom(at, (hi + 1e-3) * 1000)
  let best = -1
  let bestFrom = lo
  // Travel up to each point from the first in range.
  const upTo = new Float64Array(Math.max(0, b - a))
  for (let k = a + 1; k < b; k++)
    upTo[k - a] = upTo[k - a - 1] + Math.abs(pos[k] - pos[k - 1])
  let e = a
  for (let s = a; s < b; s++) {
    const t0 = at[s] / 1000
    if (t0 > hi - span + 1e-6)
      break
    const bottom = (s === a || pos[s] <= pos[s - 1]) && (s + 1 >= b || pos[s] <= pos[s + 1])
    if (!bottom)
      continue
    while (e + 1 < b && at[e + 1] / 1000 <= t0 + span)
      e++
    const travel = upTo[e - a] - upTo[s - a]
    if (travel > best && !banned(t0)) {
      best = travel
      bestFrom = t0
    }
  }
  if (best < 0 && banned(lo))
    return null
  return { from: best < 0 ? lo : bestFrom, rate }
}

/**
 * Use every video: after the plan, each unit (video, or clips-pool stretch)
 * that got no cut takes one, from a unit shown more than once or a cut
 * nothing could fill. Each goes where its best piece fits best (on the beat
 * as the plan's own are, variety and taste as ever, a little cheaper where
 * it replaces a unit shown often or a repeat); a unit with only a few cuts
 * it could go in goes first, before the others take them. A unit no steady
 * run of which fits anywhere (one the plan never saw: it has no run) gets
 * its liveliest stretch, in a held shot or a short cut where it can. Locked
 * cuts, pinned ones and a part's own clips stay; a split-screen panel takes
 * only a clip of its shape that lands on the beat there. Seeded, like the
 * plan. Returns the units it couldn't fit, in the pool's order.
 */
function useEvery(all: PlanInput, input: PlanInput, cuts: (Cut | null)[], st: State): LeftOut[] {
  const slots = input.slots
  const units = unitsOf(all.clips)
  const count = new Map<string, number>()
  for (const c of cuts) {
    if (c)
      count.set(st.unit(c), (count.get(st.unit(c)) ?? 0) + 1)
  }
  const missing = units.filter(u => !count.get(u.key))
  if (!missing.length)
    return []
  const rand = rng((all.seed ^ 0x6A09E667) >>> 0)
  // A cut may go to a left-out unit: not locked; one nothing could fill (not a panel), or one whose unit shows elsewhere too.
  const free = (i: number) => {
    const c = cuts[i]
    return c ? !c.locked && (count.get(st.unit(c)) ?? 0) >= 2 : !slots[i].panels
  }
  const open: number[] = []
  for (let i = 0; i < slots.length; i++) {
    if (free(i))
      open.push(i)
  }
  const shaped = (c: ClipProfile) => (all.panelShape === 'landscape' ? !c.portrait : c.portrait)
  const anyShaped = all.clips.some(shaped)
  // Whether the slot's rules let this clip in: its own pool (a part's tags; a pin keeps its piece), a panel's shape.
  const allowed = (u: Unit, i: number) => {
    const own = all.slotPools?.[i]
    if (own?.length && !own.includes(u.clip))
      return false
    return !slots[i].panels || !anyShaped || !!shaped(u.clip)
  }
  const spare = (i: number) => {
    const c = cuts[i]
    if (!c)
      return 1
    return W_SPARE * Math.min(3, (count.get(st.unit(c)) ?? 1) - 1) + (c.again ? W_SPARE_AGAIN : 0)
  }

  interface Option { i: number, cut: Cut, score: number }
  /** A quick guess at how well a unit fits a slot (fit.estimateRun, its best run): which slots get a close look. Infinity without a run. */
  const quick = (u: Unit, i: number) => {
    const opts = input.targets[i]?.options ?? []
    let best = Infinity
    for (const run of u.clip.runs) {
      if (u.win >= 0 && u.clip.winOf?.[run.from] !== u.win)
        continue
      if (!opts.length)
        best = Math.min(best, estimateRun(u.clip, run, slots[i], null, input.fit))
      for (const o of opts)
        best = Math.min(best, estimateRun(u.clip, run, slots[i], o, input.fit))
    }
    return best
  }
  /**
   * Where a unit could go among cuts `at`: its best piece for each of the
   * `limit` that look best for it; failing those, its liveliest stretch.
   */
  const optionsFor = (u: Unit, at: readonly number[], limit: number): Option[] => {
    const list: Option[] = []
    const ok = at.filter(i => allowed(u, i))
    const look = ok.map(i => ({ i, e: quick(u, i) + rand() * JITTER })).filter(x => x.e < Infinity)
    if (look.length > limit) {
      look.sort((a, b) => a.e - b.e)
      look.length = limit
      look.sort((a, b) => a.i - b.i)
    }
    for (const { i } of look) {
      const p = bestFor(i, input, st, new Set(), rand, undefined, cuts[i - 1], [u.clip], u.win, EVERY_SHORTLIST)
      if (p && !(slots[i].panels && offBeat(input, i, p.cut)))
        list.push({ i, cut: p.cut, score: p.total })
    }
    if (list.length)
      return list
    // No steady run of it fits anywhere: its liveliest stretch, not in a panel (it would be off the beat beside the others).
    const known = new Map<string, { from: number, rate: number } | null>()
    for (const i of ok) {
      const slot = slots[i]
      if (slot.panels)
        continue
      const dur = slot.end - slot.start
      const k = dur.toFixed(2)
      if (!known.has(k))
        known.set(k, liveliest(u, dur, input))
      const piece = known.get(k)
      if (!piece)
        continue
      const cut: Cut = {
        start: slot.start,
        end: slot.end,
        video: u.clip.id,
        from: piece.from,
        rate: piece.rate,
        bars: slot.bars,
        ratio: 0,
        spm: 0,
        error: 0,
        ...(slot.why ? { why: slot.why } : {}),
        ...(slot.onStroke ? { onStroke: true } : {}),
        ...(slot.lane !== undefined ? { lane: slot.lane } : {}),
      }
      list.push({ i, cut, score: LIVELY + (input.targets[i]?.options.length ? 1 : 0) + Math.min(1, dur / 8) + rand() * JITTER })
    }
    return list
  }

  const placed = new Set<string>()
  /** Give each unit a cut, the most hemmed in first, then the best fit. */
  const assign = (todo: { u: Unit, list: Option[] }[]) => {
    while (todo.length) {
      let pick: { k: number, x: Option, score: number, room: number } | null = null
      for (let k = 0; k < todo.length; k++) {
        let x: Option | null = null
        let score = Infinity
        let room = 0
        for (const o of todo[k].list) {
          if (!free(o.i))
            continue
          room++
          const s = o.score - spare(o.i)
          if (s < score) {
            score = s
            x = o
          }
        }
        if (!x)
          continue
        // Few cuts left that it could go in: before the others take them.
        const tight = room <= todo.length ? room : Infinity
        const pickTight = pick ? (pick.room <= todo.length ? pick.room : Infinity) : Infinity
        if (!pick || tight < pickTight || (tight === pickTight && score < pick.score))
          pick = { k, x, score, room }
      }
      if (!pick)
        return
      const { i, cut } = pick.x
      const old = cuts[i]
      if (old) {
        const k = st.unit(old)
        count.set(k, (count.get(k) ?? 1) - 1)
        forget(st, old, i)
      }
      cuts[i] = cut
      remember(st, cut, i)
      const u = todo[pick.k].u
      count.set(u.key, 1)
      placed.add(u.key)
      todo.splice(pick.k, 1)
    }
  }

  const plans = missing.map(u => ({ u, still: travelOf(u) < STILL_TRAVEL, list: [] as Option[] }))
  for (const p of plans) {
    if (!p.still)
      p.list = optionsFor(p.u, open, EVERY_LOOK)
  }
  assign(plans.filter(p => p.list.length))
  // Any still without a cut while some are free: a close look at every one of those.
  const rest = plans.filter(p => !p.still && !placed.has(p.u.key))
  const freeNow = open.filter(free)
  if (rest.length && freeNow.length) {
    for (const p of rest)
      p.list = optionsFor(p.u, freeNow, Infinity)
    assign(rest.filter(p => p.list.length))
  }

  const crowded = units.length > slots.length
  return plans.filter(p => !placed.has(p.u.key)).map(({ u, still }) => {
    const w = u.win >= 0 ? u.clip.windows?.[u.win] : undefined
    return {
      video: u.clip.id,
      ...(w ? { stretch: { start: w.start, end: w.end } } : {}),
      why: still ? 'still' as const : crowded ? 'room' as const : 'place' as const,
    }
  })
}

/**
 * Another segment for one cut, keeping the rest: what "Another clip" does.
 * Null when there's nothing else that fits.
 */
export function repick(input: PlanInput, cuts: readonly Cut[], index: number, attempt: number): Cut | null {
  const slotOf = (c: Cut) => input.slots.findIndex(s => Math.abs(s.start - c.start) < 0.06 && Math.abs(s.end - c.end) < 0.06 && s.lane === c.lane && s.panel === c.panel)
  const slotIndex = slotOf(cuts[index])
  if (slotIndex < 0)
    return null
  const rand = rng((input.seed ^ Math.imul(index + 1, 0x9E3779B1) ^ Math.imul(attempt + 1, 0x85EBCA6B)) >>> 0)
  const st = newState(input.clips)
  cuts.forEach((c, i) => {
    if (i !== index)
      remember(st, c, slotOf(c))
  })
  const banned = bannedAround(st, cuts, index, input.repeatAfter)
  const current = cuts[index]
  const c = pickFor(slotIndex, withRuns(input), st, banned, rand, { video: current.video, from: current.from }, cuts[index - 1])
  return c ? { ...c, locked: current.locked } : null
}
