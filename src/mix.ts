/**
 * The clips' own sound under the music. Only what is on screen is heard:
 * the clip shown, or a split screen's panels sharing the level between
 * them; a deck that is hidden, parked before its cut, or fading out under
 * the next one is silent. Pure, so the page and the export mix alike.
 */

/** The loudest a volume goes, the Clip sound setting's and a clip's own: 200%, past what the clip itself has. */
export const MAX_CLIP = 2
/** The loudest a deck is ever played at, all of it together (Clip sound, the clip's own volume, evening out): +18 dB. */
export const MAX_DECK_GAIN = 8

const within = (x: number, max: number) => Math.max(0, Math.min(max, x))

/** The clips' level on the page: the Clip sound setting (up to 200%), under the song's own volume and mute. */
export function clipLevel(clipSound: number, volume: number, muted: boolean): number {
  if (muted || !Number.isFinite(clipSound) || !Number.isFinite(volume))
    return 0
  return within(clipSound, MAX_CLIP) * within(volume, 1)
}

/**
 * Each deck's level: the decks on screen share `level` at equal power (two
 * panels at 71% each, three at 58%), the rest are silent. `own`: each
 * deck's clip's own level (its volume, 0 when it is muted, times what
 * evening out gives it), 1 when left out. Over 1 takes a gain stage
 * (bus.ts): a media element's own volume stops at 1.
 */
export function deckGains(decks: number, shown: readonly number[], level: number, own?: readonly number[]): number[] {
  const out = Array.from<number>({ length: decks }).fill(0)
  const on = [...new Set(shown)].filter(i => i >= 0 && i < decks)
  if (!on.length || !(level > 0))
    return out
  const each = within(level, MAX_CLIP) / Math.sqrt(on.length)
  for (const i of on) {
    const k = own?.[i]
    out[i] = Math.min(MAX_DECK_GAIN, each * (typeof k === 'number' && Number.isFinite(k) ? within(k, MAX_DECK_GAIN) : 1))
  }
  return out
}

/** A clip's own level, kept for every PMV by its video's fingerprint. */
export interface ClipLevel {
  /** Its volume, 0–2 (up to 200%), kept while muted so unmuting brings it back. */
  level: number
  muted?: boolean
  /** Its title when set, for the list of them. */
  title?: string
}

/** What a clip is heard at: its volume, or 0 muted; 1 for a clip never set. */
export const heardAt = (c: ClipLevel | undefined): number => (!c ? 1 : c.muted ? 0 : c.level)

/** Clip levels as stored: anything unreadable left out, and a clip back at 100% and unmuted too (that's the default). */
export function readClipLevels(x: unknown): Record<string, ClipLevel> {
  const out: Record<string, ClipLevel> = {}
  if (!x || typeof x !== 'object' || Array.isArray(x))
    return out
  for (const [k, v] of Object.entries(x as Record<string, unknown>)) {
    const o = v && typeof v === 'object' ? v as Record<string, unknown> : null
    const level = typeof o?.level === 'number' && Number.isFinite(o.level) ? Math.round(within(o.level, MAX_CLIP) * 100) / 100 : Number.NaN
    const muted = o?.muted === true
    if (k && level >= 0 && (level !== 1 || muted))
      out[k] = { level, ...(muted ? { muted } : {}), ...(typeof o?.title === 'string' ? { title: o.title } : {}) }
  }
  return out
}
