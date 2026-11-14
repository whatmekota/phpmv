import type { Slot } from './cuts'
import type { Cut } from './planner'
import { integral } from './ramps'

/**
 * Which deck shows each cut.
 *
 * The player has a few decks (video elements), each playing one clip at a
 * time and following the music's clock while hidden; a cut only brings one
 * (or, split screen, a few side by side) to the top. A planned cut (a
 * "shot") goes to a deck that has had time to get ready: one not shown for
 * at least GUARD_S, so it could open, seek and decode its clip unseen. In
 * flash cuts each deck plays its own run of one clip (laneRunSlots), and
 * every beat shows another deck's: a deck that shows the same run as last
 * time is always ready, since it never stopped.
 *
 * Never a deck that was on screen in the cut before (that would be no cut);
 * of the ready ones, the one shown longest ago, which gives a steady
 * rotation.
 */

/** How long a deck needs, hidden, to switch to another clip. */
export const GUARD_S = 0.6
/** Decks the player has. */
export const MAX_DECKS = 8

/** The planned cut (no deck) starting at `t` (that panel), by index. */
function shotAt(shots: readonly Cut[], t: number, panel?: number): number {
  return shots.findIndex(s => s.lane === undefined && s.panel === panel && Math.abs(s.start - t) < 0.06)
}

/** Deck `lane`'s run covering time t, by index. */
function runAt(shots: readonly Cut[], lane: number, t: number): number {
  return shots.findIndex(s => s.lane === lane && s.start <= t + 1e-6 && t < s.end - 1e-6)
}

/** How many decks a plan needs: the rules' count, and two sets of panels for split screen. */
export function decksFor(display: readonly Slot[], decks: number): number {
  const panels = display.reduce((m, s) => Math.max(m, s.panels ?? 1), 1)
  return Math.min(MAX_DECKS, Math.max(2, decks, panels > 1 ? 2 * panels : 0))
}

/**
 * The cuts as shown: each display slot with the deck that shows it and the
 * planned cut (or deck run) it shows, its clip position worked out from it
 * (ramp included). A slot no planned cut covers stretches the cut before.
 */
export function assignLanes(display: readonly Slot[], shots: readonly Cut[], decks: number): Cut[] {
  const L = decksFor(display, decks)
  const lastEnd = Array.from<number>({ length: L }).fill(-Infinity)
  const lastShot = Array.from<number>({ length: L }).fill(-1)
  const lastUsed = Array.from<number>({ length: L }).fill(-1)
  const out: Cut[] = []
  let prev = new Set<number>()
  for (let i = 0; i < display.length;) {
    // A group: one slot, or the panels of a split screen (same start).
    const n = display[i].panels ?? 1
    const group = display.slice(i, i + n)
    const used = new Set<number>()
    const picks: { slot: Slot, lane: number, shot: number }[] = []
    for (const slot of group) {
      const options: { lane: number, shot: number, ready: boolean }[] = []
      if (slot.flash) {
        for (let k = 0; k < L; k++) {
          const shot = runAt(shots, k, slot.start)
          if (shot >= 0)
            options.push({ lane: k, shot, ready: lastShot[k] === shot || slot.start - lastEnd[k] >= GUARD_S })
        }
      }
      else {
        const shot = shotAt(shots, slot.start, slot.panel)
        if (shot >= 0) {
          for (let k = 0; k < L; k++)
            options.push({ lane: k, shot, ready: slot.start - lastEnd[k] >= GUARD_S })
        }
      }
      const usable = options.filter(o => !prev.has(o.lane) && !used.has(o.lane))
      usable.sort((a, b) => Number(b.ready) - Number(a.ready) || lastUsed[a.lane] - lastUsed[b.lane])
      if (usable[0]) {
        picks.push({ slot, lane: usable[0].lane, shot: usable[0].shot })
        used.add(usable[0].lane)
      }
    }
    if (!picks.length) {
      // Nothing planned here: the cut before carries on.
      const end = group[group.length - 1].end
      for (let k = out.length - 1; k >= 0 && out[k].start === out[out.length - 1].start; k--)
        out[k] = { ...out[k], end }
    }
    for (const { slot, lane, shot } of picks) {
      const s = shots[shot]
      out.push({
        start: slot.start,
        end: slot.end,
        video: s.video,
        from: s.from + s.rate * integral(s.ramp, s.start, slot.start),
        rate: s.rate,
        bars: slot.bars,
        ratio: s.ratio,
        spm: s.spm,
        error: s.error,
        lane,
        shot,
        ...(slot.why ? { why: slot.why } : {}),
        ...(slot.onStroke ? { onStroke: true } : {}),
        ...(s.again ? { again: true } : {}),
        ...(s.ramp ? { ramp: s.ramp } : {}),
        ...(picks.length > 1 ? { panel: slot.panel, panels: picks.length } : {}),
        ...(s.intensity !== undefined ? { intensity: s.intensity } : {}),
      })
      lastEnd[lane] = slot.end
      lastShot[lane] = shot
      lastUsed[lane] = i
    }
    if (picks.length) {
      prev = used
      // Panels that got no clip: the ones that did share the frame.
      if (picks.length < n && picks.length > 1) {
        let p = 0
        for (let k = out.length - picks.length; k < out.length; k++)
          out[k] = { ...out[k], panel: p++, panels: picks.length }
      }
    }
    i += n
  }
  return out
}

/** Decks for cuts saved before there were decks: in turn. */
export function inTurn(cuts: readonly Cut[], decks = 3): Cut[] {
  return cuts.map((c, i) => ({ ...c, lane: i % decks, shot: i }))
}
