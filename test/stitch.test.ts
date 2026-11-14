import type { Cut } from '../src/planner.ts'
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { funscript, limitSpeed, MAX_SPEED, piece, stitch } from '../src/stitch.ts'
import { strokesScript } from './helpers.ts'

const cut = (start: number, end: number, video: string, from: number, rate = 1): Cut => ({ start, end, video, from, rate, bars: 1, ratio: 1, spm: 120, error: 0 })

describe('a cut\'s piece of script', () => {
  it('moves it to where the cut plays', () => {
    const p = piece(cut(10, 11, 'a', 50), strokesScript(0, 100, 120))
    assert.deepEqual(p.map(a => [a.at, a.pos]), [[10000, 0], [10250, 100], [10500, 0], [10750, 100], [11000, 0]])
  })

  it('stretches it by the speed', () => {
    const p = piece(cut(0, 1, 'a', 0, 2), strokesScript(0, 100, 120))
    // At double speed, a stroke (500 ms) takes 250 ms.
    assert.equal(p[1].at, 125)
    assert.equal(p[2].at, 250)
    assert.equal(p[p.length - 1].at, 1000)
  })

  it('puts points at both ends between the clip\'s own', () => {
    const p = piece(cut(0, 1, 'a', 0.125), strokesScript(0, 100, 120))
    assert.equal(p[0].pos, 50)
    assert.equal(p[0].at, 0)
  })
})

describe('stitching', () => {
  const scripts: Record<string, ReturnType<typeof strokesScript>> = {
    a: strokesScript(0, 100, 120),
    b: strokesScript(0, 100, 120, 100, 0), // starts at the top
  }
  const cuts = [cut(0, 2, 'a', 10), cut(2, 4, 'b', 20), cut(4, 6, 'a', 40)]
  const out = stitch(cuts, v => scripts[v])

  it('is in order, whole ms, within range', () => {
    for (let i = 1; i < out.length; i++)
      assert.ok(out[i].at > out[i - 1].at)
    assert.ok(out.every(a => Number.isInteger(a.at) && a.pos >= 0 && a.pos <= 100))
    assert.equal(out[0].at, 0)
    assert.equal(out[out.length - 1].at, 6000)
  })

  it('never moves faster than the limit, also across a cut', () => {
    for (let i = 1; i < out.length; i++) {
      const v = Math.abs(out[i].pos - out[i - 1].pos) / (out[i].at - out[i - 1].at)
      assert.ok(v <= MAX_SPEED + 0.02, `${v} at ${out[i].at}`)
    }
  })

  it('joins the cuts with a move instead of a jump', () => {
    // a ends at the bottom (0) and b starts at the top (100): around 2 s there is a ramp, no point at 2000 itself.
    assert.ok(!out.some(a => a.at === 2000))
    const before = out.filter(a => a.at < 2000).pop()!
    const after = out.find(a => a.at > 2000)!
    assert.ok(after.at - before.at >= 150)
  })

  it('joins bottom to bottom where both clips are at theirs: no flat spot at the cut', () => {
    // 143 strokes a minute, a cut every four strokes, on the bottoms; the second clip strokes at 150 slowed to fit.
    const p = 60 / 143
    const clips: Record<string, ReturnType<typeof strokesScript>> = { a: strokesScript(0, 60, 143), b: strokesScript(0, 60, 150, 4, 96) }
    const at = (i: number, video: string, from: number, rate: number): Cut => ({ ...cut(i * 4 * p, (i + 1) * 4 * p, video, from, rate), spm: 143 })
    const s = stitch([at(0, 'a', 10 * p, 1), at(1, 'b', 8, 143 / 150), at(2, 'a', 30 * p, 1)], v => clips[v])
    for (const seam of [4 * p * 1000, 8 * p * 1000]) {
      // One point at the cut, at the bottom, and the stroke keeps turning there: down into it, up out of it.
      const i = s.findIndex(a => Math.abs(a.at - seam) <= 1)
      assert.ok(i > 0, `no point at the cut (${seam})`)
      assert.ok(s[i].pos <= 5, `at the cut it is at ${s[i].pos}`)
      assert.ok(s[i - 1].pos >= 90 && s[i + 1].pos >= 90, `${s[i - 1].pos} ${s[i].pos} ${s[i + 1].pos}`)
    }
    // No held or doubled points anywhere: every move takes a while and goes somewhere.
    for (let i = 1; i < s.length; i++) {
      assert.ok(s[i].at - s[i - 1].at >= 20, `points ${s[i].at - s[i - 1].at} ms apart at ${s[i].at}`)
      assert.notEqual(s[i].pos, s[i - 1].pos, `held at ${s[i].at}`)
    }
  })

  it('gives a small disagreement at the cut only as much of the stroke as it needs', () => {
    // The second clip is 30 ms late: 14 of 100 up from its bottom at the cut.
    const a = strokesScript(0, 60, 143)
    const p = 60 / 143
    const s = stitch([{ ...cut(0, 4 * p, 'a', 10 * p) }, { ...cut(4 * p, 8 * p, 'a', 20 * p + 0.03) }], () => a)
    const seam = 4 * p * 1000
    const near = s.filter(x => Math.abs(x.at - seam) < 100)
    // Still nearly down to the bottom (not flattened at mid-stroke), over well under the full blend.
    assert.ok(Math.min(...near.map(x => x.pos)) <= 12, JSON.stringify(near))
    assert.ok(near[near.length - 1].at - near[0].at <= 60, JSON.stringify(near))
  })

  it('holds still for a clip without a script', () => {
    const s = stitch([cut(0, 2, 'none', 0)], () => [])
    assert.deepEqual(s, [{ at: 0, pos: 50 }, { at: 2000, pos: 50 }])
  })

  it('shortens a move that is too fast, keeping its time', () => {
    const s = limitSpeed([{ at: 0, pos: 0 }, { at: 50, pos: 100 }], 1)
    assert.deepEqual(s, [{ at: 0, pos: 0 }, { at: 50, pos: 50 }])
  })

  it('writes a funscript', () => {
    const f = JSON.parse(funscript([{ at: 0, pos: 10 }], 'x'))
    assert.equal(f.version, '1.0')
    assert.deepEqual(f.actions, [{ at: 0, pos: 10 }])
  })
})
