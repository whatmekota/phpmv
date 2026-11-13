import { rng } from './rng'

/**
 * Transitions: a short effect on the picture as a cut lands. Which cuts get
 * one, and which, is decided once per plan (scheduleFx, pure and tested);
 * the player only plays what it's handed, with the Web Animations API on
 * transform, filter and opacity, so the cut itself costs nothing extra.
 *
 * Flashing is held to FLASH_CAP a second whatever the settings
 * (photosensitivity), and "Reduce flashing" (on by default when the system
 * asks for reduced motion) leaves out flashes, strobes and shakes.
 */

export type FxKind = 'flash' | 'zoom' | 'shake' | 'rgb' | 'blur' | 'fade' | 'strobe'
export const FX_KINDS: FxKind[] = ['flash', 'zoom', 'shake', 'rgb', 'blur', 'fade', 'strobe']

export const FX_NAMES: Record<FxKind, string> = {
  flash: 'Flash',
  zoom: 'Zoom punch',
  shake: 'Shake',
  rgb: 'RGB split',
  blur: 'Whip blur',
  fade: 'Quick crossfade',
  strobe: 'Strobe (flash cuts)',
}

export interface FxSetting {
  on: boolean
  /** 0–1. */
  strength: number
  /** 50–400. */
  ms: number
}

export interface Transitions {
  fx: Record<FxKind, FxSetting>
  /** Which cuts: every one, those on a bar line, the first after a break (the drop), or each by chance. */
  when: 'every' | 'downbeat' | 'drop' | 'chance'
  /** For 'chance': 0–1. */
  chance: number
  /** One random effect of those on per cut, or all of them together. */
  mix: boolean
  /** Louder music, stronger effect. */
  followMusic: boolean
  flashColor: 'white' | 'accent'
  /** No flashes, strobes or shakes. */
  reduceFlashing: boolean
}

/** At most this many flashes (and strobes) a second. */
export const FLASH_CAP = 3
const SHAKY: ReadonlySet<FxKind> = new Set(['flash', 'strobe', 'shake'])

const off = (ms = 150): FxSetting => ({ on: false, strength: 0.5, ms })
const ALL_OFF: Record<FxKind, FxSetting> = { flash: off(120), zoom: off(220), shake: off(180), rgb: off(160), blur: off(140), fade: off(90), strobe: off(120) }

export type FxPresetId = 'none' | 'subtle' | 'club' | 'hard'
const BASE: Transitions = { fx: ALL_OFF, when: 'every', chance: 0.5, mix: false, followMusic: true, flashColor: 'white', reduceFlashing: false }

export const FX_PRESETS: Record<FxPresetId, Transitions> = {
  none: BASE,
  subtle: { ...BASE, when: 'downbeat', fx: { ...ALL_OFF, zoom: { on: true, strength: 0.3, ms: 220 } } },
  club: { ...BASE, when: 'downbeat', mix: true, fx: { ...ALL_OFF, flash: { on: true, strength: 0.45, ms: 120 }, zoom: { on: true, strength: 0.5, ms: 200 }, rgb: { on: true, strength: 0.5, ms: 160 } } },
  hard: { ...BASE, when: 'every', mix: true, fx: { ...ALL_OFF, flash: { on: true, strength: 0.7, ms: 100 }, zoom: { on: true, strength: 0.7, ms: 180 }, shake: { on: true, strength: 0.6, ms: 160 }, rgb: { on: true, strength: 0.7, ms: 140 }, strobe: { on: true, strength: 0.6, ms: 120 } } },
}

export const FX_PRESET_NAMES: Record<FxPresetId | 'custom', string> = { none: 'None', subtle: 'Subtle', club: 'Club', hard: 'Hard', custom: 'Custom' }

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)
const num = (x: unknown, d: number, lo: number, hi: number) => (typeof x === 'number' && Number.isFinite(x) ? Math.max(lo, Math.min(hi, x)) : d)

export function readTransitions(x: unknown, base: Transitions = FX_PRESETS.none): Transitions {
  const o = isObj(x) ? x : {}
  const fxIn = isObj(o.fx) ? o.fx : {}
  const fx = {} as Record<FxKind, FxSetting>
  for (const k of FX_KINDS) {
    const f = isObj(fxIn[k]) ? fxIn[k] as Record<string, unknown> : {}
    const b = base.fx[k]
    fx[k] = { on: typeof f.on === 'boolean' ? f.on : b.on, strength: num(f.strength, b.strength, 0, 1), ms: Math.round(num(f.ms, b.ms, 50, 400)) }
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
}

export interface FxPlay {
  kind: FxKind
  /** 0–1, after following the music. */
  strength: number
  ms: number
}

/**
 * The effects for each cut (empty for none). The first cut has none: there
 * is nothing to cut from. `reduced`: the system asks for reduced motion.
 */
export function scheduleFx(cues: readonly Cue[], t: Transitions, seed: number, reduced = false): FxPlay[][] {
  const rand = rng(seed ^ 0x2F6B3A1)
  const calm = t.reduceFlashing || reduced
  const enabled = FX_KINDS.filter(k => t.fx[k].on && t.fx[k].strength > 0 && !(calm && SHAKY.has(k)))
  const flashes: number[] = []
  return cues.map((c, i) => {
    if (i === 0 || !enabled.length)
      return []
    const go = t.when === 'every' || (t.when === 'downbeat' && c.downbeat) || (t.when === 'drop' && c.afterBreak) || (t.when === 'chance' && rand() < t.chance)
    if (!go)
      return []
    // Strobe is for flash cuts only; the rest for any cut.
    let kinds = enabled.filter(k => k !== 'strobe' || c.flash)
    // Flashing within the cap: count those in the last second.
    while (flashes.length && c.start - flashes[0] >= 1)
      flashes.shift()
    // A flash is one, a strobe two (it flashes twice).
    const room = FLASH_CAP - flashes.length
    kinds = kinds.filter(k => (k === 'strobe' ? room >= 2 : k === 'flash' ? room >= 1 : true))
    if (kinds.includes('flash') && kinds.includes('strobe') && room < 3)
      kinds = kinds.filter(k => k !== 'strobe')
    if (!kinds.length)
      return []
    if (t.mix)
      kinds = [kinds[Math.floor(rand() * kinds.length)]]
    for (const k of kinds) {
      if (k === 'flash')
        flashes.push(c.start)
      if (k === 'strobe')
        flashes.push(c.start, c.start)
    }
    const scale = t.followMusic ? 0.4 + 0.6 * Math.max(0, Math.min(1, c.energy)) : 1
    return kinds.map(kind => ({ kind, strength: t.fx[kind].strength * scale, ms: t.fx[kind].ms }))
  })
}
