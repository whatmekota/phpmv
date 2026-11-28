import type { Cut } from '../src/planner.ts'
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { avcCodecs, captionLook, coverFor, EXPORT_SIZES, estimateBytes, fileBase, fitRect, isTall, onScreen, panelRect, pickFormat, shiftActions, sizesFor, wrapWords } from '../src/render.ts'

const cut = (start: number, end: number, video: string, from: number, rate = 1, extra: Partial<Cut> = {}): Cut =>
  ({ start, end, video, from, rate, bars: 1, ratio: 1, spm: 120, error: 0, ...extra })
const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≉ ${b}`)

describe('export: what is on screen', () => {
  const cuts = [
    cut(0, 2, 'a', 10),
    cut(2, 4, 'b', 30, 1.1),
    // A split screen: two panels starting together.
    cut(4, 6, 'c', 5, 1, { panel: 0, panels: 2 }),
    cut(4, 6, 'd', 50, 0.9, { panel: 1, panels: 2 }),
    // Half speed over its last second (a ramp into a drop).
    cut(6, 8, 'e', 0, 1, { ramp: [{ t: 7, m: 1 }, { t: 7.002, m: 0.5 }, { t: 7.998, m: 0.5 }, { t: 8, m: 1 }] }),
  ]

  it('says which clip, and where in it, at a moment of the song', () => {
    assert.deepEqual(onScreen(cuts, -0.5), [])
    const one = onScreen(cuts, 1.5)
    assert.equal(one.length, 1)
    assert.equal(one[0].video, 'a')
    near(one[0].at, 11.5)
    const two = onScreen(cuts, 3)
    assert.equal(two[0].video, 'b')
    near(two[0].at, 31.1)
  })

  it('shows a split screen’s panels together, each at its own place', () => {
    const s = onScreen(cuts, 5)
    assert.deepEqual(s.map(x => [x.video, x.panel, x.panels]), [['c', 0, 2], ['d', 1, 2]])
    near(s[0].at, 6)
    near(s[1].at, 50.9)
  })

  it('follows a speed ramp', () => {
    const [e] = onScreen(cuts, 7.75)
    // A second at full speed, then 0.75 s at half: 1.375 s into the clip.
    near(e.at, 1.375, 2e-3)
  })
})

describe('export: the file', () => {
  it('takes MP4 (H.264, AAC) where the recorder can, else WebM, else nothing', () => {
    const mp4 = pickFormat(m => m.startsWith('video/mp4;codecs=avc1.6400'), '1080p', 60)
    assert.equal(mp4?.ext, 'mp4')
    assert.equal(mp4?.mime, 'video/mp4;codecs=avc1.64002A,mp4a.40.2')
    const webm = pickFormat(m => m.startsWith('video/webm'), '720p', 30)
    assert.equal(webm?.ext, 'webm')
    assert.equal(webm?.mime, 'video/webm;codecs=vp9,opus')
    assert.equal(pickFormat(() => false, '720p', 30), null)
    assert.equal(pickFormat(null, '720p', 30), null)
    assert.equal(pickFormat(() => {
      throw new Error('no')
    }, '720p', 30), null)
  })

  it('sizes the file sensibly', () => {
    // A minute at 1080p30: 8 Mb/s of picture and 192 kb/s of sound, about 61 MB.
    near(estimateBytes(60, '1080p', 30) / 1e6, 61.44, 0.01)
    assert.ok(estimateBytes(60, '1080p', 60) > estimateBytes(60, '1080p', 30))
    assert.ok(estimateBytes(60, '720p', 30) < estimateBytes(60, '1080p', 30))
  })

  it('moves the script by the moment the file starts before the song', () => {
    assert.deepEqual(shiftActions([{ at: 0, pos: 10 }, { at: 500, pos: 90 }], 42), [{ at: 42, pos: 10 }, { at: 542, pos: 90 }])
    assert.deepEqual(shiftActions([{ at: 10, pos: 10 }, { at: 500, pos: 90 }], -20), [{ at: 480, pos: 90 }])
  })

  it('names files safely', () => {
    assert.equal(fileBase('PMV: song/remix?'), 'PMV song remix')
    assert.equal(fileBase('  '), 'phpmv')
  })
})

describe('export: the picture', () => {
  it('fits a clip whole, or fills the frame cropped', () => {
    const box = { x: 0, y: 0, w: 1920, h: 1080 }
    // A portrait 1080 × 1920 clip, whole: 607.5 px wide in the middle.
    const whole = fitRect(1080, 1920, box, false)
    near(whole.dh, 1080)
    near(whole.dw, 607.5)
    near(whole.dx, (1920 - 607.5) / 2)
    // Filling: the full width, a centred band of the clip's height.
    const fill = fitRect(1080, 1920, box, true)
    assert.deepEqual([fill.dx, fill.dy, fill.dw, fill.dh], [0, 0, 1920, 1080])
    near(fill.sw, 1080)
    near(fill.sh, 607.5)
    near(fill.sy, (1920 - 607.5) / 2)
  })

  it('lays split-screen panels side by side, or stacked in a portrait frame', () => {
    assert.deepEqual(panelRect(1920, 1080, 2, 3), { x: 1280, y: 0, w: 640, h: 1080 })
    assert.deepEqual(panelRect(1280, 720, 0, 1), { x: 0, y: 0, w: 1280, h: 720 })
    // Portrait: top to bottom. Three landscape clips stacked in 1080 × 1920 are each 1080 × 640, nearly 16:9.
    assert.deepEqual(panelRect(1080, 1920, 1, 3), { x: 0, y: 640, w: 1080, h: 640 })
    assert.deepEqual(panelRect(720, 1280, 1, 2), { x: 0, y: 640, w: 720, h: 640 })
  })

  it('has portrait sizes, at the H.264 level their pixels need', () => {
    assert.deepEqual(EXPORT_SIZES['1080x1920'], { width: 1080, height: 1920 })
    assert.deepEqual(EXPORT_SIZES['720x1280'], { width: 720, height: 1280 })
    assert.deepEqual(sizesFor('portrait'), ['720x1280', '1080x1920'])
    assert.deepEqual(sizesFor('landscape'), ['720p', '1080p'])
    assert.ok(isTall('1080x1920') && !isTall('1080p'))
    assert.deepEqual(avcCodecs('1080x1920', 30), avcCodecs('1080p', 30))
    assert.equal(estimateBytes(60, '1080x1920', 30), estimateBytes(60, '1080p', 30))
  })

  it('fills a portrait frame with portrait clips, and crops landscape ones only with Fill the frame', () => {
    // A portrait clip in a portrait frame fills it even with Fill the frame off.
    assert.equal(coverFor(false, false, true, true), true)
    assert.equal(coverFor(false, false, true, false), false)
    // In a landscape frame, as before: whole unless filling or a split screen's panel.
    assert.equal(coverFor(false, false, false, true), false)
    assert.equal(coverFor(false, true, false, true), true)
    assert.equal(coverFor(true, false, true, false), true)
    // A landscape clip cropped to the middle of 1080 × 1920: a centred band, 31.6% of its width.
    const f = fitRect(1920, 1080, { x: 0, y: 0, w: 1080, h: 1920 }, true)
    near(f.sw, 607.5)
    near(f.sx, (1920 - 607.5) / 2)
    near(f.sh, 1080)
  })

  it('brings captions in as the page does', () => {
    const start = captionLook('pop', 0)
    near(start.scale, 1.6)
    near(start.alpha, 0)
    assert.deepEqual(captionLook('pop', 300), { scale: 1, alpha: 1, dx: 0, dy: 0, rot: 0 })
    near(captionLook('flash', 72).alpha, 1)
    near(captionLook('flash', 162).alpha, 0.2)
    // Reduce flashing: a pop instead.
    near(captionLook('flash', 0, true).scale, 1.6)
    assert.equal(captionLook('pop', -5).alpha, 0)
  })

  it('wraps a caption to the frame', () => {
    const w = (s: string) => s.length * 10
    assert.deepEqual(wrapWords('GOOD GIRL KEEP GOING', 100, w), ['GOOD GIRL', 'KEEP GOING'])
    assert.deepEqual(wrapWords('ABCDEFGHIJKLMN', 50, w), ['ABCDE', 'FGHIJ', 'KLMN'])
  })
})
