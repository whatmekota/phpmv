import type { Slot } from '../src/cuts.ts'
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { beatIntensity, downbeats, MAX_CUT_S, MIN_CUT_S, placeCuts } from '../src/cuts.ts'
import { beatsFor, PRESETS } from '../src/rules.ts'
import { analysis } from './helpers.ts'

function contiguous(slots: Slot[], duration: number) {
  assert.equal(slots[0].start, 0)
  for (let i = 1; i < slots.length; i++)
    assert.ok(Math.abs(slots[i].start - slots[i - 1].end) < 1e-9, `slot ${i} starts where ${i - 1} ends`)
  assert.ok(Math.abs(slots[slots.length - 1].end - duration) < 1e-9)
}

const onDownbeat = (t: number, bpm: number) => {
  const bar = (60 / bpm) * 4
  return Math.abs(t / bar - Math.round(t / bar)) < 0.01
}

describe('intensity', () => {
  it('follows loudness, against the track', () => {
    const a = analysis(60, 120, t => (t < 30 ? -24 : -8))
    const x = beatIntensity(a)
    assert.ok(x[10] < 0.35)
    assert.ok(x[100] > 0.65)
  })

  it('does not blow up small swings in a song loud throughout', () => {
    const a = analysis(60, 120, t => (t < 30 ? -9 : -7))
    const x = beatIntensity(a)
    assert.ok(x[100] - x[10] < 0.3)
  })
})

describe('cut placement', () => {
  it('covers the whole song, cut after cut', () => {
    const a = analysis(61.3, 120, t => (t < 30 ? -24 : -8))
    contiguous(placeCuts(a), 61.3)
  })

  it('cuts on downbeats', () => {
    const a = analysis(64, 120, t => (t < 32 ? -24 : -8))
    const slots = placeCuts(a)
    for (const s of slots.slice(1, -1))
      assert.ok(onDownbeat(s.start, 120), `${s.start} on a bar line`)
  })

  it('cuts shorter when the music is louder', () => {
    const a = analysis(64, 120, t => (t < 32 ? -26 : -6))
    const slots = placeCuts(a)
    const calm = slots.filter(s => s.end <= 30).map(s => s.end - s.start)
    const loud = slots.filter(s => s.start >= 34).map(s => s.end - s.start)
    const avg = (v: number[]) => v.reduce((x, y) => x + y, 0) / v.length
    assert.ok(avg(calm) >= 2 * avg(loud), `calm ${avg(calm)} vs loud ${avg(loud)}`)
    assert.ok(loud.every(d => Math.abs(d - 2) < 0.01), 'one bar at 120 bpm')
  })

  it('keeps cuts on the phrase: 4-bar cuts start on multiples of four bars', () => {
    const a = analysis(64, 120, () => -30, { energy: [] })
    a.energy = a.beats.map(() => -30)
    const slots = placeCuts(a, PRESETS.calm)
    for (const s of slots.filter(x => x.bars === 4))
      assert.ok(Math.abs((s.start / 8) - Math.round(s.start / 8)) < 0.01, `${s.start}`)
  })

  it('lands a cut on a drop', () => {
    // Quiet until 18 s (bar 9 starts at 18), then loud: a 4-bar cut from bar 8 must stop at bar 9.
    const a = analysis(40, 120, t => (t < 18 ? -30 : -5))
    const slots = placeCuts(a)
    assert.ok(slots.some(s => Math.abs(s.start - 18) < 0.01), slots.map(s => s.start).join(' '))
  })

  it('holds one shot through a gap with no rhythm', () => {
    const a = analysis(60, 120, () => -12, { gaps: [{ start: 20, end: 28 }] })
    const slots = placeCuts(a)
    const held = slots.filter(s => s.inGap)
    assert.ok(held.length >= 1)
    assert.ok(held.every(s => s.start >= 19.9 && s.end <= 28.1))
    assert.ok(held.reduce((x, s) => x + s.end - s.start, 0) >= 7.9)
  })

  it('stays within the length limits, also at a slow tempo and when frantic', () => {
    for (const [bpm, pace] of [[62, 'calm'], [128, 'normal'], [174, 'frantic']] as const) {
      const a = analysis(90, bpm, t => -30 + (t % 30))
      for (const s of placeCuts(a, PRESETS[pace])) {
        assert.ok(s.end - s.start <= MAX_CUT_S + 1e-6, `${bpm} ${pace}: ${s.end - s.start}`)
        assert.ok(s.end - s.start >= MIN_CUT_S - 1e-6)
      }
    }
  })

  it('splits half bars when frantic and loud', () => {
    const a = analysis(40, 100, t => (t < 20 ? -30 : -4))
    const slots = placeCuts(a, PRESETS.frantic)
    assert.ok(slots.some(s => s.bars === 0.5))
  })

  it('holds a long intro before the first bar', () => {
    const base = analysis(40, 120)
    const shift = 5
    const a = { ...base, beats: base.beats.map(t => t + shift).filter(t => t < 40) }
    a.energy = a.beats.map(() => -12)
    a.strength = a.beats.map(() => 1)
    a.barPos = a.beats.map((_, i) => i % 4)
    const slots = placeCuts(a)
    assert.equal(slots[0].start, 0)
    assert.ok(slots[0].inGap)
    assert.equal(slots[0].end, shift)
  })

  it('makes the beats stopping a held stretch, not one long bar', () => {
    const base = analysis(40, 120)
    const keep = base.beats.map((t, i) => ({ t, i })).filter(({ t }) => t < 12 || t >= 24)
    const a = { ...base, beats: keep.map(k => k.t), energy: keep.map(() => -12), strength: keep.map(() => 1), barPos: keep.map(k => k.i % 4) }
    const slots = placeCuts(a)
    assert.ok(slots.every(s => s.end - s.start <= MAX_CUT_S + 1e-6))
    assert.ok(slots.some(s => s.inGap && s.start >= 12 && s.end <= 24))
  })

  it('folds a bar cut short by a jump in the bar count into the one before', () => {
    const a = analysis(40, 120)
    // 0 1 2 3 | 0 1 | 0 1 2 3 …: the second bar has two beats.
    a.barPos = a.beats.map((_, i) => (i < 4 ? i : i < 6 ? i - 4 : (i - 6) % 4))
    const slots = placeCuts(a)
    assert.ok(slots.every(s => s.inGap || s.end - s.start >= 1.99), slots.map(s => (s.end - s.start).toFixed(2)).join(' '))
  })

  it('makes no 3-bar cuts', () => {
    for (let k = 0; k < 6; k++) {
      const a = analysis(60, 120, t => (t < 10 + k * 2 ? -30 : -6))
      assert.ok(placeCuts(a, PRESETS.calm).every(s => s.bars !== 3))
    }
  })

  it('falls back to every fourth beat when bar lines are unclear', () => {
    const a = analysis(20, 120, () => -12, { confidence: 0.05 })
    assert.deepEqual(downbeats(a).slice(0, 3), [0, 4, 8])
  })

  it('gives each slot its beats and their period', () => {
    const a = analysis(32, 120)
    const slots = placeCuts(a)
    for (const s of slots.filter(x => !x.inGap)) {
      assert.ok(Math.abs(s.beatPeriod - 0.5) < 0.01)
      assert.equal(s.beats.length, Math.round((s.end - s.start) / 0.5))
    }
  })
})

describe('beats per cut', () => {
  it('shortens with intensity at every pace', () => {
    for (const pace of ['calm', 'normal', 'frantic'] as const)
      assert.ok(beatsFor(0.95, PRESETS[pace]) < beatsFor(0.1, PRESETS[pace]))
  })
})
