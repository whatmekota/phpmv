/**
 * Captions: words that flash up on a beat, PMV style. Each starts at a song
 * time and lasts a beat, until the next cut, or a few beats; it has a look,
 * a place and an entrance. Saved with the project. Pure: when each ends,
 * captions for every drop, reading them back.
 */

export interface Caption {
  id: string
  /** Song seconds. */
  at: number
  text: string
  style: 'impact' | 'outline' | 'glow'
  pos: 'center' | 'top' | 'bottom'
  /** One beat, until the next cut, or `beats` beats. */
  until: 'beat' | 'cut' | 'beats'
  beats: number
  anim: 'pop' | 'shake' | 'flash'
}

export const CAPTION_DEFAULTS: Omit<Caption, 'id' | 'at' | 'text'> = { style: 'impact', pos: 'center', until: 'beats', beats: 2, anim: 'pop' }

const oneOf = <T extends string>(x: unknown, list: readonly T[], d: T): T => (list.includes(x as T) ? (x as T) : d)

export function readCaptions(x: unknown): Caption[] {
  if (!Array.isArray(x))
    return []
  return x.filter(c => c && typeof c === 'object' && typeof c.text === 'string' && Number.isFinite(c.at) && c.at >= 0).map((c, i) => ({
    id: typeof c.id === 'string' && c.id ? c.id : `c${i}`,
    at: c.at,
    text: String(c.text).slice(0, 80),
    style: oneOf(c.style, ['impact', 'outline', 'glow'] as const, CAPTION_DEFAULTS.style),
    pos: oneOf(c.pos, ['center', 'top', 'bottom'] as const, CAPTION_DEFAULTS.pos),
    until: oneOf(c.until, ['beat', 'cut', 'beats'] as const, CAPTION_DEFAULTS.until),
    beats: Math.max(1, Math.min(32, Math.round(Number.isFinite(c.beats) ? c.beats : CAPTION_DEFAULTS.beats))),
    anim: oneOf(c.anim, ['pop', 'shake', 'flash'] as const, CAPTION_DEFAULTS.anim),
  })).sort((a, b) => a.at - b.at)
}

/** The first index of a sorted list at or after t. */
function from(list: readonly number[], t: number): number {
  let lo = 0
  let hi = list.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (list[mid] < t - 1e-6)
      lo = mid + 1
    else
      hi = mid
  }
  return lo
}

/** When a caption goes: song seconds. `beats` and `cutStarts` ascending; without beats, half a second a beat. */
export function captionEnd(c: Caption, beats: readonly number[], cutStarts: readonly number[]): number {
  if (c.until === 'cut') {
    const i = from(cutStarts, c.at + 0.05)
    return i < cutStarts.length ? cutStarts[i] : c.at + 2
  }
  const n = c.until === 'beat' ? 1 : c.beats
  const i = from(beats, c.at - 0.05)
  if (i + n < beats.length)
    return beats[i + n]
  return c.at + n * 0.5
}

/** The beat nearest t (or t itself without beats). */
export function nearestBeat(beats: readonly number[], t: number): number {
  const i = from(beats, t)
  const a = beats[i - 1]
  const b = beats[i]
  if (a === undefined)
    return b ?? t
  if (b === undefined)
    return a
  return t - a < b - t ? a : b
}

/** The captions without `id` if its text is empty: a caption left blank goes when its editor closes. */
export function dropIfEmpty(list: readonly Caption[], id: string | null): Caption[] {
  return list.filter(c => c.id !== id || c.text.trim() !== '')
}

/** A caption on every drop that doesn't have one yet (within half a second). */
export function captionsOnDrops(drops: readonly number[], existing: readonly Caption[], text: string, idFor: (i: number) => string): Caption[] {
  const add = drops.filter(d => !existing.some(c => Math.abs(c.at - d) < 0.5)).map((d, i) => ({ ...CAPTION_DEFAULTS, id: idFor(i), at: d, text, until: 'beats' as const, beats: 4 }))
  return [...existing, ...add].sort((a, b) => a.at - b.at)
}
