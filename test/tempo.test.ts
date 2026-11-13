import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { scaleTempo, strokeBand, strokeRate } from '../src/tempo.ts'
import { analysis } from './helpers.ts'

const downbeatTimes = (a: { beats: number[], barPos: number[] }) => a.beats.filter((_, i) => a.barPos[i] === 0)

describe('half the tempo', () => {
  const a = analysis(32, 160, t => -20 + (t % 4))
  const h = scaleTempo(a, 0.5)

  it('keeps every other beat, the downbeats and third beats', () => {
    assert.equal(h.bpm, 80)
    assert.equal(h.beats.length, Math.ceil(a.beats.length / 2))
    assert.ok(h.beats.every(t => a.beats.indexOf(t) % 2 === 0))
    assert.equal(h.energy.length, h.beats.length)
    assert.deepEqual(h.gaps, a.gaps)
  })

  it('makes every other old downbeat a new one, bars of four new beats', () => {
    const old = downbeatTimes(a)
    const now = downbeatTimes(h)
    assert.deepEqual(now, old.filter((_, i) => i % 2 === 0))
    assert.deepEqual(h.barPos.slice(0, 6), [0, 1, 2, 3, 0, 1])
  })

  it('takes the louder of each pair', () => {
    const i = a.beats.indexOf(h.beats[3])
    assert.equal(h.energy[3], Math.max(a.energy[i], a.energy[i + 1]))
  })

  it('keeps the downbeat phase when the song starts off the bar', () => {
    const b = { ...a, beats: a.beats.slice(1), energy: a.energy.slice(1), strength: a.strength.slice(1), centroid: a.centroid.slice(1), barPos: a.barPos.slice(1) }
    const hb = scaleTempo(b, 0.5)
    // The first kept beat is barPos 2 of the old grid (the off one, barPos 1, is dropped).
    assert.equal(hb.beats[0], a.beats[2])
    assert.ok(downbeatTimes(hb).every(t => downbeatTimes(a).includes(t)))
  })
})

describe('double the tempo', () => {
  const a = analysis(32, 80, () => -12, { gaps: [{ start: 12, end: 18 }] })
  const d = scaleTempo(a, 2)

  it('adds a beat between each pair, none in a gap', () => {
    assert.equal(d.bpm, 160)
    const added = d.beats.filter(t => !a.beats.includes(t))
    assert.ok(added.every(t => !(t >= 12 && t < 18)))
    const inGapPairs = a.beats.slice(0, -1).filter((t, i) => { const m = (t + a.beats[i + 1]) / 2; return m >= 12 && m < 18 }).length
    assert.equal(d.beats.length, 2 * a.beats.length - 1 - inGapPairs)
    assert.ok(d.beats.every((t, i) => i === 0 || t > d.beats[i - 1]))
  })

  it('keeps the old downbeats, a downbeat every four new beats', () => {
    const old = downbeatTimes(a)
    const now = downbeatTimes(d)
    assert.ok(old.every(t => now.includes(t)))
    // The new downbeats: the old ones and the old bars' third beats.
    assert.equal(now.length, a.barPos.filter(p => p === 0 || p === 2).length)
    assert.deepEqual(d.barPos.slice(0, 8), [0, 1, 2, 3, 0, 1, 2, 3])
  })

  it('halving it again gives the song back', () => {
    const plain = analysis(32, 80)
    const back = scaleTempo(scaleTempo(plain, 2), 0.5)
    assert.deepEqual(back.beats, plain.beats)
    assert.deepEqual(back.barPos, plain.barPos)
    assert.equal(back.bpm, 80)
  })

})

describe('strokes per beat', () => {
  it('strokes at the asked rate within the ceiling, else the nearest allowed', () => {
    assert.deepEqual(strokeRate(185, 1, 400), { spb: 1, rate: 185, limited: false })
    assert.deepEqual(strokeRate(185, 1, 150), { spb: 0.5, rate: 92.5, limited: true })
    assert.deepEqual(strokeRate(185, 2, 300), { spb: 1, rate: 185, limited: true })
    assert.deepEqual(strokeRate(60, 2, 150), { spb: 2, rate: 120, limited: false })
    assert.deepEqual(strokeRate(400, 0.5, 150), { spb: 0.25, rate: 100, limited: true })
  })

  it('asks music.script for a band around that rate', () => {
    const b = strokeBand(185)
    assert.ok(b.bandLo < 185 && b.bandHi > 185 && b.bandHi / b.bandLo < 1.3)
  })
})
