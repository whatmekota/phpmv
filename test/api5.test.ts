import type { MusicSection } from '../src/types.ts'
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { downbeats, placeCuts, refineCuts } from '../src/cuts.ts'
import { songFacts } from '../src/facts.ts'
import { PRESETS } from '../src/rules.ts'
import { profileClip, profileFromStrokes } from '../src/strokes.ts'
import { intensityTargets } from '../src/taste.ts'
import { scaleTempo } from '../src/tempo.ts'
import { analysis, strokesScript } from './helpers.ts'

/**
 * What playhound 2.2.4 (plugin API 5) adds, and that phpmv does the same
 * as before without it.
 */

// 120 bpm, a bar every 2 s, as loud all the way through: nothing for loudness to go by.
const flat = analysis(96, 120, () => -12)
const beatAt = (t: number) => flat.beats.findIndex(b => b >= t - 1e-6)
const sec = (start: number, end: number, kind: MusicSection['kind'], level = 0.5): MusicSection => ({ start, end, kind, level, beat: beatAt(start) })
const shaped = { ...flat, sections: [sec(0, 32, 'verse'), sec(32, 48, 'breakdown', 0.2), sec(48, 64, 'build', 0.5), sec(64, 96, 'drop', 0.9)], barConfidence: flat.beats.map(() => 0.8) }
const lengthsIn = (slots: { start: number, end: number }[], from: number, to: number) => slots.filter(s => s.start >= from - 1e-6 && s.end <= to + 1e-6).map(s => Math.round((s.end - s.start) * 100) / 100)

describe('a song\'s sections (playhound 2.2.4)', () => {
  it('are where the drops, breakdowns and builds come from, and without them phpmv finds its own', () => {
    const f = songFacts(shaped)
    assert.deepEqual(f.drops, [64])
    assert.deepEqual(f.breakdowns, [{ start: 32, end: 48 }])
    assert.deepEqual(f.builds, [{ start: 48, end: 64 }])
    const own = songFacts(analysis(96, 120, t => (t >= 32 && t < 48 ? -40 : -8)))
    assert.equal(own.sections, null)
    assert.deepEqual(own.builds, [])
    assert.equal(own.breakdowns.length, 1)
    assert.ok(own.drops.length === 1 && Math.abs(own.drops[0] - 48) < 1, `${own.drops}`)
    // One verse from end to end is no shape at all.
    assert.equal(songFacts({ ...flat, sections: [sec(0, 96, 'verse')] }).sections, null)
  })

  it('cut a drop short, a breakdown long and a build shorter as it goes, whatever the loudness', () => {
    const slots = placeCuts(shaped)
    assert.ok(lengthsIn(slots, 64, 96).every(l => l === 2), `drop: ${lengthsIn(slots, 64, 96)}`)
    assert.ok(lengthsIn(slots, 32, 48).every(l => l === 8), `breakdown: ${lengthsIn(slots, 32, 48)}`)
    const build = lengthsIn(slots, 48, 64)
    assert.ok(build[0] > build[build.length - 1], `build: ${build}`)
    for (let i = 1; i < build.length; i++)
      assert.ok(build[i] <= build[i - 1], `build: ${build}`)
    // A cut lands on the drop.
    assert.ok(refineCuts(shaped, slots, PRESETS.normal, { drops: songFacts(shaped).drops }).some(s => s.start === 64 && s.why === 'drop'))
  })

  it('leave the cuts to the loudness when told to, or when there are none', () => {
    const plain = placeCuts(flat).map(s => s.start)
    assert.deepEqual(placeCuts(shaped, { ...PRESETS.normal, sections: false }).map(s => s.start), plain)
    assert.notDeepEqual(placeCuts(shaped).map(s => s.start), plain)
  })

  it('say how hard each clip should go: hardest on the drop, calm in the breakdown, rising through the build', () => {
    const slots = placeCuts(shaped)
    const want = intensityTargets(slots, songFacts(shaped), 0.5)
    const at = (t: number) => want[slots.findIndex(s => t >= s.start && t < s.end)]
    assert.ok(at(65) >= 0.9)
    assert.ok(at(90) >= 0.8)
    assert.ok(at(40) <= 0.25)
    assert.ok(at(50) < at(62), `${at(50)} then ${at(62)}`)
    assert.ok(at(62) < at(65))
  })

  it('keep their place when the beats are halved or doubled', () => {
    for (const f of [0.5, 2] as const) {
      const a = scaleTempo(shaped, f)
      assert.equal(a.barConfidence!.length, a.beats.length)
      for (const s of a.sections!)
        assert.ok(Math.abs(a.beats[s.beat] - s.start) < 0.05, `${s.kind} at ${s.start}: beat ${a.beats[s.beat]}`)
    }
  })
})

describe('bar lines playhound isn\'t sure of', () => {
  // The tracker has every bar a beat late; playhound says it isn't sure of them from 32 s on.
  const off = { ...flat, barPos: flat.beats.map((_, i) => (i + 3) % 4) }
  const unsure = { ...off, barConfidence: off.beats.map(t => (t < 32 ? 0.8 : 0.1)), sections: [sec(0, 32, 'verse'), sec(32, 96, 'drop')] }

  it('are counted in fours from where the section starts instead', () => {
    const d = downbeats(unsure).map(i => unsure.beats[i])
    assert.ok(d.includes(0.5) && !d.includes(0), 'sure of them: as marked')
    assert.ok(d.includes(32) && d.includes(34) && !d.includes(32.5), d.filter(t => t >= 30 && t < 36).join(' '))
    // Without a word on it, the marks stand all the way.
    assert.ok(downbeats(off).map(i => off.beats[i]).includes(32.5))
  })

  it('are not called bar lines on the page', () => {
    const slots = refineCuts(unsure, placeCuts(unsure), PRESETS.normal)
    assert.ok(slots.filter(s => s.start >= 34).every(s => s.why !== 'bar'))
    assert.ok(slots.some(s => s.start < 30 && s.why === 'bar'))
  })
})

describe('a clip\'s strokes from playhound (library.strokes)', () => {
  /** What playhound's profile holds for a script of plain strokes: each bottom, top and next bottom. */
  function hostProfile(actions: { at: number, pos: number }[]) {
    const strokes: { at: number, top: number, end: number, depth: number }[] = []
    for (let i = 0; i + 2 < actions.length; i++) {
      const [lo, hi, next] = [actions[i], actions[i + 1], actions[i + 2]]
      if (lo.pos < hi.pos && next.pos < hi.pos && next.at - lo.at <= 4000)
        strokes.push({ at: lo.at, top: hi.at, end: next.at, depth: hi.pos - lo.pos })
    }
    return { duration: actions[actions.length - 1].at, spm: 0, strokes, tempo: [], tempoStep: 5000 }
  }

  it('gives the planner the same clip as its script does', () => {
    // 60 s at 120 a minute, a pause, 60 s at 150.
    const script = [...strokesScript(0, 60, 120, 5, 95), ...strokesScript(70, 130, 150, 5, 95)]
    const own = profileClip('a', script, 140)
    const host = profileFromStrokes('a', hostProfile(script), 140)
    assert.equal(host.strokes.length, own.strokes.length)
    assert.deepEqual(host.runs.map(r => [r.from, r.to, Math.round(r.period * 1000)]), own.runs.map(r => [r.from, r.to, Math.round(r.period * 1000)]))
    assert.deepEqual(host.chainEnd, own.chainEnd)
    assert.equal(host.duration, 140)
    for (let i = 0; i < own.strokes.length; i += 17) {
      assert.ok(Math.abs(host.strokes[i].start - own.strokes[i].start) < 0.002)
      assert.ok(Math.abs(host.strokes[i].amp - own.strokes[i].amp) <= 1)
    }
  })

  it('starts a stroke after a hold at the bottom where it leaves it', () => {
    // Down at 1 s, held there until 2 s, up by 2.25, down at 2.5: playhound has the bottom at 1 s and the top at 2.25.
    const p = profileFromStrokes('h', { duration: 4000, strokes: [{ at: 500, top: 750, end: 1000, depth: 90 }, { at: 1000, top: 2250, end: 2500, depth: 90 }, { at: 2500, top: 2750, end: 3000, depth: 90 }] }, null)
    assert.deepEqual(p.strokes.map(s => [s.start, s.end]), [[0.5, 1], [2, 2.5], [2.5, 3]])
    assert.equal(p.duration, 4)
  })
})
