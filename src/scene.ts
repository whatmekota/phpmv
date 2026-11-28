import type { DrawInput, Layer } from './compose'
import type { BeatHit, FxPlay } from './fx'
import type { Cut } from './planner'
import { cameraAt } from './camera'
import { BLENDS, PRE } from './fx'
import { fxLook } from './look'
import { coverFor, panelRect } from './render'
import { cutIndexAt } from './schedule'

/**
 * What is on screen at a moment, by the plan: the group (a cut, or a split
 * screen's panels starting together), and the group before or after it
 * while a transition needs it there too (a crossfade or a wipe shows the
 * shot before for a moment after the cut, a whip pan the next one a moment
 * before it). Pure: the page's player, the export that plays it and the
 * fast export that draws it frame by frame all ask this.
 */

export interface Group {
  /** The index of its first cut. */
  first: number
  /** How many cuts: 1, or a split screen's panels. */
  n: number
}

/** The group cut i is in. */
export function groupOf(cuts: readonly Cut[], i: number): Group {
  let first = i
  while (first > 0 && cuts[first - 1].start === cuts[i].start)
    first--
  let last = i
  while (last + 1 < cuts.length && cuts[last + 1].start === cuts[i].start)
    last++
  return { first, n: last - first + 1 }
}

/** The group on at song time t; null before the first cut. */
export function groupAt(cuts: readonly Cut[], t: number): Group | null {
  const i = cutIndexAt(cuts, t)
  return i < 0 ? null : groupOf(cuts, i)
}

export const nextGroup = (cuts: readonly Cut[], g: Group): Group | null => (g.first + g.n < cuts.length ? groupOf(cuts, g.first + g.n) : null)
export const prevGroup = (cuts: readonly Cut[], g: Group): Group | null => (g.first > 0 ? groupOf(cuts, g.first - 1) : null)

/** How long before its cut a list of effects starts, ms. */
export function leadIn(list: readonly FxPlay[] | undefined): number {
  let ms = 0
  for (const f of list ?? [])
    ms = Math.max(ms, f.ms * (PRE[f.kind] ?? 0))
  return ms
}

/** How long after its cut the shot before stays on screen with it (a blend), ms. */
export function blendOut(list: readonly FxPlay[] | undefined): number {
  let ms = 0
  for (const f of list ?? []) {
    if (BLENDS.has(f.kind))
      ms = Math.max(ms, f.ms * (1 - (PRE[f.kind] ?? 0)))
  }
  return ms
}

/** Whether the next shot is on screen before its cut (a whip pan's slide). */
export const showsNext = (list: readonly FxPlay[] | undefined): boolean => !!list?.some(f => f.kind === 'blur')

export interface Scene {
  cur: Group | null
  /** The group before, while a blend into this one runs. */
  prev: Group | null
  /** The next group, while a slide into it has begun. */
  next: Group | null
  /** ms since cur's cut, and its effects. */
  postMs: number
  post: readonly FxPlay[]
  /** ms until the next group's cut, and its effects once their lead-in has begun (else empty). */
  preMs: number
  pre: readonly FxPlay[]
}

/**
 * The scene at song time t by the plan. `shownAt` (the page): when cur
 * actually came on screen, if later than its cut (a clip that came late),
 * so its transition still plays whole.
 */
export function sceneAt(cuts: readonly Cut[], fx: readonly (readonly FxPlay[])[], t: number, cur: Group | null = groupAt(cuts, t), shownAt?: number): Scene {
  if (!cur)
    return { cur: null, prev: null, next: null, postMs: 0, post: [], preMs: Infinity, pre: [] }
  const from = Math.max(cuts[cur.first].start, shownAt ?? -Infinity)
  const postMs = Math.max(0, (t - from) * 1000)
  const post = fx[cur.first] ?? []
  const nx = nextGroup(cuts, cur)
  const preMs = nx ? Math.max(0, (cuts[nx.first].start - t) * 1000) : Infinity
  const nextFx = nx ? fx[nx.first] ?? [] : []
  const pre = nx && preMs <= leadIn(nextFx) ? nextFx : []
  const prev = postMs < blendOut(post) ? prevGroup(cuts, cur) : null
  const next = pre.length && showsNext(pre) ? nx : null
  return { cur, prev, next, postMs, post, preMs, pre }
}

/** A stretch of the song with one group on screen: whose clips are heard there. */
export interface Heard {
  start: number
  end: number
  group: Group
}

/** The groups in order, each from its cut to the next group's (the last to its own end): what the clip sound follows. */
export function heardSpans(cuts: readonly Cut[]): Heard[] {
  const out: Heard[] = []
  let i = 0
  while (i < cuts.length) {
    const g = groupOf(cuts, i)
    const nx = g.first + g.n < cuts.length ? cuts[g.first + g.n].start : Math.max(...cuts.slice(g.first, g.first + g.n).map(c => c.end))
    out.push({ start: cuts[g.first].start, end: nx, group: g })
    i = g.first + g.n
  }
  return out
}

/** The deck (lane) a cut plays on, as the player has them. */
export const laneOf = (c: Cut, i: number, decks: number) => Math.min(decks - 1, c.lane ?? i % 3)

// ─── A frame to draw ─────────────────────────────────────────────────────────

/** A clip's picture as it is now: a video element, a decoded VideoFrame, a canvas. */
export interface Source {
  src: TexImageSource & CanvasImageSource
  vw: number
  vh: number
  /** The deck it plays on (its texture). */
  slot: number
}

export interface FrameOpts {
  width: number
  height: number
  fill: boolean
  /** Camera moves' strength, 0 for none. */
  camera: number
  flashColor: string
  /** Beat effects and the beats. */
  beat?: readonly FxPlay[]
  hits?: readonly BeatHit[]
}

/** The panels of a group as layers, or null if any of its clips isn't there. */
function layersOf(cuts: readonly Cut[], g: Group, t: number, sourceOf: (i: number) => Source | null, o: FrameOpts, partial: boolean): Layer[] | null {
  const out: Layer[] = []
  for (let k = g.first; k < g.first + g.n; k++) {
    const s = sourceOf(k)
    if (!s) {
      if (partial)
        continue
      return null
    }
    const c = cuts[k]
    const split = (c.panels ?? 1) > 1
    const box = split ? panelRect(o.width, o.height, c.panel ?? 0, c.panels!) : { x: 0, y: 0, w: o.width, h: o.height }
    out.push({
      src: s.src,
      vw: s.vw,
      vh: s.vh,
      box,
      cover: coverFor(o.fill, split, o.height > o.width, s.vh > s.vw),
      cam: cameraAt(c, t, o.camera),
      slot: s.slot,
    })
  }
  return out
}

/**
 * What to draw at song time t for a scene: the shot's panels (those whose
 * clips are there), the other shot when a transition shows it and all of
 * its clips are there, and the look.
 */
export function frameFor(cuts: readonly Cut[], scene: Scene, t: number, sourceOf: (i: number) => Source | null, o: FrameOpts): DrawInput {
  const cur = scene.cur ? layersOf(cuts, scene.cur, t, sourceOf, o, true) ?? [] : []
  const prev = scene.prev ? layersOf(cuts, scene.prev, t, sourceOf, o, false) : null
  const next = scene.next ? layersOf(cuts, scene.next, t, sourceOf, o, false) : null
  const look = fxLook({ post: scene.post, postMs: scene.postMs, pre: scene.pre, preMs: scene.preMs, prev: !!prev, next: !!next, beat: o.beat, hits: o.hits, t })
  const other = look.mode === 'none' ? null : look.otherIs === 'prev' ? prev : next
  return { cur, other, look, flashColor: o.flashColor }
}
