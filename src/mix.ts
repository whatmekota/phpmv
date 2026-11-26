/**
 * The clips' own sound under the music. Only what is on screen is heard:
 * the clip shown, or a split screen's panels sharing the level between
 * them; a deck that is hidden, parked before its cut, or fading out under
 * the next one is silent. Pure, so the page and the export mix alike.
 */

/** The clips' level on the page: the Clip sound setting, under the song's own volume and mute. */
export function clipLevel(clipSound: number, volume: number, muted: boolean): number {
  if (muted || !Number.isFinite(clipSound) || !Number.isFinite(volume))
    return 0
  return Math.max(0, Math.min(1, clipSound)) * Math.max(0, Math.min(1, volume))
}

/**
 * Each deck's level: the decks on screen share `level` at equal power (two
 * panels at 71% each, three at 58%), the rest are silent.
 */
export function deckGains(decks: number, shown: readonly number[], level: number): number[] {
  const out = Array.from<number>({ length: decks }).fill(0)
  const on = [...new Set(shown)].filter(i => i >= 0 && i < decks)
  if (!on.length || !(level > 0))
    return out
  const each = Math.min(1, level) / Math.sqrt(on.length)
  for (const i of on)
    out[i] = each
  return out
}
