import type { Slot } from '../src/cuts.ts'
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { fitHeld, fitStroke, nudge } from '../src/fit.ts'
import { cleanActions, firstStrokeFrom, profileClip, strokesOf } from '../src/strokes.ts'
import { targetsFor } from '../src/targets.ts'
import { strokesScript } from './helpers.ts'

/** One bar of 120 bpm from 10 s. */
const bar: Slot = { start: 10, end: 12, beats: [10, 10.5, 11, 11.5], beatPeriod: 0.5, energy: 0.6, inGap: false, bars: 1 }
const fitOpts = { maxNudge: 0.15 }

const clipAt = (spm: number, id = 'c') => profileClip(id, strokesScript(0, 60, spm), 62)

/** The best option for a clip starting on its stroke nearest 20 s. */
function best(spm: number, slot = bar) {
  const clip = clipAt(spm)
  const j = firstStrokeFrom(clip.strokes, 20)
  const [target] = targetsFor([slot], null)
  const fits = target.options.map((o, k) => fitStroke(clip, j, slot, o, k, fitOpts)).filter(f => !!f)
  return fits.sort((a, b) => a.cost - b.cost)[0]
}

describe('targets', () => {
  it('offers one stroke a beat, half time and (for slow beats) double time', () => {
    const [t] = targetsFor([bar], null)
    assert.deepEqual(t.options[0].times, [10, 10.5, 11, 11.5])
    assert.deepEqual(t.options[1].times, [10, 11])
    // 120 bpm doubled would be 240 strokes a minute on screen: not offered.
    assert.equal(t.options.length, 2)
    const slow = { ...bar, end: 12.4, beatPeriod: 0.6, beats: [10, 10.6, 11.2, 11.8] }
    const [s] = targetsFor([slow], null)
    assert.equal(s.options.length, 3)
    assert.deepEqual(s.options[2].times.slice(0, 3), [10, 10.3, 10.6])
  })

  it('takes the device strokes as targets when there is a reference', () => {
    const ref = strokesOf(cleanActions(strokesScript(0, 30, 100)))
    const [t] = targetsFor([bar], ref)
    assert.equal(t.options[0].times[0], 10.2)
    assert.ok(Math.abs(t.options[0].period - 0.6) < 0.01)
  })

  it('has no target in a gap', () => {
    assert.equal(targetsFor([{ ...bar, inGap: true }], null)[0].options.length, 0)
  })
})

describe('fitting a clip to a cut', () => {
  it('plays a clip at the tempo as it is, bottoms on the beats', () => {
    const f = best(120)
    assert.equal(f.rate, 1)
    assert.equal(f.option, 0)
    assert.ok(f.error < 0.01)
    assert.ok(Math.abs(f.from - 20) < 0.01)
  })

  it('nudges a clip a little off the tempo onto it', () => {
    const f = best(110)
    assert.ok(Math.abs(f.rate - 120 / 110) < 0.01, `${f.rate}`)
    assert.ok(f.error < 0.02)
    assert.ok(Math.abs(f.spm - 120) < 1)
  })

  it('takes a half-tempo clip as a stroke every two beats', () => {
    const f = best(60)
    assert.equal(f.ratio, 0.5)
    assert.equal(f.rate, 1)
  })

  it('costs more the further off the tempo', () => {
    assert.ok(best(120).cost < best(108).cost)
    assert.ok(best(108).cost < best(90).cost)
  })

  it('never nudges past the range', () => {
    const f = best(90)
    assert.ok(f.rate <= 1.15 + 1e-9 && f.rate >= 0.85 - 1e-9)
    assert.ok(nudge(2, 0.15).misfit > 0.5)
  })

  it('starts early by the lead so a stroke bottoms out on the first target', () => {
    const clip = clipAt(100)
    const ref = strokesOf(cleanActions(strokesScript(0, 30, 100)))
    const [t] = targetsFor([bar], ref)
    const j = firstStrokeFrom(clip.strokes, 20)
    const f = fitStroke(clip, j, bar, t.options[0], 0, fitOpts)!
    assert.ok(Math.abs(f.rate - 1) < 1e-6)
    // first device bottom at 10.2: the clip's bottom (at 20.4) shows then
    assert.ok(Math.abs(f.from + 0.2 - clip.strokes[j].start) < 1e-6)
  })

  it('will not run past the end of the clip', () => {
    const clip = clipAt(120)
    const j = firstStrokeFrom(clip.strokes, 59.5)
    const [t] = targetsFor([bar], null)
    assert.equal(fitStroke(clip, j, bar, t.options[0], 0, fitOpts), null)
  })

  it('prefers action all through the cut', () => {
    const clip = profileClip('c', [...strokesScript(0, 20.5, 120), ...strokesScript(30, 60, 120)], 62)
    const [t] = targetsFor([{ ...bar, end: 14, beats: [10, 10.5, 11, 11.5, 12, 12.5, 13, 13.5] }], null)
    const slot = { ...bar, end: 14 }
    const late = fitStroke(clip, firstStrokeFrom(clip.strokes, 19.5), slot, t.options[0], 0, fitOpts)
    const full = fitStroke(clip, firstStrokeFrom(clip.strokes, 40), slot, t.options[0], 0, fitOpts)
    assert.ok(!late || late.cost > full!.cost)
  })

  it('prefers slower action for a held shot', () => {
    const held: Slot = { start: 0, end: 6, beats: [], beatPeriod: 0, energy: 0.2, inGap: true, bars: 0 }
    const slow = profileClip('s', strokesScript(0, 60, 50), 62)
    const fast = profileClip('f', strokesScript(0, 60, 160), 62)
    assert.ok(fitHeld(slow, 3, held)!.cost < fitHeld(fast, 3, held)!.cost)
  })
})
