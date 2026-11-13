import type { Slot } from '../src/cuts.ts'
import type { Cut } from '../src/planner.ts'
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { captionEnd, captionsOnDrops, nearestBeat, readCaptions } from '../src/captions.ts'
import { panelsFor, placeCuts, splitSlots } from '../src/cuts.ts'
import { assignLanes } from '../src/lanes.ts'
import { plan } from '../src/planner.ts'
import { buildUps, clipRamp, integral, rampAt, speedRamp, unwarp } from '../src/ramps.ts'
import { PRESETS } from '../src/rules.ts'
import { sourceTimeAt } from '../src/schedule.ts'
import { profileClip } from '../src/strokes.ts'
import { addPref, colorCost, intensityTargets, isBanned, matchCost, prefCost, tasteSlack } from '../src/taste.ts'
import { targetsFor } from '../src/targets.ts'
import { analysis, strokesScript } from './helpers.ts'

const slot = (start: number, end: number, over: Partial<Slot> = {}): Slot => ({ start, end, beats: [], beatPeriod: 0.5, energy: 0.5, inGap: false, bars: 1, ...over })

describe('speed ramps', () => {
  const facts = { drops: [40], breakdowns: [{ start: 30, end: 40 }] }

  it('goes half speed into the drop (a beat, two when strong) and snaps back on it', () => {
    const subtle = speedRamp(facts, () => 0.5, 'subtle')
    assert.equal(rampAt(subtle, 39.8), 0.5)
    assert.equal(rampAt(subtle, 39.3), 1)
    assert.equal(rampAt(subtle, 40.01), 1)
    const strong = speedRamp(facts, () => 0.5, 'strong')
    assert.equal(rampAt(strong, 39.3), 0.5)
    assert.deepEqual(speedRamp(facts, () => 0.5, 'off'), [])
  })

  it('leans the build-up a little faster, within the nudge', () => {
    const ups = buildUps(facts, () => 0.5, 'subtle', 0.15)
    assert.equal(ups.length, 1)
    assert.ok(ups[0].start >= 30 && Math.abs(ups[0].end - 39.5) < 1e-9)
    assert.ok(Math.abs(ups[0].lean - 1.075) < 1e-9)
    assert.ok(Math.abs(buildUps(facts, () => 0.5, 'strong', 0.15)[0].lean - 1.15) < 1e-9)
  })

  it('integrates, and unwarps back', () => {
    const ramp = speedRamp(facts, () => 0.5, 'strong')
    assert.equal(integral(undefined, 2, 5), 3)
    assert.ok(Math.abs(integral(ramp, 38, 40) - 1.5) < 0.01)
    assert.ok(Math.abs(unwarp(ramp, 35, integral(ramp, 35, 40.5)) - 40.5) < 1e-6)
    assert.equal(clipRamp(ramp, 0, 10), undefined)
  })

  it('keeps the strokes on the beat through a ramp: every beat, then every other at half speed', () => {
    // 120 bpm, a drop at 16 s: the cut into it is ramped.
    const a = analysis(24, 120, t => (t < 16 ? -20 : -6))
    const slots = placeCuts(a, PRESETS.normal)
    const g = speedRamp({ drops: [16] }, () => 0.5, 'strong')
    for (const s of slots)
      s.ramp = clipRamp(g, s.start, s.end)
    const clips = ['c', 'd'].map(id => profileClip(id, strokesScript(0, 300, 120), 302))
    const cuts = plan({ slots, targets: targetsFor(slots, null), clips, seed: 1, fit: { maxNudge: 0.15 } })
    const ramped = cuts.find(c => c.ramp && Math.abs(c.end - 16) < 0.01)!
    assert.ok(ramped, 'the cut into the drop has a ramp')
    assert.ok(ramped.error < 0.05, `error ${ramped.error}`)
    // Its bottoms are every 0.5 s of the clip: at full speed on every beat, then at 15 (half speed after).
    const beats = []
    for (let t = ramped.start; t <= 15 + 1e-9; t += 0.5)
      beats.push(t)
    for (const t of beats) {
      const s = sourceTimeAt(ramped, t)
      const off = Math.abs(s / 0.5 - Math.round(s / 0.5)) * 0.5
      assert.ok(off < 0.03, `at ${t} the clip is ${off.toFixed(3)} s off a bottom`)
    }
    // At half speed, half a stroke a beat: at 15.5 it's mid-stroke, at 16 (the drop) a bottom again.
    const at16 = sourceTimeAt(ramped, 16 - 1e-9)
    assert.ok(Math.abs(at16 / 0.5 - Math.round(at16 / 0.5)) * 0.5 < 0.03)
  })
})

describe('taste', () => {
  it('scores how a cut joins: top into top, the same way', () => {
    assert.equal(matchCost({ pos: 90, dir: 1 }, { pos: 90, dir: 1 }), 0)
    assert.ok(matchCost({ pos: 90, dir: 1 }, { pos: 10, dir: -1 }) > 1.2)
    assert.equal(colorCost([10, 10, 10], [10, 10, 10]), 0)
    assert.ok(colorCost([0, 0, 0], [255, 255, 255]) > 0.9)
    assert.equal(colorCost(null, [1, 2, 3]), 0)
  })

  it('wants calm in breakdowns, the hardest on drops, rising through the build-up', () => {
    const slots = [slot(0, 4, { inGap: true, energy: 0.3 }), slot(4, 8, { energy: 0.3 }), slot(8, 12, { energy: 0.3 }), slot(12, 14, { energy: 0.6 })]
    const w = intensityTargets(slots, { drops: [12] }, 0.5)
    assert.ok(w[0] <= 0.25)
    assert.ok(w[2] > w[1])
    assert.ok(w[3] >= 0.95)
  })

  it('lets taste trade next to no beat fit up to the middle', () => {
    assert.ok(tasteSlack(0.5) <= 0.05 + 1e-9)
    assert.ok(tasteSlack(1) > tasteSlack(0.5))
    assert.equal(tasteSlack(0), 0)
  })

  it('keeps likes and bans by piece, merging overlaps', () => {
    const bans = addPref(addPref([], { key: 'v', from: 10, to: 14 }), { key: 'v', from: 13, to: 18 })
    assert.deepEqual(bans, [{ key: 'v', from: 10, to: 18 }])
    const prefs = { likes: [{ key: 'w', from: 30, to: 34 }], bans }
    assert.ok(isBanned(prefs, 'v', 17, 20))
    assert.ok(!isBanned(prefs, 'v', 19, 22))
    assert.equal(prefCost(prefs, 'w', 40, 44), -0.6)
    assert.equal(prefCost(prefs, 'w', 100, 104), -0.3)
    assert.equal(prefCost(prefs, 'x', 30, 34), 0)
  })
})

describe('planning with taste', () => {
  const a = analysis(64, 120, t => (t < 32 ? -26 : -6))
  const slots = placeCuts(a, PRESETS.normal)
  const targets = targetsFor(slots, null)
  const pool = ['a', 'b', 'c', 'd', 'e', 'f'].map(id => profileClip(id, strokesScript(0, 240, 120), 242))

  it('never uses a banned piece', () => {
    const prefs = { likes: [], bans: [{ key: 'a', from: 0, to: 242 }, { key: 'b', from: 0, to: 120 }] }
    const cuts = plan({ slots, targets, clips: pool, seed: 3, fit: { maxNudge: 0.15 }, prefs })
    assert.ok(!cuts.some(c => c.video === 'a'))
    assert.ok(cuts.filter(c => c.video === 'b').every(c => c.from >= 120))
  })

  it('brings a liked video up more', () => {
    const count = (likes: { key: string, from: number, to: number }[]) => plan({ slots, targets, clips: pool, seed: 3, fit: { maxNudge: 0.15 }, prefs: { likes, bans: [] }, tasteSlack: 0.5 }).filter(c => c.video === 'c').length
    assert.ok(count([{ key: 'c', from: 0, to: 240 }]) > count([]))
  })

  it('takes deeper, faster clips for the loud part when intensity follows', () => {
    const soft = ['s1', 's2', 's3'].map(id => profileClip(id, strokesScript(0, 240, 120, 35, 65), 242))
    const hard = ['h1', 'h2', 'h3'].map(id => profileClip(id, strokesScript(0, 240, 120, 0, 100), 242))
    const want = intensityTargets(slots, { drops: [] }, 0.5)
    const s2 = slots.map((s, i) => ({ ...s, want: want[i] }))
    const cuts = plan({ slots: s2, targets, clips: [...soft, ...hard], seed: 2, fit: { maxNudge: 0.15, intensity: { weight: 1, lo: Math.log(150), hi: Math.log(450) } }, tasteSlack: 0.3 })
    const loud = cuts.filter(c => c.start >= 34)
    assert.ok(loud.filter(c => c.video.startsWith('h')).length > loud.length / 2)
    assert.ok(cuts.every(c => c.intensity === undefined || (c.intensity >= 0 && c.intensity <= 1)))
  })
})

describe('split screen', () => {
  it('picks how many side by side from the pool', () => {
    assert.equal(panelsFor('auto', 6, 10), 3)
    assert.equal(panelsFor('auto', 2, 10), 0)
    assert.equal(panelsFor('auto', 2, 4), 2)
    assert.equal(panelsFor('3', 2, 10), 2)
    assert.equal(panelsFor('off', 9, 9), 0)
  })

  it('splits cuts into panels, the decks all different and new each cut', () => {
    const display = splitSlots([slot(0, 2), slot(2, 4), slot(4, 6)], 3, false, 0.6)
    assert.equal(display.length, 9)
    const shots: Cut[] = display.map((s, i) => ({ start: s.start, end: s.end, video: `v${i}`, from: 0, rate: 1, bars: 1, ratio: 1, spm: 0, error: 0, panel: s.panel, panels: s.panels }))
    const cuts = assignLanes(display, shots, 3)
    assert.equal(cuts.length, 9)
    for (let g = 0; g < 3; g++) {
      const group = cuts.slice(g * 3, g * 3 + 3)
      assert.equal(new Set(group.map(c => c.lane)).size, 3)
      assert.deepEqual(group.map(c => c.panel), [0, 1, 2])
      if (g > 0) {
        const before = new Set(cuts.slice(g * 3 - 3, g * 3).map(c => c.lane))
        assert.ok(group.every(c => !before.has(c.lane!)))
      }
    }
  })

  it('wants portrait clips in panels, when there are some, each its own video', () => {
    const display = splitSlots(placeCuts(analysis(32, 120), PRESETS.normal), 2, false, 0.6)
    const tall = ['p1', 'p2', 'p3', 'p4'].map(id => ({ ...profileClip(id, strokesScript(0, 240, 120), 242), portrait: true }))
    const wide = ['w1', 'w2'].map(id => profileClip(id, strokesScript(0, 240, 120), 242))
    const cuts = plan({ slots: display, targets: targetsFor(display, null), clips: [...tall, ...wide], seed: 1, fit: { maxNudge: 0.15 }, repeatAfter: 3 })
    assert.ok(cuts.every(c => c.video.startsWith('p')))
    for (let i = 0; i + 1 < cuts.length; i += 2)
      assert.notEqual(cuts[i].video, cuts[i + 1].video)
  })
})

describe('captions', () => {
  const beats = [0, 0.5, 1, 1.5, 2, 2.5, 3]
  const cap = { id: 'x', at: 1, text: 'GO', style: 'impact', pos: 'center', until: 'beats', beats: 2, anim: 'pop' } as const

  it('ends after its beats, at the next cut, or after one beat', () => {
    assert.equal(captionEnd(cap, beats, [0, 2.5]), 2)
    assert.equal(captionEnd({ ...cap, until: 'beat' }, beats, []), 1.5)
    assert.equal(captionEnd({ ...cap, until: 'cut' }, beats, [0, 2.5]), 2.5)
  })

  it('goes on every drop once, on the nearest beat', () => {
    const one = captionsOnDrops([10, 20], [{ ...cap, at: 20.2 }], 'DROP', i => `d${i}`)
    assert.deepEqual(one.map(c => c.at), [10, 20.2])
    assert.equal(nearestBeat(beats, 1.3), 1.5)
    assert.equal(nearestBeat([], 1.3), 1.3)
  })

  it('reads back what it can', () => {
    const r = readCaptions([{ at: 2, text: 'A', style: 'nope', beats: 99 }, { at: -1, text: 'B' }, 'x'])
    assert.equal(r.length, 1)
    assert.equal(r[0].style, 'impact')
    assert.equal(r[0].beats, 32)
  })
})
