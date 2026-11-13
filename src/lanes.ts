import type { Slot } from './cuts'
import type { Cut } from './planner'

/**
 * Which deck shows each cut.
 *
 * The player has a few decks (video elements), each playing one clip at a
 * time and following the music's clock while hidden; a cut only brings one
 * to the top. A planned cut (a "shot") goes to a deck that has had time to
 * get ready: one not shown for at least GUARD_S, so it could open, seek and
 * decode its clip unseen. In flash cuts each deck plays its own run of one
 * clip (laneRunSlots), and every beat shows another deck's: a deck that
 * shows the same run as last time is always ready, since it never stopped.
 *
 * Never the same deck twice in a row (that would be no cut); of the ready
 * ones, the one shown longest ago, which gives a steady rotation.
 */

/** How long a deck needs, hidden, to switch to another clip. */
export const GUARD_S = 0.6

/** The planned cut (no deck) starting at `t`, by index. */
function shotAt(shots: readonly Cut[], t: number): number {
  return shots.findIndex(s => s.lane === undefined && Math.abs(s.start - t) < 0.06)
}

/** Deck `lane`'s run covering time t, by index. */
function runAt(shots: readonly Cut[], lane: number, t: number): number {
  return shots.findIndex(s => s.lane === lane && s.start <= t + 1e-6 && t < s.end - 1e-6)
}

/**
 * The cuts as shown: each display slot with the deck that shows it and the
 * planned cut (or deck run) it shows, its clip position worked out from it.
 * A slot no planned cut covers stretches the cut before.
 */
export function assignLanes(display: readonly Slot[], shots: readonly Cut[], decks: number): Cut[] {
  const L = Math.max(2, decks)
  const lastEnd = Array.from<number>({ length: L }).fill(-Infinity)
  const lastShot = Array.from<number>({ length: L }).fill(-1)
  const lastUsed = Array.from<number>({ length: L }).fill(-1)
  const out: Cut[] = []
  let prev = -1
  display.forEach((slot, i) => {
    // For each deck: the shot it would show here, and whether it's ready to.
    const options: { lane: number, shot: number, ready: boolean }[] = []
    if (slot.flash) {
      for (let k = 0; k < L; k++) {
        const shot = runAt(shots, k, slot.start)
        if (shot >= 0)
          options.push({ lane: k, shot, ready: lastShot[k] === shot || slot.start - lastEnd[k] >= GUARD_S })
      }
    }
    else {
      const shot = shotAt(shots, slot.start)
      if (shot >= 0) {
        for (let k = 0; k < L; k++)
          options.push({ lane: k, shot, ready: slot.start - lastEnd[k] >= GUARD_S })
      }
    }
    const usable = options.filter(o => o.lane !== prev)
    usable.sort((a, b) => Number(b.ready) - Number(a.ready) || lastUsed[a.lane] - lastUsed[b.lane])
    const pick = usable[0]
    if (!pick) {
      // Nothing planned here: the cut before carries on.
      if (out.length)
        out[out.length - 1] = { ...out[out.length - 1], end: slot.end }
      return
    }
    const s = shots[pick.shot]
    out.push({
      start: slot.start,
      end: slot.end,
      video: s.video,
      from: s.from + (slot.start - s.start) * s.rate,
      rate: s.rate,
      bars: slot.bars,
      ratio: s.ratio,
      spm: s.spm,
      error: s.error,
      lane: pick.lane,
      shot: pick.shot,
    })
    lastEnd[pick.lane] = slot.end
    lastShot[pick.lane] = pick.shot
    lastUsed[pick.lane] = i
    prev = pick.lane
  })
  return out
}

/** Decks for cuts saved before there were decks: in turn. */
export function inTurn(cuts: readonly Cut[], decks = 3): Cut[] {
  return cuts.map((c, i) => ({ ...c, lane: i % decks, shot: i }))
}
