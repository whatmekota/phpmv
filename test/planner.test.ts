import type { Cut, PlanInput } from '../src/planner.ts'
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { placeCuts } from '../src/cuts.ts'
import { leftNotice } from '../src/facts.ts'
import { plan, planFull, repick } from '../src/planner.ts'
import { profileClip } from '../src/strokes.ts'
import { targetsFor } from '../src/targets.ts'
import { analysis, strokesScript } from './helpers.ts'

const song = analysis(96, 120, t => (t < 48 ? -24 : -8))
const slots = placeCuts(song)
const targets = targetsFor(slots, null)

function clip(id: string, spm: number, length = 240) {
  return profileClip(id, strokesScript(0, length, spm), length + 2)
}

function input(clips: ReturnType<typeof clip>[], seed = 7, keep?: Cut[]): PlanInput {
  return { slots, targets, clips, seed, fit: { maxNudge: 0.15 }, keep }
}

const pool = [clip('a', 120), clip('b', 118), clip('c', 124), clip('d', 60), clip('e', 112), clip('f', 126)]

function overlapsWithin(cuts: Cut[]): boolean {
  for (let i = 0; i < cuts.length; i++) {
    for (let j = i + 1; j < cuts.length; j++) {
      const a = cuts[i]
      const b = cuts[j]
      if (a.video !== b.video)
        continue
      const aTo = a.from + (a.end - a.start) * a.rate
      const bTo = b.from + (b.end - b.start) * b.rate
      if (a.from < bTo && b.from < aTo)
        return true
    }
  }
  return false
}

describe('planning', () => {
  it('fills every cut', () => {
    const cuts = plan(input(pool))
    assert.equal(cuts.length, slots.length)
    cuts.forEach((c, i) => {
      assert.equal(c.start, slots[i].start)
      assert.equal(c.end, slots[i].end)
    })
  })

  it('never shows the same video twice in a row', () => {
    const cuts = plan(input(pool))
    for (let i = 1; i < cuts.length; i++)
      assert.notEqual(cuts[i].video, cuts[i - 1].video)
  })

  it('never shows a piece of a video twice when the pool is big enough', () => {
    assert.equal(overlapsWithin(plan(input(pool))), false)
  })

  it('spreads the cuts over the pool', () => {
    const cuts = plan(input(pool))
    const count = new Map<string, number>()
    for (const c of cuts)
      count.set(c.video, (count.get(c.video) ?? 0) + 1)
    assert.ok(count.size >= 5, [...count].join(' '))
    assert.ok(Math.max(...count.values()) <= cuts.length / 2)
  })

  it('keeps speeds within the nudge and strokes on the beat', () => {
    const cuts = plan(input(pool))
    for (const c of cuts) {
      assert.ok(c.rate >= 0.85 - 1e-9 && c.rate <= 1.15 + 1e-9)
      if (c.ratio)
        assert.ok(c.error < 0.1, `cut at ${c.start}: error ${c.error}`)
    }
  })

  it('picks clips by their tempo', () => {
    // Two clips on the tempo and one far off it (90 strokes/min fits neither 60, 120 nor 240 within 15%).
    const cuts = plan(input([clip('on1', 120), clip('on2', 121), clip('off', 90)]))
    const off = cuts.filter(c => c.video === 'off' && c.ratio > 0).length
    assert.ok(off <= cuts.length * 0.2, `${off} of ${cuts.length}`)
  })

  it('plans the same with the same seed, differently with another', () => {
    const a = plan(input(pool, 1))
    const b = plan(input(pool, 1))
    const c = plan(input(pool, 2))
    assert.deepEqual(a, b)
    assert.notDeepEqual(a.map(x => `${x.video}@${x.from}`), c.map(x => `${x.video}@${x.from}`))
  })

  it('keeps locked cuts through a reshuffle, and keeps their neighbours off their video', () => {
    const first = plan(input(pool, 1))
    first[3] = { ...first[3], locked: true }
    first[8] = { ...first[8], locked: true }
    const again = plan(input(pool, 99, first))
    assert.deepEqual(again[3], first[3])
    assert.deepEqual(again[8], first[8])
    assert.notEqual(again[2].video, again[3].video)
    assert.notEqual(again[4].video, again[3].video)
  })

  it('makes do with a single short clip, reusing it', () => {
    const cuts = plan(input([clip('only', 120, 20)]))
    assert.equal(cuts.length, slots.length)
    assert.ok(cuts.every(c => c.video === 'only'))
  })

  it('plans nothing without clips', () => {
    assert.deepEqual(plan(input([])), [])
  })

  it('gives one cut another segment', () => {
    const cuts = plan(input(pool, 5))
    const other = repick(input(pool, 5), cuts, 6, 0)!
    assert.ok(other)
    assert.ok(other.video !== cuts[6].video || Math.abs(other.from - cuts[6].from) > 1)
    assert.notEqual(other.video, cuts[5].video)
    assert.notEqual(other.video, cuts[7].video)
    assert.equal(other.start, cuts[6].start)
  })

  it('uses every video when asked, even ones that lose on cost or have no steady run', () => {
    const nine = [
      ...[120, 119, 122, 117, 123, 121].map((spm, i) => clip(`on${i}`, spm)),
      // 90 a minute: neither 60, 120 nor 240 within the nudge.
      clip('offTempo', 90),
      // 18 deep: shallow strokes cost more than variety ever does.
      profileClip('shallow', strokesScript(0, 240, 120, 40, 58), 242),
      // A stroke every 3 s: no stroke the planner counts, so no run (the app keeps it out unless asked).
      clip('slow', 20),
    ]
    const counts = (cuts: Cut[]) => nine.map(c => cuts.filter(x => x.video === c.id).length)
    // Off, as ever: the two that lose on cost get nothing (the third isn't in the pool without the switch).
    const off = counts(plan(input(nine.filter(c => c.runs.length))))
    assert.deepEqual(off.slice(6), [0, 0, 0])
    const on = planFull({ ...input(nine), useAll: true })
    assert.equal(on.cuts.length, slots.length)
    assert.deepEqual(on.left, [])
    assert.ok(counts(on.cuts).every(n => n >= 1), counts(on.cuts).join(' '))
    // Still on the beat where it can be: the shallow one's strokes fit the tempo.
    const shallow = on.cuts.find(c => c.video === 'shallow')!
    assert.ok(shallow.ratio > 0 && shallow.error < 0.1)
    // Never the same video twice in a row, and the same for the same seed.
    for (let i = 1; i < on.cuts.length; i++)
      assert.notEqual(on.cuts[i].video, on.cuts[i - 1].video)
    assert.deepEqual(planFull({ ...input(nine), useAll: true }), on)
  })

  it('says which videos didn\'t fit when the song has fewer cuts than videos', () => {
    const short = placeCuts(analysis(16, 120))
    const many = Array.from({ length: 10 }, (_, i) => clip(`v${i}`, 116 + i))
    const out = planFull({ ...input(many, 3), slots: short, targets: targetsFor(short, null), useAll: true })
    assert.equal(out.room, short.length)
    assert.equal(new Set(out.cuts.map(c => c.video)).size, short.length)
    assert.equal(out.left.length, many.length - short.length)
    assert.ok(out.left.every(l => l.why === 'room'))
    // In the pool's order.
    const order = out.left.map(l => many.findIndex(c => c.id === l.video))
    assert.deepEqual(order, [...order].sort((a, b) => a - b))
    const note = leftNotice(out.left, out.room, { clips: false, name: l => l.video })!
    assert.match(note.text, new RegExp(`^The song has room for ${short.length} cuts; ${out.left.length} videos didn’t fit: v\\d, v\\d, v\\d and ${out.left.length - 3} more\\.$`))
  })

  it('changes nothing when off, nor when every video is in anyway', () => {
    const base = plan(input(pool))
    assert.deepEqual(planFull({ ...input(pool), useAll: false }), { cuts: base, left: [], room: slots.length })
    assert.equal(new Set(base.map(c => c.video)).size, pool.length)
    assert.deepEqual(planFull({ ...input(pool), useAll: true }).cuts, base)
  })

  it('is quick enough for a big pool', () => {
    const big = Array.from({ length: 300 }, (_, i) => clip(`v${i}`, 70 + (i % 90), 600))
    const t0 = performance.now()
    const cuts = plan(input(big))
    const ms = performance.now() - t0
    assert.equal(cuts.length, slots.length)
    assert.ok(ms < 4000, `${ms} ms`)
  })
})
