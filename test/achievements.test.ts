import type { Project } from '../src/project.ts'
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { ACHIEVEMENTS, createPlayWatch, emptyFeats, madeKey, readFeats, standing } from '../src/achievements.ts'
import { DEFAULT_SETTINGS } from '../src/project.ts'

const project = (o: Partial<Project>): Project => ({ v: 1, id: 'p', name: 'p', savedAt: 1, settings: DEFAULT_SETTINGS, seed: 1, song: null, pmv: null, duration: 60, shots: [], cuts: [], captions: [], zones: [], pins: [], ...o })

describe('achievements', () => {
  it('are well formed', () => {
    const ids = ACHIEVEMENTS.map(a => a.id)
    assert.equal(new Set(ids).size, ids.length)
    for (const a of ACHIEVEMENTS) {
      assert.match(a.id, /^[a-z0-9-]+$/)
      assert.ok(a.icon && a.title && !a.description.endsWith('.'), a.id)
    }
    // standing() counts exactly the counted ones, and with everything done earns exactly the rest.
    const counted = ACHIEVEMENTS.filter(a => a.target).map(a => a.id).sort()
    const all = standing({ made: ['pmv:x'], fullPlays: 1, saved: 1 })
    assert.deepEqual(Object.keys(all.progress).sort(), counted)
    assert.deepEqual(all.earned.sort(), ids.filter(id => !counted.includes(id)).sort())
    assert.deepEqual(standing(emptyFeats()).earned, [])
  })

  it('count a PMV once per song, or per PMV re-videoed', () => {
    const song = { name: 'track.mp3', size: 4000 }
    assert.equal(madeKey({ song, pmv: 'v1' }, 'make'), 'song:track.mp3:4000')
    assert.equal(madeKey({ song, pmv: 'v1' }, 'revideo'), 'pmv:v1')
    assert.equal(madeKey({ song: null, pmv: null }, 'make'), null)
    const s = standing({ made: ['song:a:1', 'song:b:2'], fullPlays: 0, saved: 0 })
    assert.deepEqual(s.progress, { 'made-10': 2, 'made-25': 2 })
    assert.deepEqual(s.earned, ['first-pmv'])
  })

  it('count projects saved before 0.7.0', () => {
    const projects = [
      project({ song: { name: 'a.mp3', size: 1 } }),
      project({ id: 'q', song: { name: 'a.mp3', size: 1 } }),
      project({ id: 'r', pmv: 'v9', settings: { ...DEFAULT_SETTINGS, mode: 'revideo' } }),
    ]
    assert.deepEqual(readFeats(undefined, projects), { made: ['song:a.mp3:1', 'pmv:v9'], fullPlays: 0, saved: 3 })
    assert.deepEqual(readFeats({ made: ['song:b:2', 7], fullPlays: 2.5, saved: 9 }, projects), { made: ['song:b:2', 'song:a.mp3:1', 'pmv:v9'], fullPlays: 2, saved: 9 })
    assert.deepEqual(standing(readFeats(undefined, projects)).earned.sort(), ['first-pmv', 'keeper', 'revideo'])
  })

  it('hear only the song moving forward while the device follows', () => {
    const w = createPlayWatch()
    for (let t = 0; t <= 10; t += 0.25)
      w.tick(t, true)
    assert.equal(w.heard(), 10)
    w.tick(50, true) // a seek
    w.tick(50.25, false) // paused
    w.tick(60, true)
    w.tick(60.5, true)
    assert.equal(w.heard(), 10.5)
    w.reset()
    assert.equal(w.heard(), 0)
  })
})
