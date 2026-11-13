import type { Slot } from '../src/cuts.ts'
import type { Cut } from '../src/planner.ts'
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { laneRunSlots, placeCuts } from '../src/cuts.ts'
import { assignLanes, GUARD_S } from '../src/lanes.ts'
import { plan } from '../src/planner.ts'
import { PRESETS, presetOf, readRules, sameRules } from '../src/rules.ts'
import { analysisFromScript, beatStrokes } from '../src/scriptBeats.ts'
import { profileClip } from '../src/strokes.ts'
import { targetsFor } from '../src/targets.ts'
import { analysis, strokesScript } from './helpers.ts'

/**
 * A hardstyle PMV's script: kicks stroked on every beat at 150 a minute, a
 * breakdown with no strokes, a slow build, then the drop slams back in.
 */
function hardstyle() {
  return [
    ...strokesScript(0, 20, 150), // kicks
    ...strokesScript(30, 36, 60), // build after a 10 s breakdown
    ...strokesScript(36.5, 56.5, 150), // the drop
  ]
}
const DROP_AT = 36.5

/**
 * Choppy: a full stroke on the kick (20 → 82) and a half-depth flick that
 * bottoms out mid-range (82 → 51 → 82) in between, 240 strokes a minute.
 */
function alternating(seconds: number) {
  const out: { at: number, pos: number }[] = []
  const q = 0.125 // a quarter of a big stroke's cycle
  for (let t = 0, i = 0; t < seconds; t += 4 * q, i++) {
    out.push({ at: Math.round(t * 1000), pos: 20 }) // the kick
    out.push({ at: Math.round((t + q) * 1000), pos: 82 })
    out.push({ at: Math.round((t + 2 * q) * 1000), pos: 51 }) // the off-beat flick
    out.push({ at: Math.round((t + 3 * q) * 1000), pos: 82 })
  }
  return out
}

describe('rules and presets', () => {
  it('reads each preset back as itself', () => {
    for (const [id, r] of Object.entries(PRESETS))
      assert.equal(presetOf(readRules(JSON.parse(JSON.stringify(r)))), id)
  })

  it('becomes Custom when any value changes', () => {
    assert.equal(presetOf({ ...PRESETS.normal, nudge: 0.1 }), 'custom')
    assert.equal(presetOf({ ...PRESETS.beat, decks: 4 }), 'custom')
    assert.equal(presetOf({ ...PRESETS.kick, drops: false }), 'custom')
  })

  it('holds values to their ranges, and missing ones to the base', () => {
    const r = readRules({ minCutS: 0.05, nudge: 3, decks: 9, minBeats: 8, maxBeats: 2, calmBelow: 0.9, intenseFrom: 0.2, snap: 'nope' }, PRESETS.calm)
    assert.equal(r.minCutS, 0.25)
    assert.equal(r.nudge, 0.25)
    assert.equal(r.decks, 4)
    assert.equal(r.maxBeats, 8)
    assert.equal(r.intenseFrom, 0.9)
    assert.equal(r.snap, 'bar')
    assert.equal(r.calmBeats, PRESETS.calm.calmBeats)
    assert.ok(sameRules(readRules(undefined), PRESETS.normal))
  })

  it('keeps today’s fit strictness in every preset', () => {
    for (const r of Object.values(PRESETS)) {
      assert.equal(r.nudge, 0.15)
      assert.ok(r.half && r.double)
    }
  })
})

describe('every beat', () => {
  const a = analysis(40, 128, () => -10, { gaps: [{ start: 20, end: 26 }] })

  it('cuts on every beat, holding through a break', () => {
    const slots = placeCuts(a, PRESETS.beat)
    const flash = slots.filter(s => s.flash)
    assert.ok(flash.length > 60)
    for (const s of flash.slice(0, -1))
      assert.ok(Math.abs(s.end - s.start - 60 / 128) < 0.02, `${s.start} lasts ${s.end - s.start}`)
    assert.ok(slots.filter(s => s.start >= 20 && s.end <= 26.5).every(s => s.inGap && !s.flash))
  })

  it('every 2 beats when asked', () => {
    // (The cut running into the break, and the last, may be a beat short.)
    const flash = placeCuts(a, PRESETS.beat2).filter(s => s.flash && (s.end < 19.5 || s.start > 26.5) && s.end < 39)
    assert.ok(flash.length > 25)
    assert.ok(flash.every(s => Math.abs(s.end - s.start - 120 / 128) < 0.02), flash.map(s => (s.end - s.start).toFixed(2)).join(' '))
  })

  it('never cuts faster than the shortest cut allows', () => {
    const fast = analysis(20, 240)
    assert.ok(placeCuts(fast, PRESETS.beat).filter(s => s.flash).slice(0, -1).every(s => Math.abs(s.end - s.start - 0.25) < 0.01))
    const slower = placeCuts(fast, { ...PRESETS.beat, minCutS: 0.4 }).filter(s => s.flash)
    assert.ok(slower.slice(0, -1).every(s => Math.abs(s.end - s.start - 0.5) < 0.01))
  })

  it('gives each deck runs over the flash part, changing clip at different times', () => {
    const slots = placeCuts(a, PRESETS.beat)
    const runs = laneRunSlots(a, slots, PRESETS.beat)
    for (let lane = 0; lane < 3; lane++) {
      const mine = runs.filter(r => r.lane === lane)
      assert.ok(mine.length >= 2)
      for (let i = 1; i < mine.length; i++)
        assert.ok(Math.abs(mine[i].start - mine[i - 1].end) < 1e-9 || mine[i].start >= mine[i - 1].end)
    }
    const changes = (lane: number) => runs.filter(r => r.lane === lane).slice(1).map(r => r.start.toFixed(2))
    assert.notDeepEqual(changes(0), changes(1))
    assert.notDeepEqual(changes(1), changes(2))
  })
})

describe('the deck rotation', () => {
  const a = analysis(40, 150)
  const display = placeCuts(a, PRESETS.beat)
  const runs = laneRunSlots(a, display, PRESETS.beat)
  // A run per deck slot, each with a clip of its own.
  const shots: Cut[] = runs.map((r, i) => ({ start: r.start, end: r.end, video: `v${i}`, from: 10 + i, rate: 1.05, bars: r.bars, ratio: 1, spm: 150, error: 0, lane: r.lane }))
  const cuts = assignLanes(display, shots, 3)

  it('shows a deck for every cut, never the same twice in a row', () => {
    assert.equal(cuts.length, display.length)
    for (let i = 1; i < cuts.length; i++)
      assert.notEqual(cuts[i].lane, cuts[i - 1].lane)
  })

  it('shows each deck’s own run, where its clip is at that moment', () => {
    for (const c of cuts) {
      const run = shots[c.shot!]
      assert.equal(run.lane, c.lane)
      assert.ok(run.start <= c.start + 1e-9 && c.start < run.end)
      assert.ok(Math.abs(c.from - (run.from + (c.start - run.start) * run.rate)) < 1e-9)
    }
  })

  it('gives a deck time, hidden, before it shows another clip', () => {
    for (let lane = 0; lane < 3; lane++) {
      const mine = cuts.filter(c => c.lane === lane)
      for (let i = 1; i < mine.length; i++) {
        if (mine[i].shot !== mine[i - 1].shot)
          assert.ok(mine[i].start - mine[i - 1].end >= GUARD_S - 1e-9, `deck ${lane} at ${mine[i].start}`)
      }
    }
  })

  it('takes turns in a steady rotation', () => {
    const counts = [0, 0, 0]
    cuts.forEach(c => counts[c.lane!]++)
    assert.ok(Math.min(...counts) > cuts.length / 5, counts.join(' '))
  })

  it('puts a planned cut outside flash parts on a deck that had time', () => {
    const slots: Slot[] = [0, 2, 4, 6].map(t => ({ start: t, end: t + 2, beats: [], beatPeriod: 0.5, energy: 0.5, inGap: false, bars: 1 }))
    const plain: Cut[] = slots.map((s, i) => ({ start: s.start, end: s.end, video: `p${i}`, from: 0, rate: 1, bars: 1, ratio: 1, spm: 120, error: 0 }))
    const out = assignLanes(slots, plain, 3)
    assert.deepEqual(out.map(c => c.lane), [0, 1, 2, 0])
    assert.deepEqual(out.map(c => c.shot), [0, 1, 2, 3])
  })
})

describe('a hardstyle PMV, cut on every kick in the drops', () => {
  const script = hardstyle()
  const a = analysisFromScript(script, 60)!
  const slots = placeCuts(a, PRESETS.kick)

  it('flash cuts on the kicks, one a beat', () => {
    const kicks = slots.filter(s => s.flash && s.start > 2 && s.end < 18)
    assert.ok(kicks.length > 30, `${kicks.length}`)
    assert.ok(kicks.every(s => Math.abs(s.end - s.start - 0.4) < 0.02))
  })

  it('holds through the breakdown and cuts long in the build', () => {
    assert.ok(slots.filter(s => s.start >= 20.5 && s.end <= 30).every(s => s.inGap))
    const build = slots.filter(s => s.start >= 30 && s.end <= DROP_AT)
    assert.ok(build.length >= 1 && build.every(s => !s.flash && s.end - s.start >= 2), JSON.stringify(build.map(s => [s.start, s.end])))
  })

  it('switches at the drop, straight into flash cuts', () => {
    const at = slots.find(s => Math.abs(s.start - DROP_AT) < 0.02)
    assert.ok(at, slots.map(s => s.start.toFixed(2)).join(' '))
    assert.ok(slots.filter(s => s.start >= DROP_AT + 2 && s.end < 54).every(s => s.flash))
  })

  it('keeps every deck’s clip on the beat, as a normal cut is', () => {
    const runs = laneRunSlots(a, slots, PRESETS.kick)
    const planSlots = [...slots.filter(s => !s.flash), ...runs].sort((x, y) => x.start - y.start || (x.lane ?? -1) - (y.lane ?? -1))
    const clips = [150, 148, 152, 75, 146, 155].map((spm, i) => profileClip(`c${i}`, strokesScript(0, 300, spm), 302))
    const shots = plan({ slots: planSlots, targets: targetsFor(planSlots, beatStrokes(script)), clips, seed: 1, fit: { maxNudge: 0.15 }, repeatAfter: 2 })
    const deckRuns = shots.filter(s => s.lane !== undefined)
    assert.ok(deckRuns.length >= 6)
    for (const s of deckRuns) {
      assert.ok(s.rate >= 0.85 - 1e-9 && s.rate <= 1.15 + 1e-9)
      assert.ok(s.error < 0.05, `deck ${s.lane} at ${s.start}: ${s.error}`)
    }
    // Runs playing at the same time are different videos.
    for (const x of deckRuns) {
      for (const y of deckRuns) {
        if (x !== y && x.start < y.end && y.start < x.end)
          assert.notEqual(x.video, y.video)
      }
    }
  })
})

describe('choppy strokes: big on the kick, a small flick between', () => {
  const script = alternating(30)

  it('takes the big strokes as the beat, the flicks as off-beats', () => {
    const a = analysisFromScript(script, 30)!
    // Big strokes every 0.5 s: 120 a minute, not 240.
    assert.ok(Math.abs(a.bpm - 120) < 2, `${a.bpm}`)
    assert.ok(a.beats.slice(0, 10).every(t => Math.abs(t / 0.5 - Math.round(t / 0.5)) < 0.01), a.beats.slice(0, 10).join(' '))
  })

  it('keeps a steady bar grid', () => {
    const a = analysisFromScript(script, 30)!
    for (let i = 1; i < a.barPos.length; i++)
      assert.equal(a.barPos[i], (a.barPos[i - 1] + 1) % 4)
  })

  it('with Skip strokes at 40%, the beats are just the big strokes', () => {
    const strokes = beatStrokes(script, 0.4)
    assert.ok(strokes.every(s => s.pos === 20))
    assert.ok(strokes.every(s => Math.abs(s.end - s.start - 0.5) < 0.01))
    const a = analysisFromScript(script, 30, 0.4)!
    assert.ok(Math.abs(a.bpm - 120) < 2)
  })

  it('every beat stays watchable on it', () => {
    const a = analysisFromScript(script, 30)!
    const flash = placeCuts(a, PRESETS.beat).filter(s => s.flash)
    assert.ok(flash.every(s => s.end - s.start >= 0.25 - 1e-9))
  })
})
