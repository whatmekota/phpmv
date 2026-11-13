import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { placeCuts } from '../src/cuts.ts'
import { analysisFromScript, chooseBeats } from '../src/scriptBeats.ts'
import { analysis, strokesScript } from './helpers.ts'

describe('beats from a script', () => {
  it('reads a steady PMV script as its beats', () => {
    const a = analysisFromScript(strokesScript(0, 60, 128), 60)!
    assert.ok(Math.abs(a.bpm - 128) < 1)
    assert.ok(Math.abs(a.beats[0]) < 0.01)
    assert.ok(a.beats.length >= 125)
    assert.deepEqual(a.barPos.slice(0, 6), [0, 1, 2, 3, 0, 1])
    assert.ok(a.confidence > 0.8)
    assert.deepEqual(a.gaps, [])
  })

  it('brings double-time strokes back to the beat', () => {
    const a = analysisFromScript(strokesScript(0, 30, 260), 30)!
    assert.ok(Math.abs(a.bpm - 130) < 2, `${a.bpm}`)
  })

  it('brings half-time strokes up to the beat', () => {
    const a = analysisFromScript(strokesScript(0, 60, 45), 60)!
    assert.ok(Math.abs(a.bpm - 90) < 2, `${a.bpm}`)
  })

  it('marks a pause as a gap and starts the bar count again after it', () => {
    const script = [...strokesScript(0, 20, 120), ...strokesScript(30, 50, 120)]
    const a = analysisFromScript(script, 55)!
    assert.ok(a.gaps.some(g => g.start <= 20.1 && g.end >= 29.9), JSON.stringify(a.gaps))
    const i = a.beats.findIndex(t => t >= 29.9)
    assert.equal(a.barPos[i], 0)
    assert.ok(a.gaps.some(g => g.end === 55))
  })

  it('follows a tempo change', () => {
    const script = [...strokesScript(0, 20, 100), ...strokesScript(20, 40, 150).slice(1)]
    const a = analysisFromScript(script, 40)!
    const early = a.beats.filter(t => t < 19)
    const late = a.beats.filter(t => t > 21)
    assert.ok(Math.abs((early[1] - early[0]) - 0.6) < 0.01)
    assert.ok(Math.abs((late[1] - late[0]) - 0.4) < 0.01)
  })

  it('keeps counting bars through a tempo change that runs straight on', () => {
    // 10 strokes at 100, then faster: the bar in progress isn't cut short.
    const script = [...strokesScript(0, 5.4, 100), ...strokesScript(5.4, 20, 150).slice(1)]
    const a = analysisFromScript(script, 20)!
    for (let i = 1; i < a.barPos.length; i++)
      assert.equal(a.barPos[i], (a.barPos[i - 1] + 1) % 4)
  })

  it('makes louder for faster, deeper strokes', () => {
    const script = [...strokesScript(0, 20, 120, 30, 60), ...strokesScript(20, 40, 120).slice(1)]
    const a = analysisFromScript(script, 40)!
    assert.ok(a.energy[60] > a.energy[10])
  })

  it('cuts on it like on music', () => {
    const a = analysisFromScript(strokesScript(0, 64, 120), 64)!
    const slots = placeCuts(a)
    assert.ok(slots.length >= 8)
    assert.equal(slots[slots.length - 1].end, 64)
  })

  it('has nothing to say about a near-empty script', () => {
    assert.equal(analysisFromScript(strokesScript(0, 2, 120), 10), null)
  })
})

describe('choosing beats for a re-video', () => {
  const clear = analysis(30, 120)
  const murky = analysis(30, 120, () => -12, { confidence: 0.1 })
  const script = analysisFromScript(strokesScript(0, 30, 120), 30)

  it('takes the soundtrack when its beats are clear', () => {
    assert.equal(chooseBeats(clear, script, 'auto')!.from, 'audio')
  })

  it('takes the script when the soundtrack is murky or missing', () => {
    assert.equal(chooseBeats(murky, script, 'auto')!.from, 'script')
    assert.equal(chooseBeats(null, script, 'auto')!.from, 'script')
  })

  it('does as told, falling back when it must', () => {
    assert.equal(chooseBeats(clear, script, 'script')!.from, 'script')
    assert.equal(chooseBeats(null, script, 'audio')!.from, 'script')
    assert.equal(chooseBeats(null, null, 'auto'), null)
  })
})
