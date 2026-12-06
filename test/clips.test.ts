import type { Cut, PlanInput } from '../src/planner.ts'
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { boundProfile, clipAdvice, clipCap, groupClips, mergeStretches, pickClips } from '../src/clipPool.ts'
import { placeCuts } from '../src/cuts.ts'
import { plan, planFull, repick, sourceSpan } from '../src/planner.ts'
import { profileClip } from '../src/strokes.ts'
import { targetsFor } from '../src/targets.ts'
import { analysis, strokesScript } from './helpers.ts'

const song = analysis(64, 120, t => (t < 32 ? -22 : -8))
const slots = placeCuts(song)
const targets = targetsFor(slots, null)

const video = (id: string, spm: number, length = 300) => profileClip(id, strokesScript(0, length, spm), length + 2)
const input = (clips: PlanInput['clips'], seed = 3, extra: Partial<PlanInput> = {}): PlanInput => ({ slots, targets, clips, seed, fit: { maxNudge: 0.15 }, ...extra })

/** Every cut's piece inside one of its video's stretches (a frame's slack at the edges). */
function inside(cuts: readonly Cut[], stretches: Record<string, { start: number, end: number }[]>) {
  for (const c of cuts) {
    const to = c.from + sourceSpan(c)
    const ok = (stretches[c.video] ?? []).some(s => c.from >= s.start - 0.05 && to <= s.end + 0.05)
    assert.ok(ok, `${c.video} ${c.from.toFixed(2)}–${to.toFixed(2)} is outside its clips`)
  }
}

describe('a clips pool', () => {
  it('joins overlapping stretches and drops slivers', () => {
    assert.deepEqual(mergeStretches([{ start: 30, end: 40 }, { start: 5, end: 12 }, { start: 11, end: 15 }, { start: 50, end: 50.1 }], 100), [{ start: 5, end: 15 }, { start: 30, end: 40 }])
    assert.deepEqual(mergeStretches([{ start: 95, end: 120 }], 100), [{ start: 95, end: 100 }])
  })

  it('keeps only the strokes inside the clips, runs found again within each', () => {
    const p = boundProfile(video('a', 120), [{ start: 10, end: 20 }, { start: 60, end: 64 }])
    assert.ok(p.strokes.every(s => (s.start >= 9.97 && s.end <= 20.03) || (s.start >= 59.97 && s.end <= 64.03)))
    assert.equal(p.windows?.length, 2)
    // No run, and no chain of strokes, crosses from one clip into the next.
    for (const r of p.runs)
      assert.equal(p.winOf![r.from], p.winOf![r.to])
    p.chainEnd.forEach((e, i) => assert.equal(p.winOf![e], p.winOf![i]))
  })

  it('plans only inside the clips\' stretches', () => {
    const stretches = {
      a: [{ start: 10, end: 30 }, { start: 100, end: 118 }],
      b: [{ start: 40, end: 70 }],
      c: [{ start: 5, end: 25 }, { start: 200, end: 230 }],
      d: [{ start: 50, end: 75 }],
    }
    const pool = [boundProfile(video('a', 120), stretches.a), boundProfile(video('b', 118), stretches.b), boundProfile(video('c', 122), stretches.c), boundProfile(video('d', 121), stretches.d)]
    const cuts = plan(input(pool))
    assert.equal(cuts.length, slots.length)
    inside(cuts, stretches)
    // Another clip stays inside too.
    for (let i = 0; i < cuts.length; i += 3) {
      const c = repick(input(pool), cuts, i, 1)
      if (c)
        inside([c], stretches)
    }
  })

  it('uses every clip when asked, each piece inside its own clip', () => {
    const stretches = {
      a: [{ start: 10, end: 30 }, { start: 100, end: 118 }],
      b: [{ start: 40, end: 70 }],
      // Off the tempo (90 a minute): loses to the others on every cut.
      c: [{ start: 20, end: 40 }, { start: 150, end: 170 }],
      // Strokes 12 deep: no run, so the plan never sees it; it gets its liveliest bit.
      d: [{ start: 50, end: 53 }],
    }
    const flat = { start: 60, end: 70 }
    const pool = [
      boundProfile(video('a', 120), stretches.a),
      boundProfile(video('b', 118), stretches.b),
      boundProfile(video('c', 90), stretches.c),
      boundProfile(profileClip('d', strokesScript(0, 300, 120, 0, 12), 302), stretches.d),
      // Nothing moves in it: named, not used.
      boundProfile(profileClip('e', strokesScript(0, 300, 120, 50, 50), 302), [flat]),
    ]
    assert.equal(pool[3].runs.length, 0)
    const out = planFull(input(pool, 3, { useAll: true }))
    assert.deepEqual(out.left, [{ video: 'e', stretch: flat, why: 'still' }])
    inside(out.cuts, stretches)
    for (const [id, list] of Object.entries(stretches)) {
      for (const s of list)
        assert.ok(out.cuts.some(c => c.video === id && c.from >= s.start - 0.05 && c.from < s.end), `${id} ${s.start}–${s.end} got no cut`)
    }
  })

  it('takes two clips of one video as two shots, not one video twice in a row', () => {
    // One video lends four stretches, another just one: the one clip of b mustn't come every other cut.
    const stretches = {
      a: [{ start: 10, end: 30 }, { start: 60, end: 80 }, { start: 120, end: 140 }, { start: 200, end: 220 }],
      b: [{ start: 20, end: 40 }],
    }
    const pool = [boundProfile(video('a', 120), stretches.a), boundProfile(video('b', 120), stretches.b)]
    const cuts = plan(input(pool, 5))
    inside(cuts, stretches)
    const bCuts = cuts.filter(c => c.video === 'b').length
    assert.ok(bCuts <= Math.ceil(cuts.length / 3), `b came ${bCuts} times in ${cuts.length}`)
    // Never the same stretch twice in a row.
    for (let i = 1; i < cuts.length; i++) {
      const same = cuts[i].video === cuts[i - 1].video && Math.abs(cuts[i].from - cuts[i - 1].from) < 20
      assert.ok(!same, `cut ${i} repeats the stretch before`)
    }
  })

  it('copes with short clips: shorter cuts, each clip used again, all inside', () => {
    const lengths = [3, 2.5, 4, 3.5, 2.8, 3.2]
    const stretches: Record<string, { start: number, end: number }[]> = {}
    const pool = lengths.map((len, i) => {
      const id = `v${i}`
      stretches[id] = [{ start: 20 + i * 7, end: 20 + i * 7 + len }]
      return boundProfile(video(id, 120 + i), stretches[id])
    })
    const cap = clipCap(lengths, 0.15)!
    assert.ok(cap > 1.5 && cap < 3, `cap ${cap}`)
    const short = placeCuts(song, undefined, { maxCutS: cap })
    assert.ok(short.every(s => s.end - s.start <= cap + 0.6), 'no cut much longer than the clips')
    const cuts = plan({ ...input(pool), slots: short, targets: targetsFor(short, null) })
    assert.equal(cuts.length, short.length)
    inside(cuts, stretches)
    assert.ok(cuts.some(c => c.again), 'a small pool shows pieces again')
  })

  it('needs no cap when the clips are long', () => {
    assert.equal(clipCap([20, 30, 25, 40], 0.15), null)
    assert.equal(clipCap([], 0.15), null)
  })

  it('picks one list\'s clips in its order, or all, and says when the list is gone', () => {
    const clips = [{ id: '1', videoId: 'a.mp4', label: '', start: 1, end: 5, createdAt: 1 }, { id: '2', videoId: 'b.mp4', label: '', start: 2, end: 9, createdAt: 2 }]
    assert.equal(pickClips(clips, [], '')?.length, 2)
    assert.deepEqual(pickClips(clips, [{ id: 'L', name: 'L', clipIds: ['2', 'x', '1'], createdAt: 0 }], 'L')?.map(c => c.id), ['2', '1'])
    assert.equal(pickClips(clips, [], 'gone'), null)
  })

  it('groups clips by scripted video, counting what is left out, and warns when thin', () => {
    const v = (id: string, hasScript = true) => ({ id, title: id, path: id, durationS: 600, width: null, height: null, sizeBytes: null, hasScript, starred: false, intensity: null, playlists: [], plays: 0, finishes: 0, watchedMin: 0, lastPlayedAt: null, tags: [], sourceUrl: null })
    const clips = [
      { id: '1', videoId: 'a', label: '', start: 0, end: 10, createdAt: 1 },
      { id: '2', videoId: 'a', label: '', start: 5, end: 20, createdAt: 2 },
      { id: '3', videoId: 'b', label: '', start: 0, end: 10, createdAt: 3 },
      { id: '4', videoId: 'gone', label: '', start: 0, end: 10, createdAt: 4 },
      { id: '5', videoId: 'noscript', label: '', start: 0, end: 10, createdAt: 5 },
    ]
    const g = groupClips(clips, [v('a'), v('b'), v('noscript', false)])
    assert.equal(g.usable, 3)
    assert.equal(g.missing, 2)
    assert.equal(g.seconds, 30)
    assert.equal(clipAdvice(g, 180)?.level, 'warn')
    assert.match(clipAdvice(g, 180)!.text, /0:30 for a 3:00 song/)
    assert.equal(clipAdvice({ usable: 12, seconds: 400, lengths: Array.from({ length: 12 }, () => 30) }, 180), null)
    assert.equal(clipAdvice({ usable: 0, seconds: 0, lengths: [] }, 180)?.level, 'error')
  })
})
