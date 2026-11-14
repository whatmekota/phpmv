import type { Cut, PlanInput } from '../src/planner.ts'
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { placeCuts, refineCuts } from '../src/cuts.ts'
import { bestStarts, fitStroke } from '../src/fit.ts'
import { plan } from '../src/planner.ts'
import { PRESETS } from '../src/rules.ts'
import { profileClip } from '../src/strokes.ts'
import { targetsFor } from '../src/targets.ts'
import { analysis, strokesScript } from './helpers.ts'

const near = (list: readonly number[], t: number) => list.some(b => Math.abs(b - t) < 1e-6)

describe('cuts on the device\'s strokes', () => {
  const song = analysis(64, 120, t => (t < 32 ? -24 : -8))
  const placed = placeCuts(song)

  it('moves every cut onto the stroke bottom next to it', () => {
    // The scripter's strokes land 70 ms after the tracker's beats.
    const bottoms = song.beats.map(t => t + 0.07)
    const slots = refineCuts(song, placed, PRESETS.normal, { bottoms })
    assert.equal(slots.length, placed.length)
    for (let i = 1; i < slots.length; i++) {
      assert.ok(near(bottoms, slots[i].start), `cut at ${slots[i].start}`)
      assert.equal(slots[i].onStroke, true)
      assert.equal(slots[i].start, slots[i - 1].end)
    }
    assert.equal(slots[slots.length - 1].end, placed[placed.length - 1].end)
  })

  it('leaves a cut on its bar line when no bottom is within half a beat, or when asked to', () => {
    // A stroke every two beats, on the off ones: a whole beat from every bar line.
    const bottoms = song.beats.filter((_, i) => i % 2 === 1)
    const slots = refineCuts(song, placed, PRESETS.normal, { bottoms })
    assert.deepEqual(slots.map(s => s.start), placed.map(s => s.start))
    assert.ok(slots.every(s => !s.onStroke))
    const off = refineCuts(song, placed, { ...PRESETS.normal, onStrokes: false }, { bottoms: song.beats.map(t => t + 0.07) })
    assert.deepEqual(off.map(s => s.start), placed.map(s => s.start))
  })

  it('says why each cut is where it is', () => {
    const slots = refineCuts(song, placed, PRESETS.normal)
    assert.ok(slots.every(s => s.why === 'bar'), slots.map(s => s.why).join(' '))
  })

  it('flash cuts change clip on stroke bottoms only, where the device strokes every other beat', () => {
    const bottoms = song.beats.filter((_, i) => i % 2 === 0)
    const flashed = placeCuts(song, PRESETS.beat)
    const onBeats = refineCuts(song, flashed, { ...PRESETS.beat, flashOn: 'beat' }, { bottoms })
    assert.ok(onBeats.filter(s => s.flash && !near(bottoms, s.start)).length > 20)
    const onStrokes = refineCuts(song, flashed, PRESETS.beat, { bottoms })
    const flash = onStrokes.filter(s => s.flash)
    assert.ok(flash.length > 40, `${flash.length} flash cuts`)
    for (const s of flash)
      assert.ok(near(bottoms, s.start) || s.start === 0, `cut at ${s.start}`)
    // A device stroking twice a beat doesn't make them any faster.
    const twice = song.beats.flatMap(t => [t, t + 0.25])
    assert.equal(refineCuts(song, flashed, PRESETS.beat, { bottoms: twice }).length, flashed.length)
  })

  it('puts a cut on a drop the bar lines miss', () => {
    // The beat comes back in at 33 s, two beats past the bar line at 32.
    const drop = 33
    const slots = refineCuts(song, placed, PRESETS.normal, { drops: [drop] })
    const hit = slots.find(s => s.start === drop)
    assert.ok(hit, slots.map(s => s.start).join(' '))
    assert.equal(hit.why, 'drop')
    for (let i = 1; i < slots.length; i++)
      assert.equal(slots[i].start, slots[i - 1].end)
    assert.ok(slots.every(s => s.end - s.start >= 0.35))
  })
})

describe('the best stretch of a clip', () => {
  it('starts where the clip runs at the tempo', () => {
    // A clip that drifts from 104 to 138 strokes a minute, within one run.
    const actions: { at: number, pos: number }[] = []
    let t = 0
    for (let i = 0; i < 300; i++) {
      const period = 60 / (104 + (34 * i) / 300)
      actions.push({ at: Math.round(t * 1000), pos: 0 }, { at: Math.round((t + period / 2) * 1000), pos: 100 })
      t += period
    }
    const clip = profileClip('drift', actions, t + 5)
    assert.equal(clip.runs.length, 1)
    const song = analysis(32, 120)
    const slot = placeCuts(song).find(s => s.bars >= 2)!
    const target = targetsFor([slot], null)[0].options[0]
    let seed = 1
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
    const starts = bestStarts(clip, clip.runs[0], target, 6, rand)
    assert.ok(starts.length >= 3)
    for (const j of starts) {
      const f = fitStroke(clip, j, slot, target, 0, { maxNudge: 0.15 })!
      assert.ok(Math.abs(f.rate - 1) < 0.04, `stroke ${j}: rate ${f.rate}`)
      assert.ok(f.error < 0.05)
    }
  })
})

describe('a small pool', () => {
  const song = analysis(96, 120, t => (t < 48 ? -24 : -8))
  const slots = refineCuts(song, placeCuts(song), PRESETS.normal)
  const targets = targetsFor(slots, null)
  const clip = (id: string, spm: number, length: number) => profileClip(id, strokesScript(0, length, spm), length + 2)
  const input = (fresh: number): PlanInput => ({
    slots,
    targets,
    // Two short clips on the tempo (not enough of them for the song) and a long one far off it.
    clips: [clip('on1', 120, 30), clip('on2', 121, 30), clip('off', 93, 600)],
    seed: 3,
    fit: { maxNudge: 0.15 },
    fresh,
  })
  const share = (cuts: Cut[], video: string) => cuts.filter(c => c.video === video).length / cuts.length

  it('repeats a piece that lands on the beat rather than show one that does not', () => {
    const cuts = plan(input(0.5))
    assert.equal(cuts.length, slots.length)
    assert.ok(share(cuts, 'off') < 0.2, `off the beat in ${Math.round(share(cuts, 'off') * 100)}%`)
    assert.ok(cuts.some(c => c.again))
    for (let i = 1; i < cuts.length; i++)
      assert.notEqual(cuts[i].video, cuts[i - 1].video)
  })

  it('does not show a piece again while it was only just shown', () => {
    const cuts = plan(input(0.5))
    for (let i = 0; i < cuts.length; i++) {
      for (let j = i + 1; j < Math.min(cuts.length, i + 4); j++) {
        const a = cuts[i]
        const b = cuts[j]
        // More than half of one in the other (the clips are too short for no overlap at all).
        const shared = a.video === b.video ? Math.min(a.from + (a.end - a.start) * a.rate, b.from + (b.end - b.start) * b.rate) - Math.max(a.from, b.from) : 0
        assert.ok(shared < 0.5 * Math.min(a.end - a.start, b.end - b.start), `cuts ${i} and ${j} show the same piece`)
      }
    }
  })

  it('goes for fresh pieces when told to', () => {
    assert.ok(share(plan(input(1)), 'off') > share(plan(input(0)), 'off'))
  })
})

describe('the plan at a glance', () => {
  it('says why a cut is there and sums up the plan', async () => {
    const { planSummary, summaryWords, whyWords, localBpm } = await import('../src/facts.ts')
    const cut = (o: Partial<Cut>): Cut => ({ start: 0, end: 2, video: 'a', from: 0, rate: 1, bars: 1, ratio: 1, spm: 120, error: 0, ...o })
    assert.equal(whyWords(cut({ why: 'drop', onStroke: true })), 'cut on the drop, as a stroke bottoms out')
    assert.equal(whyWords(cut({})), '')
    const shots = [cut({ why: 'bar', onStroke: true }), cut({ start: 2, end: 4, video: 'b', why: 'beat', rate: 1.1, error: 0.2 }), cut({ start: 4, end: 6, why: 'held', ratio: 0, again: true })]
    const s = planSummary(shots)
    assert.deepEqual([s.pieces, s.onBeat, s.again, s.videos, s.onStroke, s.rhythmic], [3, 0.5, 1, 2, 1, 2])
    assert.equal(summaryWords(s), '50% on the beat \u00b7 speed \u00b15% \u00b7 2 videos \u00b7 1 repeat \u00b7 1 of 2 cuts on a stroke')
    assert.equal(Math.round(localBpm(analysis(20, 150), 4, 8)), 150)
  })
})

describe('split screen', () => {
  it('shows side by side only panels whose strokes are on the beat', async () => {
    const { splitSlots } = await import('../src/cuts.ts')
    const song = analysis(64, 143)
    const slots = splitSlots(refineCuts(song, placeCuts(song), PRESETS.normal), 3, false, PRESETS.normal.intenseFrom)
    const targets = targetsFor(slots, null)
    const clip = (id: string, spm: number) => ({ ...profileClip(id, strokesScript(0, 300, spm), 302), portrait: true })
    // Three clips at the tempo, three that can't be brought to it (nor to half or double).
    const clips = [clip('on1', 143), clip('on2', 140), clip('on3', 147), clip('x1', 104), clip('x2', 107), clip('x3', 101)]
    const cuts = plan({ slots, targets, clips, seed: 2, fit: { maxNudge: 0.15 }, repeatAfter: 5 })
    assert.ok(cuts.length >= slots.length / 3)
    const groups = new Map<number, Cut[]>()
    for (const c of cuts)
      groups.set(c.start, [...(groups.get(c.start) ?? []), c])
    assert.equal(groups.size, slots.length / 3)
    for (const g of groups.values()) {
      // Every panel of a cut on the beat, at the tempo, each another video.
      for (const c of g) {
        assert.ok(c.ratio > 0 && c.error < 0.12, `panel at ${c.start}: ${c.video} error ${c.error}`)
        assert.ok(Math.abs(c.spm * (c.ratio < 1 ? 2 : c.ratio > 1 ? 0.5 : 1) - 143) < 3, `${c.video} at ${c.spm}/min`)
      }
      assert.equal(new Set(g.map(c => c.video)).size, g.length)
    }
    // Mostly still a split screen.
    assert.ok([...groups.values()].filter(g => g.length >= 2).length > groups.size / 2)
  })
})
