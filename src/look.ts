import type { BeatHit, FxPlay } from './fx'
import { PRE } from './fx'

/**
 * How the transitions look at a moment: pure, so the page and the export
 * draw the same frame from the same numbers (compose.ts draws them).
 *
 * Lengths are per-mille of the frame's width (1000 is a whole width), so an
 * effect looks the same on the page's player, a 1080p file and a portrait
 * one. Motion blur and zoom blur come from how fast the picture moves: the
 * distance it travels in SHUTTER ms, as a camera's shutter would smear it.
 */

/** A camera shutter's open time, ms: the length of the motion blur. */
export const SHUTTER = 30
/** The most motion blur (per-mille of the width) and zoom blur (share of the distance to the centre). */
const MAX_BLUR = 260
const MAX_ZOOM_BLUR = 0.35

export interface Xform {
  /** Zoom about the centre. */
  scale: number
  /** Per-mille of the frame's width, both of them (so a shake is as big across as down). */
  dx: number
  dy: number
  /** Radians. */
  rot: number
}

export const STILL: Xform = { scale: 1, dx: 0, dy: 0, rot: 0 }

export interface Look {
  /** The shot on screen by the plan: from its cut on the new one, before it the old. */
  cur: Xform
  /** The other shot: the one before (after a cut, for a blend) or the next (before a cut, for a whip's slide). */
  other: Xform
  /** How the other shows: not at all, faded over the shot, through a luma key, or beside it (a slide). */
  mode: 'none' | 'fade' | 'luma' | 'slide'
  otherIs: 'prev' | 'next'
  /** fade: the other's opacity. luma: how far the key has gone, 0 (all the other) to 1 (all this one). */
  mix: number
  /** luma: how soft the key's edge is. */
  soft: number
  /** Motion blur, per-mille of the width. */
  blurX: number
  blurY: number
  /** Zoom blur: the streaks' length, as a share of the distance from the centre. */
  zoomBlur: number
  /** RGB split, per-mille of the width: red one way, blue the other. */
  chroma: number
  /** Glitch, 0–1, and which pattern of slices. */
  glitch: number
  glitchSeed: number
  /** A flash, 0–1 (screen-blended in the flash colour). */
  flash: number
  /** Black over it all, 0–1. */
  dark: number
  /** A light leak, 0–1; its colours, and how far it has swept across (0–1). */
  leak: number
  leakSeed: number
  leakAt: number
}

export const PLAIN: Look = {
  cur: STILL,
  other: STILL,
  mode: 'none',
  otherIs: 'prev',
  mix: 0,
  soft: 0.15,
  blurX: 0,
  blurY: 0,
  zoomBlur: 0,
  chroma: 0,
  glitch: 0,
  glitchSeed: 0,
  flash: 0,
  dark: 0,
  leak: 0,
  leakSeed: 0,
  leakAt: 0,
}

// ─── Easing ──────────────────────────────────────────────────────────────────
const clamp01 = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x)
export const easeInCubic = (p: number) => clamp01(p) ** 3
export const easeOutCubic = (p: number) => 1 - (1 - clamp01(p)) ** 3
export const easeInOutSine = (p: number) => 0.5 - 0.5 * Math.cos(Math.PI * clamp01(p))

/** A fixed pseudo-random number in 0–1 for an integer. */
export function hash01(n: number): number {
  let x = Math.imul((n | 0) ^ 0x9E3779B9, 0x85EBCA6B)
  x = Math.imul(x ^ (x >>> 13), 0xC2B2AE35)
  x ^= x >>> 16
  return (x >>> 0) / 4294967296
}

/** Where an effect is: in its part before the cut (q 0 to 1 at the cut), after it (p 0 to 1), or neither. */
function phase(f: FxPlay, postMs: number | null, preMs: number | null): { q?: number, p?: number, preLen: number, postLen: number } {
  const pre = PRE[f.kind] ?? 0
  const preLen = f.ms * pre
  const postLen = Math.max(1, f.ms - preLen)
  if (postMs !== null && postMs >= 0 && postMs < postLen)
    return { p: postMs / postLen, preLen, postLen }
  if (preMs !== null && preLen > 0 && preMs >= 0 && preMs <= preLen)
    return { q: 1 - preMs / preLen, preLen, postLen }
  return { preLen, postLen }
}

export interface LookInput {
  /** The cut on screen's effects, and ms since it came on. */
  post?: readonly FxPlay[] | null
  postMs?: number
  /** The next cut's effects, and ms until it comes on. */
  pre?: readonly FxPlay[] | null
  preMs?: number
  /** Whether the shot before, and the next one, are there to show. */
  prev?: boolean
  next?: boolean
  /** Beat effects (pulse, bounce), the beats, and the song's time, seconds. */
  beat?: readonly FxPlay[] | null
  hits?: readonly BeatHit[] | null
  t?: number
}

/** The shake's offset at progress p: a damped wobble, a little different every cut. */
function shakeAt(p: number, s: number, seed: number): Xform {
  const x = 18 * s
  const d = Math.exp(-3.5 * p) * (1 - p)
  const ph = hash01(seed) * Math.PI * 2
  const dx = x * d * Math.sin(2 * Math.PI * 3.2 * p + ph)
  const dy = 0.7 * x * d * Math.sin(2 * Math.PI * 2.3 * p + ph + 1.3)
  const rot = 0.012 * s * d * Math.sin(2 * Math.PI * 2.7 * p + ph + 2.1)
  // Zoomed in just enough that the frame's edges never show.
  const scale = 1 + (2.2 * x * d + 700 * Math.abs(rot)) / 1000
  return { scale, dx, dy, rot }
}

/** The index of the last beat at or before t (-1 for none). */
function lastBeat(hits: readonly BeatHit[], t: number): number {
  let lo = 0
  let hi = hits.length - 1
  let found = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (hits[mid].t <= t + 1e-9) {
      found = mid
      lo = mid + 1
    }
    else {
      hi = mid - 1
    }
  }
  return found
}

/**
 * The look at a moment: the cut on screen's effects after it came on, the
 * next cut's lead-in before it, and the beat effects.
 */
export function fxLook(i: LookInput): Look {
  const L: Look = { ...PLAIN, cur: { ...STILL }, other: { ...STILL } }
  const postMs = i.post?.length ? Math.max(0, i.postMs ?? 0) : null
  const preMs = i.pre?.length ? Math.max(0, i.preMs ?? Infinity) : null
  const mul = (x: Xform, by: Partial<Xform>) => {
    x.scale *= by.scale ?? 1
    x.dx += by.dx ?? 0
    x.dy += by.dy ?? 0
    x.rot += by.rot ?? 0
  }
  /** A blend after the cut beats one before the next. */
  let blendFromPost = false

  const apply = (f: FxPlay, ph: ReturnType<typeof phase>, isPost: boolean) => {
    const s = f.strength
    const seed = f.seed ?? 0
    const { p, q, preLen, postLen } = ph
    switch (f.kind) {
      case 'flash': {
        if (p === undefined)
          break
        L.flash = Math.max(L.flash, 0.9 * s * (1 - p) ** 2.2)
        mul(L.cur, { scale: 1 + 0.025 * s * (1 - p) ** 3 })
        break
      }
      case 'strobe': {
        if (p === undefined)
          break
        const x = p * 2
        const pulse = x < 1 ? (1 - x) ** 2.5 : (2 - x) ** 2.5
        L.flash = Math.max(L.flash, 0.85 * s * pulse)
        break
      }
      case 'zoom': {
        if (p === undefined)
          break
        const a = 0.16 * s
        const scale = 1 + a * (1 - p) ** 3
        mul(L.cur, { scale })
        L.zoomBlur += ((3 * a * (1 - p) ** 2) / postLen) * SHUTTER / scale * 1.5
        break
      }
      case 'through': {
        const z = 0.9 * s
        if (p !== undefined) {
          const scale = 1 + z * (1 - p) ** 3
          mul(L.cur, { scale })
          L.zoomBlur += ((3 * z * (1 - p) ** 2) / postLen) * SHUTTER / scale
        }
        else if (q !== undefined) {
          const scale = 1 + z * q ** 3
          mul(L.cur, { scale })
          L.zoomBlur += ((3 * z * q ** 2) / Math.max(1, preLen)) * SHUTTER / scale
        }
        break
      }
      case 'shake': {
        if (p === undefined)
          break
        const now = shakeAt(p, s, seed)
        const then = shakeAt(Math.min(1, p + SHUTTER / postLen), s, seed)
        mul(L.cur, now)
        L.blurX += then.dx - now.dx
        L.blurY += then.dy - now.dy
        break
      }
      case 'rgb': {
        if (p === undefined)
          break
        L.chroma += 14 * s * (1 - p) ** 2
        mul(L.cur, { scale: 1 + 0.015 * s * (1 - p) ** 2 })
        break
      }
      case 'glitch': {
        if (p === undefined)
          break
        const g = s * (1 - p) ** 1.3
        // The pattern jumps every 45 ms, as a broken signal does.
        const step = Math.floor((p * postLen) / 45)
        L.glitch = Math.max(L.glitch, g)
        L.glitchSeed = (seed + step * 7919) % 100000
        L.chroma += 8 * g
        mul(L.cur, { dx: (hash01(seed + step) - 0.5) * 24 * g })
        break
      }
      case 'blur': {
        // A whip pan: the old shot flies out one way, the new one in after it, as one strip.
        const dir = seed % 2 ? 1 : -1
        const amount = 0.5 + 0.5 * s
        if (p !== undefined) {
          const u = 0.5 + 0.5 * easeOutCubic(p)
          L.cur.dx += dir * (1 - u) * 1000
          L.other = { ...L.other, dx: L.other.dx - dir * u * 1000 }
          L.mode = 'slide'
          L.otherIs = 'prev'
          blendFromPost = true
          L.blurX += dir * -Math.min(MAX_BLUR, ((1.5 * (1 - p) ** 2) / postLen) * SHUTTER * 1000 * amount)
        }
        else if (q !== undefined && !(blendFromPost && L.mode !== 'none')) {
          const u = 0.5 * easeInCubic(q)
          L.cur.dx += -dir * u * 1000
          L.other = { ...L.other, dx: L.other.dx + dir * (1 - u) * 1000 }
          L.mode = 'slide'
          L.otherIs = 'next'
          L.blurX += dir * -Math.min(MAX_BLUR, ((1.5 * q ** 2) / Math.max(1, preLen)) * SHUTTER * 1000 * amount)
        }
        break
      }
      case 'fade': {
        if (p === undefined || !isPost)
          break
        L.mode = 'fade'
        L.otherIs = 'prev'
        L.mix = 1 - easeInOutSine(p)
        blendFromPost = true
        break
      }
      case 'wipe': {
        if (p === undefined || !isPost)
          break
        L.mode = 'luma'
        L.otherIs = 'prev'
        L.soft = 0.16 - 0.1 * s
        // From a little before nothing to a little past everything, so it starts and ends clean.
        L.mix = -L.soft + (1 + 2 * L.soft) * easeInOutSine(p)
        blendFromPost = true
        break
      }
      case 'dip': {
        if (p !== undefined)
          L.dark = Math.max(L.dark, s * (1 - easeOutCubic(p)))
        else if (q !== undefined)
          L.dark = Math.max(L.dark, s * easeInOutSine(q))
        break
      }
      case 'leak': {
        const env = p !== undefined ? (1 - p) ** 1.6 : q !== undefined ? q * q : 0
        if (!env)
          break
        L.leak = Math.max(L.leak, 0.8 * s * env)
        L.leakSeed = seed
        L.leakAt = p !== undefined ? 0.35 + 0.65 * p : 0.35 * (q ?? 0)
        break
      }
      default:
        break
    }
  }

  for (const f of i.post ?? []) {
    const ph = phase(f, postMs, null)
    if (ph.p !== undefined)
      apply(f, ph, true)
  }
  for (const f of i.pre ?? []) {
    const ph = phase(f, null, preMs)
    if (ph.q !== undefined)
      apply(f, ph, false)
  }

  // Beat effects: the beat they're on is the last one, or the next one's lead-in.
  if (i.beat?.length && i.hits?.length && i.t !== undefined) {
    const t = i.t
    const k = lastBeat(i.hits, t)
    for (const f of i.beat) {
      const pre = (PRE[f.kind] ?? 0) * f.ms
      const postLen = Math.max(1, f.ms - pre)
      let amount = 0
      let scale = 1
      for (const j of [k, k + 1]) {
        const h = i.hits[j]
        if (!h)
          continue
        const ms = (t - h.t) * 1000
        let env = 0
        if (ms >= 0 && ms < postLen)
          env = f.kind === 'bounce' ? (1 - ms / postLen) ** 2.2 : (1 - ms / postLen) ** 2
        else if (ms < 0 && pre > 0 && -ms <= pre)
          env = (1 + ms / pre) ** 2
        if (env <= 0)
          continue
        if (f.kind === 'pulse')
          amount = Math.max(amount, 10 * f.strength * h.s * env)
        else if (f.kind === 'bounce')
          scale = Math.max(scale, 1 + 0.045 * f.strength * h.s * env)
      }
      L.chroma += amount
      L.cur.scale *= scale
      if (L.mode !== 'none')
        L.other.scale *= scale
    }
  }

  // A blend needs its other shot: without it, there is nothing to blend.
  if (L.mode !== 'none' && !(L.otherIs === 'prev' ? i.prev : i.next)) {
    if (L.mode === 'fade' || L.mode === 'luma')
      L.mode = 'none'
  }
  L.blurX = Math.max(-MAX_BLUR, Math.min(MAX_BLUR, L.blurX))
  L.blurY = Math.max(-MAX_BLUR, Math.min(MAX_BLUR, L.blurY))
  L.zoomBlur = Math.min(MAX_ZOOM_BLUR, L.zoomBlur)
  L.flash = clamp01(L.flash)
  L.dark = clamp01(L.dark)
  L.leak = clamp01(L.leak)
  L.glitch = clamp01(L.glitch)
  return L
}

/** Whether a look changes nothing: the plain picture. */
export function isPlain(L: Look): boolean {
  return L.mode === 'none' && L.cur.scale === 1 && !L.cur.dx && !L.cur.dy && !L.cur.rot && !L.blurX && !L.blurY && !L.zoomBlur
    && L.chroma < 0.05 && !L.glitch && L.flash < 0.005 && L.dark < 0.005 && L.leak < 0.005
}
