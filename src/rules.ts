/**
 * The cut rules: everything that decides where cuts go and which clip
 * fills them, as plain numbers and switches. The presets (Calm, Normal,
 * Frantic, Every kick, Every beat, Every 2 beats) are named sets of them;
 * changing any value makes the pace Custom, as phbeatbar's looks do.
 *
 * Lengths are in beats: 4 is a bar in 4/4.
 */

export interface Rules {
  /** How long a cut lasts, in beats, where the music is calm, in between, and intense. */
  calmBeats: number
  midBeats: number
  intenseBeats: number
  /** Intensity (0–1, against the track) below which it's calm, and from which it's intense. */
  calmBelow: number
  intenseFrom: number
  /** Shortest and longest cut, in beats. */
  minBeats: number
  maxBeats: number
  /** No cut is shorter than this, seconds (a fast song lengthens its cuts to keep it). */
  minCutS: number
  /** Cuts start on bar lines (keeping to the phrase), or on any beat. */
  snap: 'bar' | 'beat'
  /** A cut lands on a sudden jump in loudness (a drop). */
  drops: boolean
  /** Where there's no beat: one held shot, or keep cutting at the in-between length. */
  gaps: 'hold' | 'cut'
  /**
   * Flash cuts, a clip change every beat or two, between a few clips that
   * keep playing (decks): never, in intense steady parts (the kick sections
   * of a drop), or everywhere the beat is steady.
   */
  flash: 'off' | 'intense' | 'always'
  /** In flash cuts, a cut every this many beats. */
  flashBeats: number
  /** How many clips take turns in flash cuts. */
  decks: number
  /** How often a deck changes clip, in bars. */
  deckBars: number
  /** How far a clip's speed may be nudged so its strokes land on the beat, 0–0.25. */
  nudge: number
  /** A clip may stroke at half the tempo (a stroke every two beats), or double (two a beat). */
  half: boolean
  double: boolean
  /** A video may come back after this many cuts (1: never twice in a row). */
  repeatAfter: number
  /** How much a clip's own intensity (stroke speed) should follow the music's, 0-1. */
  intensity: number
  /** How much a cut should join the one before (stroke phase, colour), 0-1. */
  match: number
  /** Speed ramps: slower into a drop, a little faster through the build-up. */
  ramps: 'off' | 'subtle' | 'strong'
  /** Portrait clips side by side to fill the frame: by the pool's shape, 2 or 3 at a time, or never. */
  split: 'off' | 'auto' | '2' | '3'
  /** Split screen only where the music is intense. */
  splitIntense: boolean
  /**
   * A cut moves onto the device's nearest stroke bottom (within half a beat),
   * so the picture changes as the stroke lands, not a moment before or after.
   */
  onStrokes: boolean
  /** Flash cuts change clip on the beats, or on the device's stroke bottoms (every flashBeats-th). */
  flashOn: 'beat' | 'stroke'
  /**
   * A small pool, 0-1: how much a piece not shown yet is worth against one
   * already shown that lands on the beat better. 0: repeat freely for the
   * tightest fit; 1: repeat only when nothing else is near.
   */
  fresh: number
  /**
   * Go by the song's sections when playhound names them (2.2.4 on): short
   * cuts through a drop whatever its loudness, long ones through a
   * breakdown, shortening through a build.
   */
  sections: boolean
}

export type PresetId = 'calm' | 'normal' | 'frantic' | 'kick' | 'beat' | 'beat2'
export type Pace = PresetId | 'custom'

const BASE: Rules = {
  calmBeats: 16,
  midBeats: 8,
  intenseBeats: 4,
  calmBelow: 0.4,
  intenseFrom: 0.68,
  minBeats: 1,
  maxBeats: 32,
  minCutS: 0.35,
  snap: 'bar',
  drops: true,
  gaps: 'hold',
  flash: 'off',
  flashBeats: 1,
  decks: 3,
  deckBars: 4,
  nudge: 0.15,
  half: true,
  double: true,
  repeatAfter: 1,
  intensity: 0.5,
  match: 0.5,
  ramps: 'off',
  split: 'auto',
  splitIntense: false,
  onStrokes: true,
  flashOn: 'stroke',
  fresh: 0.5,
  sections: true,
}

export const PRESETS: Record<PresetId, Rules> = {
  calm: { ...BASE, calmBeats: 16, midBeats: 16, intenseBeats: 8, intenseFrom: 0.72 },
  normal: { ...BASE },
  frantic: { ...BASE, calmBeats: 8, midBeats: 4, intenseBeats: 2, calmBelow: 0.5, intenseFrom: 0.78, minCutS: 0.9 },
  // Long cuts in breakdowns, a clip change on every kick once the drop is in.
  kick: { ...BASE, intenseFrom: 0.6, flash: 'intense', minCutS: 0.25, ramps: 'subtle' },
  beat: { ...BASE, flash: 'always', minCutS: 0.25 },
  beat2: { ...BASE, flash: 'always', flashBeats: 2, minCutS: 0.25 },
}

export const PRESET_NAMES: Record<Pace, string> = {
  calm: 'Calm: 2–4 bars a cut',
  normal: 'Normal: 1–4 bars, by loudness',
  frantic: 'Frantic: half a bar to 2',
  kick: 'Every kick in the drops, long in breakdowns',
  beat: 'Every beat',
  beat2: 'Every 2 beats',
  custom: 'Custom',
}

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)
const num = (x: unknown, d: number, lo: number, hi: number) => (typeof x === 'number' && Number.isFinite(x) ? Math.max(lo, Math.min(hi, x)) : d)
const oneOf = <T extends string>(x: unknown, list: readonly T[], d: T): T => (list.includes(x as T) ? (x as T) : d)
const bool = (x: unknown, d: boolean) => (typeof x === 'boolean' ? x : d)

/** Rules read back from storage, each value checked and held to its range; missing ones from `base`. */
export function readRules(x: unknown, base: Rules = PRESETS.normal): Rules {
  const o = isObj(x) ? x : {}
  const r: Rules = {
    calmBeats: Math.round(num(o.calmBeats, base.calmBeats, 1, 64)),
    midBeats: Math.round(num(o.midBeats, base.midBeats, 1, 64)),
    intenseBeats: Math.round(num(o.intenseBeats, base.intenseBeats, 1, 64)),
    calmBelow: num(o.calmBelow, base.calmBelow, 0, 1),
    intenseFrom: num(o.intenseFrom, base.intenseFrom, 0, 1),
    minBeats: Math.round(num(o.minBeats, base.minBeats, 1, 64)),
    maxBeats: Math.round(num(o.maxBeats, base.maxBeats, 1, 64)),
    minCutS: num(o.minCutS, base.minCutS, 0.25, 4),
    snap: oneOf(o.snap, ['bar', 'beat'] as const, base.snap),
    drops: bool(o.drops, base.drops),
    gaps: oneOf(o.gaps, ['hold', 'cut'] as const, base.gaps),
    flash: oneOf(o.flash, ['off', 'intense', 'always'] as const, base.flash),
    flashBeats: Math.round(num(o.flashBeats, base.flashBeats, 1, 8)),
    decks: Math.round(num(o.decks, base.decks, 2, 4)),
    deckBars: Math.round(num(o.deckBars, base.deckBars, 1, 16)),
    nudge: num(o.nudge, base.nudge, 0, 0.25),
    half: bool(o.half, base.half),
    double: bool(o.double, base.double),
    repeatAfter: Math.round(num(o.repeatAfter, base.repeatAfter, 1, 8)),
    intensity: num(o.intensity, base.intensity, 0, 1),
    match: num(o.match, base.match, 0, 1),
    ramps: oneOf(o.ramps, ['off', 'subtle', 'strong'] as const, base.ramps),
    split: oneOf(o.split, ['off', 'auto', '2', '3'] as const, base.split),
    splitIntense: bool(o.splitIntense, base.splitIntense),
    onStrokes: bool(o.onStrokes, base.onStrokes),
    flashOn: oneOf(o.flashOn, ['beat', 'stroke'] as const, base.flashOn),
    fresh: num(o.fresh, base.fresh, 0, 1),
    sections: bool(o.sections, base.sections),
  }
  if (r.maxBeats < r.minBeats)
    r.maxBeats = r.minBeats
  if (r.intenseFrom < r.calmBelow)
    r.intenseFrom = r.calmBelow
  return r
}

const KEYS = Object.keys(BASE) as (keyof Rules)[]

export function sameRules(a: Rules, b: Rules): boolean {
  return KEYS.every(k => (typeof a[k] === 'number' ? Math.abs((a[k] as number) - (b[k] as number)) < 1e-9 : a[k] === b[k]))
}

/** Which preset these rules are, or 'custom'. */
export function presetOf(r: Rules): Pace {
  for (const id of Object.keys(PRESETS) as PresetId[]) {
    if (sameRules(r, PRESETS[id]))
      return id
  }
  return 'custom'
}

/** Cut length in beats at this intensity. */
export function beatsFor(intensity: number, r: Rules): number {
  return intensity >= r.intenseFrom ? r.intenseBeats : intensity >= r.calmBelow ? r.midBeats : r.calmBeats
}
