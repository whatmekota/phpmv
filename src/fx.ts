import { rng } from './rng'

/**
 * Transitions: a short effect on the picture as a cut lands, and a few that
 * play on every beat. Which cuts get one, and which, is decided once per
 * plan (scheduleFx, pure and tested); how each looks at a moment is look.ts,
 * and the page and the export both draw that (compose.ts), so they match.
 *
 * Some straddle the cut (a whip pan, a zoom through, a dip to black, a light
 * leak): they start a little before it, so the cut itself is the peak and
 * still lands on the beat.
 *
 * Flashing is held to FLASH_CAP a second whatever the settings
 * (photosensitivity), and "Reduce flashing" (on by itself when the system
 * asks for reduced motion) leaves out flashes, strobes, shakes, glitches
 * and light leaks.
 */

export type FxKind = 'flash' | 'zoom' | 'shake' | 'rgb' | 'blur' | 'fade' | 'strobe' | 'glitch' | 'wipe' | 'leak' | 'through' | 'dip' | 'pulse' | 'bounce'
export const FX_KINDS: FxKind[] = ['flash', 'zoom', 'through', 'shake', 'rgb', 'glitch', 'blur', 'fade', 'wipe', 'dip', 'leak', 'strobe', 'pulse', 'bounce']

export const FX_NAMES: Record<FxKind, string> = {
  flash: 'Flash',
  zoom: 'Zoom punch',
  through: 'Zoom through',
  shake: 'Shake',
  rgb: 'RGB split',
  glitch: 'Glitch',
  blur: 'Whip pan',
  fade: 'Crossfade',
  wipe: 'Luma wipe',
  dip: 'Dip to black',
  leak: 'Light leak',
  strobe: 'Strobe (flash cuts)',
  pulse: 'RGB pulse on the beat',
  bounce: 'Beat bounce',
}

/** What each does, for its row. */
export const FX_HINTS: Record<FxKind, string> = {
  flash: 'A bright flash as the cut lands',
  zoom: 'The new shot punches in and settles, with a zoom blur',
  through: 'Zooms into the old shot and out of the new one, through the cut',
  shake: 'A camera shake, blurred as it moves',
  rgb: 'The colours split apart and come back together',
  glitch: 'Slices of the picture jump sideways, a digital glitch',
  blur: 'The old shot whips out and the new one in, motion blurred',
  fade: 'The old shot fades into the new one',
  wipe: 'The new shot comes in through the old one’s dark parts first',
  dip: 'A quick fade to black and back, black on the beat',
  leak: 'A warm glow of light washes over the cut',
  strobe: 'Two quick flashes, on flash cuts only',
  pulse: 'A small colour split on every beat, not only on cuts',
  bounce: 'The picture bounces a little on every beat, not only on cuts',
}

export interface FxSetting {
  on: boolean
  /** 0–1. */
  strength: number
  /** 50–800. */
  ms: number
}

export interface Transitions {
  fx: Record<FxKind, FxSetting>
  /** Which cuts: every one, those on a bar line, the first after a break (the drop), or each by chance. */
  when: 'every' | 'downbeat' | 'drop' | 'chance'
  /** For 'chance': 0–1. */
  chance: number
  /** One effect per cut (with a second that goes with it now and then), or all of them together. */
  mix: boolean
  /** Louder music, stronger effect. */
  followMusic: boolean
  flashColor: 'white' | 'accent'
  /** No flashes, strobes, shakes, glitches or light leaks. */
  reduceFlashing: boolean
}

/** At most this many flashes (strobes count twice, light leaks and glitches once) a second. */
export const FLASH_CAP = 3
/** Left out with Reduce flashing (and when the system asks for less motion). */
const FLASHY: ReadonlySet<FxKind> = new Set(['flash', 'strobe', 'shake', 'glitch', 'leak'])
/** Left out too when the system asks for less motion: a picture moving on every beat. */
const MOVING: ReadonlySet<FxKind> = new Set(['bounce'])
/** On every beat, not on cuts. */
export const ON_BEATS: ReadonlySet<FxKind> = new Set(['pulse', 'bounce'])
/** How many flashes each counts as under the cap. */
const FLASHES: Partial<Record<FxKind, number>> = { flash: 1, strobe: 2, leak: 1, glitch: 1 }

/**
 * The share of an effect's length that comes before its cut: the cut is
 * the middle of a whip pan or a zoom through, the black of a dip, the
 * brightest of a light leak.
 */
export const PRE: Partial<Record<FxKind, number>> = { blur: 0.5, through: 0.5, dip: 0.6, leak: 0.35, bounce: 0.15 }

/** Effects that need the shot before (or after) on screen with this one. */
export const BLENDS: ReadonlySet<FxKind> = new Set(['fade', 'wipe', 'blur'])

const off = (ms = 150): FxSetting => ({ on: false, strength: 0.5, ms })
const ALL_OFF: Record<FxKind, FxSetting> = {
  flash: off(120),
  zoom: off(220),
  through: off(260),
  shake: off(180),
  rgb: off(160),
  glitch: off(220),
  blur: off(200),
  fade: off(90),
  wipe: off(320),
  dip: off(240),
  leak: off(420),
  strobe: off(120),
  pulse: off(180),
  bounce: off(220),
}

export type FxPresetId = 'none' | 'subtle' | 'smooth' | 'club' | 'glitch' | 'hard'
const BASE: Transitions = { fx: ALL_OFF, when: 'every', chance: 0.5, mix: false, followMusic: true, flashColor: 'white', reduceFlashing: false }
const on = (strength: number, ms: number): FxSetting => ({ on: true, strength, ms })

export const FX_PRESETS: Record<FxPresetId, Transitions> = {
  none: BASE,
  subtle: { ...BASE, when: 'downbeat', fx: { ...ALL_OFF, zoom: on(0.3, 220) } },
  smooth: { ...BASE, when: 'downbeat', mix: true, fx: { ...ALL_OFF, fade: on(0.6, 300), wipe: on(0.6, 360), through: on(0.45, 280), leak: on(0.5, 480), dip: on(0.7, 280), bounce: on(0.25, 240) } },
  club: { ...BASE, when: 'downbeat', mix: true, fx: { ...ALL_OFF, flash: on(0.45, 120), zoom: on(0.5, 200), rgb: on(0.5, 160) } },
  glitch: { ...BASE, when: 'every', mix: true, fx: { ...ALL_OFF, glitch: on(0.7, 240), rgb: on(0.6, 160), blur: on(0.6, 180), zoom: on(0.5, 180), pulse: on(0.5, 160) } },
  hard: { ...BASE, when: 'every', mix: true, fx: { ...ALL_OFF, flash: on(0.7, 100), zoom: on(0.7, 180), shake: on(0.6, 160), rgb: on(0.7, 140), strobe: on(0.6, 120) } },
}

export const FX_PRESET_NAMES: Record<FxPresetId | 'custom', string> = { none: 'None', subtle: 'Subtle', smooth: 'Smooth', club: 'Club', glitch: 'Glitch', hard: 'Hard', custom: 'Custom' }

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)
const num = (x: unknown, d: number, lo: number, hi: number) => (typeof x === 'number' && Number.isFinite(x) ? Math.max(lo, Math.min(hi, x)) : d)

export function readTransitions(x: unknown, base: Transitions = FX_PRESETS.none): Transitions {
  const o = isObj(x) ? x : {}
  const fxIn = isObj(o.fx) ? o.fx : {}
  const fx = {} as Record<FxKind, FxSetting>
  for (const k of FX_KINDS) {
    const f = isObj(fxIn[k]) ? fxIn[k] as Record<string, unknown> : {}
    const b = base.fx[k]
    fx[k] = { on: typeof f.on === 'boolean' ? f.on : b.on, strength: num(f.strength, b.strength, 0, 1), ms: Math.round(num(f.ms, b.ms, 50, 800)) }
  }
  return {
    fx,
    when: (['every', 'downbeat', 'drop', 'chance'] as const).includes(o.when as never) ? o.when as Transitions['when'] : base.when,
    chance: num(o.chance, base.chance, 0, 1),
    mix: typeof o.mix === 'boolean' ? o.mix : base.mix,
    followMusic: typeof o.followMusic === 'boolean' ? o.followMusic : base.followMusic,
    flashColor: o.flashColor === 'accent' ? 'accent' : o.flashColor === 'white' ? 'white' : base.flashColor,
    reduceFlashing: typeof o.reduceFlashing === 'boolean' ? o.reduceFlashing : base.reduceFlashing,
  }
}

function sameFx(a: Transitions, b: Transitions): boolean {
  return a.when === b.when && Math.abs(a.chance - b.chance) < 1e-9 && a.mix === b.mix && a.followMusic === b.followMusic && a.flashColor === b.flashColor
    && FX_KINDS.every(k => a.fx[k].on === b.fx[k].on && Math.abs(a.fx[k].strength - b.fx[k].strength) < 1e-9 && a.fx[k].ms === b.fx[k].ms)
}

/** Which preset these are (Reduce flashing aside: it's the viewer's, not the look's), or 'custom'. */
export function fxPresetOf(t: Transitions): FxPresetId | 'custom' {
  for (const id of Object.keys(FX_PRESETS) as FxPresetId[]) {
    if (sameFx(t, FX_PRESETS[id]))
      return id
  }
  return 'custom'
}

/** The effects that play at all: on, with some strength, and not left out for flashing or motion. */
export function playable(t: Transitions, reduced = false): FxKind[] {
  const calm = t.reduceFlashing || reduced
  return FX_KINDS.filter(k => t.fx[k].on && t.fx[k].strength > 0 && !(calm && FLASHY.has(k)) && !(reduced && MOVING.has(k)))
}

/** What a cut is, for choosing its effect. */
export interface Cue {
  /** Song seconds. */
  start: number
  /** 0–1. */
  energy: number
  /** Starts on a bar line. */
  downbeat: boolean
  /** The first cut after a held shot (a break): the drop. */
  afterBreak: boolean
  /** A flash cut (a cut every beat or two). */
  flash: boolean
  /** Its length and the one before's, seconds: an effect never runs longer than they leave room for. */
  len?: number
  prevLen?: number
}

export interface FxPlay {
  kind: FxKind
  /** 0–1, after following the music. */
  strength: number
  /** All of it, the part before the cut included. */
  ms: number
  /** Varies a glitch's slices and a light leak's colours from cut to cut. */
  seed?: number
}

/** Where each effect sits for mixing: one that changes the cut itself, or one on top of it. */
const MAIN: ReadonlySet<FxKind> = new Set(['fade', 'wipe', 'through', 'blur', 'dip', 'glitch', 'leak'])
/** What goes with what when mixing: the second effect picked for a cut must be in its first's list. */
const GOES_WITH: Partial<Record<FxKind, readonly FxKind[]>> = {
  through: ['flash', 'rgb', 'shake'],
  blur: ['rgb', 'flash'],
  glitch: ['rgb', 'shake', 'zoom', 'flash'],
  dip: ['zoom', 'flash'],
  fade: ['zoom', 'leak'],
  wipe: ['leak', 'zoom'],
  leak: ['zoom', 'fade'],
  flash: ['zoom', 'shake', 'rgb'],
  zoom: ['flash', 'rgb', 'shake'],
  shake: ['flash', 'rgb', 'zoom'],
  rgb: ['zoom', 'shake'],
}
/**
 * How well an effect suits music this loud (0 quiet to 1 loud): flashes,
 * shakes and glitches for the loud parts, fades, wipes and leaks for the
 * calm ones, the rest anywhere.
 */
function suits(k: FxKind, energy: number, drop: boolean): number {
  const e = Math.max(0, Math.min(1, energy))
  const hard = k === 'flash' || k === 'shake' || k === 'glitch' || k === 'strobe'
  const soft = k === 'fade' || k === 'wipe' || k === 'leak' || k === 'dip'
  let w = hard ? 0.25 + e : soft ? 1.25 - e : 0.7 + 0.3 * e
  // The drop: the big ones.
  if (drop && (hard || k === 'through' || k === 'zoom'))
    w *= 2
  return w
}

/** The longest an effect may run here, ms: a blend or a pre-roll can't outlast the cut it is in. */
function room(k: FxKind, c: Cue): number {
  const pre = PRE[k] ?? 0
  const len = c.len ?? Infinity
  const prev = c.prevLen ?? Infinity
  // The part after the cut within this cut, the part before within the one before.
  const after = (1 - pre) > 0 ? (0.9 * len) / (1 - pre) : Infinity
  const before = pre > 0 ? (0.9 * prev) / pre : Infinity
  // A blend shows the shot before over this one: it must be done before the next cut, and is short on flash cuts.
  const blend = BLENDS.has(k) ? 0.6 * Math.min(len, prev) * 1000 : Infinity
  return Math.min(after * 1000, before * 1000, blend)
}

/**
 * The effects for each cut (empty for none). The first cut has none: there
 * is nothing to cut from. `reduced`: the system asks for reduced motion.
 * Beat effects (pulse, bounce) aren't scheduled here: see beatFx.
 */
export function scheduleFx(cues: readonly Cue[], t: Transitions, seed: number, reduced = false): FxPlay[][] {
  const rand = rng(seed ^ 0x2F6B3A1)
  const enabled = playable(t, reduced).filter(k => !ON_BEATS.has(k))
  const flashes: number[] = []
  return cues.map((c, i) => {
    if (i === 0 || !enabled.length)
      return []
    const go = t.when === 'every' || (t.when === 'downbeat' && c.downbeat) || (t.when === 'drop' && c.afterBreak) || (t.when === 'chance' && rand() < t.chance)
    if (!go)
      return []
    // Strobe is for flash cuts only; the rest for any cut that has room for them.
    let kinds = enabled.filter(k => (k !== 'strobe' || c.flash) && room(k, c) >= 50)
    // Flashing within the cap: count those in the last second.
    while (flashes.length && c.start - flashes[0] >= 1)
      flashes.shift()
    const left = FLASH_CAP - flashes.length
    kinds = kinds.filter(k => (FLASHES[k] ?? 0) <= left)
    if (!kinds.length)
      return []
    if (t.mix) {
      // One, by how well it suits the music here; then, now and then (more
      // often the louder it is), a second that goes with it.
      const pick = (list: FxKind[]) => {
        const w = list.map(k => suits(k, c.energy, c.afterBreak))
        let r = rand() * w.reduce((s, x) => s + x, 0)
        for (let k = 0; k < list.length; k++) {
          r -= w[k]
          if (r <= 0)
            return list[k]
        }
        return list[list.length - 1]
      }
      const first = pick(kinds)
      const chosen = [first]
      const partners = (GOES_WITH[first] ?? []).filter(k => kinds.includes(k) && !(MAIN.has(k) && MAIN.has(first)))
      const budget = left - (FLASHES[first] ?? 0)
      const fits = partners.filter(k => (FLASHES[k] ?? 0) <= budget)
      if (fits.length && rand() < 0.15 + 0.45 * Math.max(0, Math.min(1, c.energy)) + (c.afterBreak ? 0.3 : 0))
        chosen.push(pick(fits))
      kinds = chosen
    }
    else {
      // All together, as long as their flashes fit.
      const keep: FxKind[] = []
      let budget = left
      for (const k of kinds) {
        const n = FLASHES[k] ?? 0
        if (n <= budget) {
          keep.push(k)
          budget -= n
        }
      }
      kinds = keep
    }
    for (const k of kinds) {
      for (let n = 0; n < (FLASHES[k] ?? 0); n++)
        flashes.push(c.start)
    }
    const scale = t.followMusic ? 0.4 + 0.6 * Math.max(0, Math.min(1, c.energy)) : 1
    return kinds.map(kind => ({
      kind,
      strength: t.fx[kind].strength * scale,
      ms: Math.round(Math.max(50, Math.min(t.fx[kind].ms, room(kind, c)))),
      seed: Math.floor(rand() * 1e6),
    }))
  })
}

/** A beat for the beat effects: when, and how hard (0–1). */
export interface BeatHit {
  t: number
  /** 0–1: its loudness against the song's, its punch, a downbeat a little more. */
  s: number
}

/** The beat effects to play: the kinds on (pulse, bounce), as FxPlay with their full strength. */
export function beatFx(t: Transitions, reduced = false): FxPlay[] {
  return playable(t, reduced).filter(k => ON_BEATS.has(k)).map(kind => ({ kind, strength: t.fx[kind].strength, ms: t.fx[kind].ms }))
}

/**
 * How hard each beat hits, 0–1, for the beat effects: the louder and the
 * punchier, the harder; a beat in a quiet passage barely moves. `energy`
 * dBFS and `strength` (1 the median onset) per beat, as the analysis has
 * them; `downs` the indices of the bar lines.
 */
export function beatHits(beats: readonly number[], energy: readonly number[], strength: readonly number[], downs?: ReadonlySet<number>, followMusic = true): BeatHit[] {
  if (!beats.length)
    return []
  const e = beats.map((_, i) => (Number.isFinite(energy[i]) ? energy[i] : -60))
  const sorted = [...e].sort((a, b) => a - b)
  const lo = sorted[Math.floor(sorted.length * 0.1)]
  const hi = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))]
  return beats.map((t, i) => {
    const loud = hi > lo ? Math.max(0, Math.min(1, (e[i] - lo) / (hi - lo))) : 0.7
    const punch = Math.max(0.3, Math.min(1.5, Number.isFinite(strength[i]) ? strength[i] : 1)) / 1.5
    const down = downs?.has(i) ? 1 : 0.8
    const s = followMusic ? (0.25 + 0.75 * loud) * (0.5 + 0.5 * punch) * down : down
    return { t, s: Math.round(Math.max(0, Math.min(1, s)) * 1000) / 1000 }
  })
}
