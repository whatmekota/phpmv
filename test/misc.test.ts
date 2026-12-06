import type { Cut } from '../src/planner.ts'
import type { LibraryVideo } from '../src/types.ts'
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { filterPool, folders, looksLikePmv, NO_FILTER, parseTags } from '../src/pool.ts'
import { DEFAULT_SETTINGS, MAX_PROJECTS, parseProject, parseProjects, readSettings, upsert } from '../src/project.ts'
import { clock, correction, cutIndexAt, prerollFrom, sourceTimeAt, window } from '../src/schedule.ts'

const cut = (start: number, end: number, video = 'a', from = 10, rate = 1): Cut => ({ start, end, video, from, rate, bars: 1, ratio: 1, spm: 120, error: 0 })

describe('schedule', () => {
  const cuts = [cut(0, 2), cut(2, 4, 'b'), cut(4, 6, 'c', 30, 1.1)]

  it('finds the cut playing', () => {
    assert.equal(cutIndexAt(cuts, -1), -1)
    assert.equal(cutIndexAt(cuts, 0), 0)
    assert.equal(cutIndexAt(cuts, 1.999), 0)
    assert.equal(cutIndexAt(cuts, 2), 1)
    assert.equal(cutIndexAt(cuts, 99), 2)
  })

  it('says where in its clip a cut is', () => {
    assert.ok(Math.abs(sourceTimeAt(cuts[2], 5) - 31.1) < 1e-9)
  })

  it('lists the cuts to have ready', () => {
    assert.deepEqual(window(cuts, 1, 2), [1, 2])
    assert.deepEqual(window(cuts, -1, 1), [0])
  })

  it('parks a clip early by the preroll, unless that is before its start', () => {
    assert.ok(Math.abs(prerollFrom(cuts[2], 0.3)! - 29.67) < 1e-9)
    assert.equal(prerollFrom(cut(0, 1, 'a', 0.1), 0.3), null)
  })

  it('bends speed for small drift, seeks for large', () => {
    assert.deepEqual(correction(0.01), { seek: false, factor: 1 })
    assert.ok(correction(0.1).factor < 1)
    assert.ok(correction(-0.1).factor > 1)
    assert.equal(correction(0.5).seek, true)
    // 60 ms late: on screen it closes within about half a second, hidden (before its cut) faster still.
    const late = (bend: number, seconds: number) => {
      let drift = -0.06
      for (let t = 0; t < seconds; t += 1 / 60)
        drift += (correction(drift, 0.25, bend).factor - 1) / 60
      return Math.abs(drift)
    }
    assert.ok(late(0.12, 0.5) < 0.02, `${late(0.12, 0.5)}`)
    assert.ok(late(0.5, 0.3) < 0.025, `${late(0.5, 0.3)}`)
    assert.ok(Math.abs(correction(-0.2).factor - 1) <= 0.12 + 1e-9)
  })

  it('formats a clock', () => {
    assert.equal(clock(65.27, true), '1:05.2')
    assert.equal(clock(5), '0:05')
  })
})

function video(id: string, over: Partial<LibraryVideo> = {}): LibraryVideo {
  return {
    id,
    title: id,
    path: `Videos/${id}.mp4`,
    durationS: 100,
    width: 1920,
    height: 1080,
    sizeBytes: 1,
    hasScript: true,
    starred: false,
    intensity: null,
    playlists: [],
    plays: 0,
    finishes: 0,
    watchedMin: 0,
    lastPlayedAt: null,
    tags: [],
    sourceUrl: null,
    ...over,
  }
}

describe('pool', () => {
  const lib = [
    video('a', { tags: ['blowjob', 'pov'], starred: true }),
    video('b', { tags: ['pov'], path: 'Videos/sub/b.mp4', playlists: ['Best'] }),
    video('c', { width: 1080, height: 1920, path: 'Other/c.mp4' }),
    video('d', { hasScript: false }),
    video('e', { width: null, height: null }),
  ]
  const ids = (v: LibraryVideo[]) => v.map(x => x.id).join('')

  it('takes scripted videos only', () => {
    assert.equal(ids(filterPool(lib, NO_FILTER)), 'abce')
  })

  it('filters by tags, any or all', () => {
    assert.equal(ids(filterPool(lib, { ...NO_FILTER, tags: ['pov', 'blowjob'] })), 'ab')
    assert.equal(ids(filterPool(lib, { ...NO_FILTER, tags: ['pov', 'blowjob'], tagMode: 'all' })), 'a')
  })

  it('filters by playlist, folder (with subfolders), stars', () => {
    assert.equal(ids(filterPool(lib, { ...NO_FILTER, playlist: 'Best' })), 'b')
    assert.equal(ids(filterPool(lib, { ...NO_FILTER, folder: 'Videos' })), 'abe')
    assert.equal(ids(filterPool(lib, { ...NO_FILTER, folder: 'Videos/sub' })), 'b')
    assert.equal(ids(filterPool(lib, { ...NO_FILTER, starred: true })), 'a')
  })

  it('filters by shape, letting unknown sizes through', () => {
    assert.equal(ids(filterPool(lib, { ...NO_FILTER, shape: 'portrait' })), 'ce')
    assert.equal(ids(filterPool(lib, { ...NO_FILTER, shape: 'landscape' })), 'abe')
  })

  it('leaves out what it is told to', () => {
    assert.equal(ids(filterPool(lib, NO_FILTER, new Set(['a', 'c']))), 'be')
  })

  it('lists folders with their parents', () => {
    assert.deepEqual(folders(lib), ['Other', 'Videos', 'Videos/sub'])
  })

  it('reads typed tags', () => {
    assert.deepEqual(parseTags(' POV, blowjob,,pov '), ['pov', 'blowjob'])
  })

  it('spots a PMV', () => {
    assert.ok(looksLikePmv(video('x', { title: 'Best PMV 2024' })))
    assert.ok(looksLikePmv(video('x', { tags: ['pmv'] })))
    assert.ok(!looksLikePmv(video('x', { title: 'pmvx' })))
  })
})

describe('projects', () => {
  const good = {
    v: 1,
    id: 'p1',
    name: 'Mine',
    savedAt: 5,
    settings: { mode: 'revideo', pace: 'frantic', nudge: 9 },
    seed: 3,
    song: null,
    pmv: 'pmv.mp4',
    duration: 6,
    cuts: [cut(2, 4, 'b'), cut(0, 2), { start: 'x' }],
  }

  it('reads a saved project, dropping what is damaged', () => {
    const p = parseProject(good)!
    assert.equal(p.cuts.length, 2)
    assert.equal(p.cuts[0].start, 0)
    assert.equal(p.settings.mode, 'revideo')
    // 0.1.0's pace and nudge become rules: frantic's, with the nudge held to its range, so Custom.
    assert.equal(p.settings.rules.intenseBeats, 2)
    assert.equal(p.settings.rules.nudge, 0.25)
    assert.equal(p.settings.pace, 'custom')
    // Cuts saved before decks get them in turn, each its own planned cut.
    assert.deepEqual(p.cuts.map(c => c.lane), [0, 1])
    assert.equal(p.shots.length, 2)
    assert.equal(p.settings.fill, DEFAULT_SETTINGS.fill)
  })

  it('refuses one with no cuts, or nothing to play them to', () => {
    assert.equal(parseProject({ ...good, cuts: [] }), null)
    assert.equal(parseProject({ ...good, pmv: null }), null)
    assert.equal(parseProject('nope'), null)
    assert.deepEqual(parseProjects({}), [])
  })

  it('fills settings in from the defaults', () => {
    assert.deepEqual(readSettings(undefined), DEFAULT_SETTINGS)
    assert.equal(readSettings({ pool: { tags: ['POV', 3] } }).pool.tags[0], 'pov')
    // Use every video: off unless saved on, and kept in a project.
    assert.equal(DEFAULT_SETTINGS.pool.useAll, false)
    assert.equal(readSettings({ pool: { useAll: 'yes' } }).pool.useAll, false)
    assert.equal(parseProject({ ...good, settings: { pool: { useAll: true } } })!.settings.pool.useAll, true)
  })

  it('keeps the newest projects', () => {
    let list = parseProjects([])
    for (let i = 0; i < MAX_PROJECTS + 5; i++)
      list = upsert(list, { ...parseProject(good)!, id: `p${i}`, savedAt: i })
    assert.equal(list.length, MAX_PROJECTS)
    assert.equal(list[0].id, `p${MAX_PROJECTS + 4}`)
    list = upsert(list, { ...list[3], savedAt: 1e9 })
    assert.equal(list.length, MAX_PROJECTS)
    assert.equal(list[0].savedAt, 1e9)
  })
})
