import type { Cut } from '../src/planner.ts'
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { energyBins, keyAction, neighbourShot, poolAdvice, songFacts } from '../src/facts.ts'
import { DEFAULT_SETTINGS, projectSignature } from '../src/project.ts'
import { analysis } from './helpers.ts'

describe('song facts', () => {
  // Loud, a breakdown with no beat at 30–40 s, the drop back in at 40 s.
  const a = analysis(80, 150, t => (t < 30 ? -6 : t < 40 ? -30 : -5), { gaps: [{ start: 30, end: 40 }] })

  it('finds the breakdown and the drop after it', () => {
    const f = songFacts(a)
    assert.equal(f.breakdowns.length, 1)
    assert.ok(Math.abs(f.breakdowns[0].start - 30) < 0.5 && Math.abs(f.breakdowns[0].end - 40) < 0.5)
    assert.equal(f.drops.length, 1)
    assert.ok(Math.abs(f.drops[0] - 40) < 0.5, `${f.drops}`)
    assert.equal(f.clarity, 'clear')
  })

  it('counts a long quiet stretch with a beat as a breakdown', () => {
    const quiet = analysis(60, 120, t => (t >= 20 && t < 32 ? -32 : -6))
    assert.equal(songFacts(quiet).breakdowns.length, 1)
  })

  it('draws the energy, nothing in the breakdown', () => {
    const bins = energyBins(a, 80)
    assert.equal(bins.length, 80)
    assert.ok(bins.slice(31, 39).every(x => x === 0))
    assert.ok(bins.slice(5, 25).every(x => x > 0.3))
  })
})

describe('pool advice', () => {
  it('says when there are no clips, too few, or few for the length', () => {
    assert.equal(poolAdvice(0, 200)!.level, 'error')
    assert.equal(poolAdvice(2, 200)!.level, 'warn')
    assert.equal(poolAdvice(10, 600)!.level, 'warn')
    assert.equal(poolAdvice(40, 240), null)
  })
})

describe('keys', () => {
  it('maps the page keys, never while typing or with a modifier, never Esc', () => {
    assert.equal(keyAction({ key: ' ' }, false), 'play')
    assert.equal(keyAction({ key: 'R' }, false), 'reshuffle')
    assert.equal(keyAction({ key: 'l' }, false), 'lock')
    assert.equal(keyAction({ key: 'ArrowRight' }, false), 'next')
    assert.equal(keyAction({ key: ' ' }, true), null)
    assert.equal(keyAction({ key: 'r', ctrlKey: true }, false), null)
    assert.equal(keyAction({ key: 'Escape' }, false), null)
    assert.equal(keyAction({ key: 'm' }, false), 'mute')
    assert.equal(keyAction({ key: 'M', shiftKey: true }, false), 'muteMusic')
    assert.equal(keyAction({ key: ']' }, false), 'clipLouder')
    assert.equal(keyAction({ key: 'u' }, false), 'like')
    assert.equal(keyAction({ key: 'D' }, false), 'ban')
    assert.equal(keyAction({ key: 'ArrowUp' }, false), 'louder')
    assert.equal(keyAction({ key: '-' }, false), 'quieter')
    assert.equal(keyAction({ key: 'ArrowDown' }, true), null)
  })
})

describe('moving between cuts', () => {
  const cut = (start: number, lane?: number): Cut => ({ start, end: start + 2, video: 'v', from: 0, rate: 1, bars: 1, ratio: 1, spm: 0, error: 0, ...(lane !== undefined ? { lane } : {}) })
  const shots = [cut(0), cut(4, 1), cut(2), cut(4, 0), cut(8)]

  it('goes in time order, deck runs that start together in deck order', () => {
    assert.equal(neighbourShot(shots, 0, 1), 2)
    assert.equal(neighbourShot(shots, 2, 1), 3)
    assert.equal(neighbourShot(shots, 3, 1), 1)
    assert.equal(neighbourShot(shots, 1, -1), 3)
    assert.equal(neighbourShot(shots, 4, 1), 4)
  })

  it('starts from the playhead with none selected', () => {
    assert.equal(neighbourShot(shots, -1, 1, 3), 2)
  })
})

describe('unsaved changes', () => {
  it('changes with the cuts, the seed and the settings, not with the same again', () => {
    const shots = [{ start: 0, end: 2, video: 'a', from: 1, rate: 1, bars: 1, ratio: 1, spm: 0, error: 0 }]
    const sig = projectSignature(DEFAULT_SETTINGS, 1, shots)
    assert.equal(projectSignature(DEFAULT_SETTINGS, 1, structuredClone(shots)), sig)
    assert.notEqual(projectSignature(DEFAULT_SETTINGS, 2, shots), sig)
    assert.notEqual(projectSignature({ ...DEFAULT_SETTINGS, fill: false }, 1, shots), sig)
    assert.notEqual(projectSignature(DEFAULT_SETTINGS, 1, [{ ...shots[0], locked: true }]), sig)
  })
})
