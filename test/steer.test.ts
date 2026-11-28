import type { PlanInput } from '../src/planner.ts'
import type { MusicSection } from '../src/types.ts'
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { placeCuts } from '../src/cuts.ts'
import { songFacts } from '../src/facts.ts'
import { plan } from '../src/planner.ts'
import { PRESETS } from '../src/rules.ts'
import { beatSteer, NO_PARTS, NO_RULE, partAround, partSpans, pinSlots, readParts, readZones, ruleAt, ruleWords, slotPools, snapZone } from '../src/steer.ts'
import { profileClip } from '../src/strokes.ts'
import { targetsFor } from '../src/targets.ts'
import { analysis, strokesScript } from './helpers.ts'

// 0–32 s a breakdown, 32–64 s a drop, 64–96 s other (a verse).
const sections: MusicSection[] = [
  { start: 0, end: 32, kind: 'breakdown', level: 0.3, beat: 0 },
  { start: 32, end: 64, kind: 'drop', level: 0.9, beat: 64 },
  { start: 64, end: 96, kind: 'verse', level: 0.5, beat: 128 },
]
const song = analysis(96, 120, () => -12, { sections })
const spans = partSpans(songFacts(song))
const len = (s: { start: number, end: number }) => s.end - s.start
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length)
const within = <T extends { start: number, end: number }>(slots: T[], a: number, b: number) => slots.filter(s => s.start >= a - 1e-6 && s.start < b - 1e-6)

describe('steering the plan', () => {
  it('finds the song\'s parts', () => {
    assert.deepEqual(spans.map(s => s.kind), ['breakdown', 'drop'])
    assert.equal(ruleAt(70, spans, { ...NO_PARTS, other: { ...NO_RULE, cuts: 'busier' } }, []).cuts, 'busier')
  })

  it('makes a part\'s cuts busier or calmer, and leaves the rest as the pace sets it', () => {
    const plain = placeCuts(song, PRESETS.normal)
    const s = beatSteer(song, spans, { ...NO_PARTS, drop: { ...NO_RULE, cuts: 'busier' }, breakdown: { ...NO_RULE, cuts: 'calmer' } }, [], 0)
    const steered = placeCuts(song, PRESETS.normal, s)
    assert.ok(mean(within(steered, 32, 64).map(len)) < mean(within(plain, 32, 64).map(len)) * 0.75, 'busier drop')
    assert.ok(mean(within(steered, 0, 32).map(len)) >= mean(within(plain, 0, 32).map(len)), 'calmer breakdown')
    assert.deepEqual(within(steered, 66, 96).map(x => x.start.toFixed(2)), within(plain, 66, 96).map(x => x.start.toFixed(2)), 'the verse as it was')
    // A cut never runs on across the edge of a part that cuts differently.
    assert.ok(steered.some(x => Math.abs(x.start - 32) < 0.01))
  })

  it('more cuts overall halves the lengths everywhere', () => {
    const plain = placeCuts(song, PRESETS.normal)
    const more = placeCuts(song, PRESETS.normal, beatSteer(song, spans, NO_PARTS, [], 1))
    assert.ok(more.length > plain.length * 1.5)
  })

  it('holds a painted stretch in long cuts, with no flash cuts there', () => {
    const zones = readZones([{ id: 'z', start: 40, end: 56, cuts: 'hold' }])
    const s = beatSteer(song, spans, NO_PARTS, zones, 0)
    const placed = placeCuts(song, PRESETS.beat, s)
    const inZone = within(placed, 40, 56)
    assert.ok(inZone.every(x => !x.flash))
    assert.ok(inZone.every(x => len(x) >= 4 - 1e-6), inZone.map(len).join(' '))
    assert.ok(within(placed, 0, 32).some(x => x.flash), 'flash cuts elsewhere')
  })

  it('lets only tagged clips into a part, and keeps them out of the rest', () => {
    const v = (id: string) => profileClip(id, strokesScript(0, 200, 120), 202)
    const pool = [v('hard1'), v('hard2'), v('soft1'), v('soft2'), v('soft3')]
    const tags = (id: string) => (id.startsWith('hard') ? ['hard'] : ['soft'])
    const parts = readParts({ drop: { tags: ['hard'], keep: true } })
    const slots = placeCuts(song, PRESETS.normal)
    const pools = slotPools(slots, pool, tags, spans, parts, [])
    slots.forEach((s, i) => {
      const ids = (pools[i] ?? pool).map(c => c.id)
      if (s.start >= 32 && s.start < 64)
        assert.ok(ids.every(id => id.startsWith('hard')))
      else
        assert.ok(ids.every(id => id.startsWith('soft')))
    })
    const input: PlanInput = { slots, targets: targetsFor(slots, null), clips: pool, seed: 4, fit: { maxNudge: 0.15 }, slotPools: pools }
    for (const c of plan(input))
      assert.equal(c.video.startsWith('hard'), c.start >= 32 && c.start < 64, `${c.video} at ${c.start}`)
  })

  it('opens every drop with a pinned piece', () => {
    const slots = placeCuts(song, PRESETS.normal)
    const at = pinSlots(slots, spans, { part: 'drop' })
    assert.equal(at.length, 1)
    assert.ok(Math.abs(slots[at[0]].start - 32) < 0.12)
  })

  it('finds the part to plan again around a moment', () => {
    assert.deepEqual(partAround(40, spans, [], 96), { start: 32, end: 64, kind: 'drop' })
    assert.deepEqual(partAround(80, spans, [], 96), { start: 64, end: 96, kind: 'other' })
    const zones = readZones([{ id: 'z', start: 36, end: 44, cuts: 'busier' }])
    assert.deepEqual(partAround(40, spans, zones, 96), { start: 36, end: 44, kind: 'zone' })
  })

  it('snaps a painted stretch onto bar lines', () => {
    const downs = song.beats.filter((_, i) => i % 4 === 0)
    assert.deepEqual(snapZone(15.7, 24.4, song.beats, downs, 96), { start: 16, end: 24 })
  })

  it('reads what storage gives back, and says a rule in a few words', () => {
    assert.deepEqual(readParts({ drop: { cuts: 'nope', tags: ['Hard', 'hard', 3] } }).drop, { cuts: 'set', tags: ['hard'], keep: false })
    assert.deepEqual(readZones([{ id: 'a', start: 5, end: 2 }, { id: 'b', start: 1, end: 3, cuts: 'hold' }]).map(z => z.id), ['b'])
    assert.equal(ruleWords({ cuts: 'busier', tags: ['hard'], keep: true }), 'busier · #hard only here')
  })
})
