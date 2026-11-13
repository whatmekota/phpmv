import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { cleanActions, positionAt, profileClip, runsOf, strokesOf, turningPoints } from '../src/strokes.ts'
import { strokesScript } from './helpers.ts'

const kinds = (t: { kind: string, at: number }[]) => t.map(x => `${x.kind[0]}${x.at}`).join(' ')

describe('turning points', () => {
  it('finds tops and bottoms of a plain stroke', () => {
    const a = cleanActions([{ at: 0, pos: 0 }, { at: 250, pos: 100 }, { at: 500, pos: 0 }, { at: 750, pos: 100 }, { at: 1000, pos: 0 }])
    assert.equal(kinds(turningPoints(a)), 'b0 t250 b500 t750 b1000')
  })

  it('ignores wiggles smaller than the threshold', () => {
    const a = cleanActions([{ at: 0, pos: 0 }, { at: 100, pos: 50 }, { at: 150, pos: 45 }, { at: 200, pos: 100 }, { at: 400, pos: 0 }])
    assert.equal(kinds(turningPoints(a, 8)), 'b0 t200 b400')
  })

  it('puts a turn where the stroke arrives, not where a flat stretch ends', () => {
    const a = cleanActions([{ at: 0, pos: 90 }, { at: 300, pos: 10 }, { at: 600, pos: 10 }, { at: 900, pos: 90 }])
    assert.equal(kinds(turningPoints(a)), 't0 b300 t900')
  })

  it('takes the lowest point before the first turn', () => {
    const a = cleanActions([{ at: 0, pos: 50 }, { at: 100, pos: 45 }, { at: 300, pos: 100 }, { at: 500, pos: 40 }])
    assert.equal(kinds(turningPoints(a)), 'b100 t300 b500')
  })
})

describe('strokes', () => {
  it('measures each stroke bottom to bottom', () => {
    const s = strokesOf(cleanActions(strokesScript(0, 4, 120)))
    assert.equal(s.length, 8)
    for (const x of s) {
      assert.ok(Math.abs(x.end - x.start - 0.5) < 0.002)
      assert.equal(x.amp, 100)
    }
  })

  it('leaves pauses out', () => {
    const a = [...strokesScript(0, 2, 120), ...strokesScript(6, 8, 120)]
    const s = strokesOf(cleanActions(a))
    assert.ok(s.every(x => x.end - x.start < 1))
    assert.equal(s.length, 8)
  })
})

describe('runs', () => {
  it('splits at a lasting tempo change', () => {
    const a = [...strokesScript(0, 6, 120), ...strokesScript(6.6, 12.6, 80)]
    // the second part starts 0.6 s after the last bottom: a stroke into it, so the strokes touch
    const runs = runsOf(strokesOf(cleanActions(a)))
    assert.equal(runs.length, 2)
    assert.ok(Math.abs(runs[0].period - 0.5) < 0.01)
    assert.ok(Math.abs(runs[1].period - 0.75) < 0.01)
  })

  it('lets one odd stroke through', () => {
    const a = cleanActions([...strokesScript(0, 3, 120), { at: 3400, pos: 100 }, { at: 3800, pos: 0 }, ...strokesScript(3.8, 7, 120).slice(1)])
    const runs = runsOf(strokesOf(a))
    assert.equal(runs.length, 1)
  })

  it('breaks at a still part', () => {
    const a = [...strokesScript(0, 3, 120), ...strokesScript(3, 6, 120, 45, 58), ...strokesScript(6, 9, 120)]
    const runs = runsOf(strokesOf(cleanActions(a), { minAmp: 10 }))
    assert.equal(runs.length, 2)
  })

  it('profiles a clip with chains', () => {
    const p = profileClip('c', [...strokesScript(0, 5, 120), ...strokesScript(10, 15, 100)], 20)
    assert.equal(p.duration, 20)
    assert.equal(p.runs.length, 2)
    assert.equal(p.strokes[p.chainEnd[0]].end, 5)
    assert.ok(Math.abs(p.strokes[p.chainEnd[p.chainEnd[0] + 1]].end - 15) < 0.61)
  })
})

describe('positions', () => {
  it('interpolates between points', () => {
    const a = [{ at: 0, pos: 0 }, { at: 100, pos: 100 }]
    assert.equal(positionAt(a, 50), 50)
    assert.equal(positionAt(a, -10), 0)
    assert.equal(positionAt(a, 500), 100)
  })
})
