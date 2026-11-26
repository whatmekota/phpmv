import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { strokeVariation, varyActions } from '../src/vary.ts'

/** Strokes at 120 a minute: a bottom every 500 ms, the top halfway. */
function plan(n: number, depth = 90) {
  const strokes = Array.from({ length: n }, (_, i) => ({ at: i * 500, top: i * 500 + 250, end: (i + 1) * 500 }))
  const actions = strokes.flatMap(s => [{ at: s.at, pos: 5 }, { at: s.top, pos: 5 + depth }]).concat({ at: n * 500, pos: 5 })
  return { strokes, actions }
}

describe('variation in the music strokes', () => {
  it('changes nothing at 0', () => {
    const { strokes, actions } = plan(16)
    assert.deepEqual(varyActions(actions, strokes, 0, 400, 3), actions)
    assert.deepEqual(strokeVariation(5, 0, true), { times: 1, depth: 1 })
  })

  it('doubles some strokes in pairs and shortens others, the bottoms kept', () => {
    const { strokes, actions } = plan(64)
    const out = varyActions(actions, strokes, 1, 600, 3)
    // Doubled: more actions, each extra bottom halfway between two of the plan's.
    assert.ok(out.length > actions.length)
    for (const s of strokes)
      assert.ok(out.some(a => a.at === s.at && a.pos === 5), `bottom at ${s.at} kept`)
    // Short strokes: some tops come up shallower.
    assert.ok(out.some(a => a.pos > 5 && a.pos < 95))
    // The same seed, the same strokes.
    assert.deepEqual(varyActions(actions, strokes, 1, 600, 3), out)
    // Pairs: a doubled stroke's partner is doubled too.
    const doubled = (i: number) => out.some(a => a.at === strokes[i].at + 125)
    for (let i = 0; i < 64; i += 2)
      assert.equal(doubled(i), doubled(i + 1))
  })

  it('never doubles past the speed ceiling', () => {
    const { strokes, actions } = plan(64)
    // 90 positions in 125 ms is over a 150/min ceiling (0.5 a ms): only short strokes.
    const out = varyActions(actions, strokes, 1, 150, 3)
    assert.equal(out.length, actions.length)
  })
})
