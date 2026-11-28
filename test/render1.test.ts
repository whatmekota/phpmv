import type { FxPlay } from '../src/fx.ts'
import type { Cut } from '../src/planner.ts'
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { cameraAt, cameraKeys, camWindow, maxZoom, moves, phrases, STILL_CAM } from '../src/camera.ts'
import { avcCodec, hevcCodec, keyBefore } from '../src/demux.ts'
import { beatFx, beatHits, FX_PRESETS, readTransitions } from '../src/fx.ts'
import { fxLook, isPlain, SHUTTER } from '../src/look.ts'
import { frameCount, offlineSpans, speedLabel, upcoming } from '../src/offline.ts'
import { blendOut, frameFor, groupAt, heardSpans, leadIn, sceneAt } from '../src/scene.ts'

const cut = (start: number, end: number, video: string, from: number, rate = 1, extra: Partial<Cut> = {}): Cut =>
  ({ start, end, video, from, rate, bars: 1, ratio: 1, spm: 120, error: 0, lane: 0, ...extra })
const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≉ ${b}`)
const fx = (kind: FxPlay['kind'], ms = 200, strength = 1, seed = 1): FxPlay => ({ kind, ms, strength, seed })

describe('transitions: how they look', () => {
  it('a flash is brightest on the cut and gone by its end, a strobe flashes twice', () => {
    const f = [fx('flash', 120)]
    near(fxLook({ post: f, postMs: 0 }).flash, 0.9)
    assert.ok(fxLook({ post: f, postMs: 60 }).flash < 0.3)
    assert.equal(fxLook({ post: f, postMs: 120 }).flash, 0)
    const s = [fx('strobe', 120)]
    assert.ok(fxLook({ post: s, postMs: 0 }).flash > 0.8)
    assert.ok(fxLook({ post: s, postMs: 55 }).flash < 0.05)
    assert.ok(fxLook({ post: s, postMs: 61 }).flash > 0.7)
  })

  it('a zoom punch starts in and settles, blurred while it moves fast', () => {
    const z = [fx('zoom', 200)]
    const a = fxLook({ post: z, postMs: 0 })
    const b = fxLook({ post: z, postMs: 100 })
    near(a.cur.scale, 1.16)
    assert.ok(b.cur.scale > 1 && b.cur.scale < a.cur.scale)
    assert.ok(a.zoomBlur > b.zoomBlur && b.zoomBlur > 0)
    assert.ok(isPlain(fxLook({ post: z, postMs: 200 })))
  })

  it('a zoom through goes into the old shot before the cut and out of the new one after, fastest at the cut', () => {
    const z = [fx('through', 240)]
    // 120 ms before the cut it starts; at the cut both sides are at their deepest.
    const before = fxLook({ pre: z, preMs: 60 })
    const atCut = fxLook({ pre: z, preMs: 0 })
    const after = fxLook({ post: z, postMs: 0 })
    assert.ok(before.cur.scale > 1 && before.cur.scale < atCut.cur.scale)
    near(atCut.cur.scale, after.cur.scale, 1e-9)
    assert.ok(atCut.zoomBlur >= before.zoomBlur)
    assert.ok(isPlain(fxLook({ pre: z, preMs: 121 })))
  })

  it('a whip pan slides the old shot out and the new one in as one strip, blurred along', () => {
    const w = [fx('blur', 200, 1, 2)]
    const pre = fxLook({ pre: w, preMs: 20, next: true })
    assert.equal(pre.mode, 'slide')
    assert.equal(pre.otherIs, 'next')
    // The two shots side by side, a width apart.
    near(pre.other.dx - pre.cur.dx, 1000 * Math.sign(pre.other.dx - pre.cur.dx), 1e-9)
    const post = fxLook({ post: w, postMs: 20, prev: true })
    assert.equal(post.otherIs, 'prev')
    near(Math.abs(post.cur.dx - post.other.dx), 1000, 1e-9)
    assert.ok(Math.abs(post.blurX) > 50)
    assert.ok(isPlain(fxLook({ post: w, postMs: 100, prev: true })))
  })

  it('a crossfade and a luma wipe need the shot before, and run from it to the new one', () => {
    const f = [fx('fade', 200)]
    assert.equal(fxLook({ post: f, postMs: 50 }).mode, 'none')
    const a = fxLook({ post: f, postMs: 0, prev: true })
    const b = fxLook({ post: f, postMs: 150, prev: true })
    assert.equal(a.mode, 'fade')
    near(a.mix, 1)
    assert.ok(b.mix < 0.2)
    const w = [fx('wipe', 300, 0.5)]
    const w0 = fxLook({ post: w, postMs: 0, prev: true })
    const w1 = fxLook({ post: w, postMs: 299, prev: true })
    assert.equal(w0.mode, 'luma')
    assert.ok(w0.mix <= 0 && w1.mix >= 1, `${w0.mix} ${w1.mix}`)
  })

  it('a dip to black is black on the cut', () => {
    const d = [fx('dip', 250)]
    near(fxLook({ pre: d, preMs: 0 }).dark, 1)
    near(fxLook({ post: d, postMs: 0 }).dark, 1)
    assert.ok(fxLook({ pre: d, preMs: 100 }).dark < 0.5)
    assert.equal(fxLook({ post: d, postMs: 100 }).dark, 0)
  })

  it('a shake moves the picture and never shows the frame’s edges', () => {
    const s = [fx('shake', 180, 1, 7)]
    for (let ms = 0; ms < 180; ms += 9) {
      const L = fxLook({ post: s, postMs: ms })
      // Zoomed in by at least twice the shift (both sides covered).
      assert.ok(L.cur.scale >= 1 + 2 * Math.abs(L.cur.dx) / 1000 - 1e-9, `${ms}: ${L.cur.scale} ${L.cur.dx}`)
    }
    assert.ok(Math.abs(fxLook({ post: s, postMs: 20 }).blurX) > 0)
  })

  it('a glitch jumps between patterns, and an RGB split and leak fade out', () => {
    const g = [fx('glitch', 240, 1, 3)]
    const a = fxLook({ post: g, postMs: 10 })
    const b = fxLook({ post: g, postMs: 60 })
    assert.ok(a.glitch > b.glitch && b.glitch > 0)
    assert.notEqual(a.glitchSeed, b.glitchSeed)
    assert.ok(fxLook({ post: [fx('rgb', 160)], postMs: 0 }).chroma > fxLook({ post: [fx('rgb', 160)], postMs: 100 }).chroma)
    const l = [fx('leak', 400)]
    assert.ok(fxLook({ pre: l, preMs: 0 }).leak > fxLook({ pre: l, preMs: 100 }).leak)
    assert.ok(fxLook({ post: l, postMs: 0 }).leakAt < fxLook({ post: l, postMs: 200 }).leakAt)
  })

  it('the beat effects pulse on every beat, harder on harder beats', () => {
    const hits = [{ t: 1, s: 1 }, { t: 1.5, s: 0.3 }]
    const beat = [fx('bounce', 200, 1), fx('pulse', 180, 1)]
    const on = fxLook({ beat, hits, t: 1 })
    const soft = fxLook({ beat, hits, t: 1.5 })
    const between = fxLook({ beat, hits, t: 1.3 })
    assert.ok(on.cur.scale > soft.cur.scale && soft.cur.scale > 1)
    assert.ok(on.chroma > soft.chroma)
    near(between.cur.scale, 1)
    // The bounce leads in a moment before its beat.
    assert.ok(fxLook({ beat, hits, t: 0.985 }).cur.scale > 1)
  })

  it('works out the motion blur over a shutter’s time', () => {
    assert.equal(SHUTTER, 30)
  })
})

describe('transitions: beat effects', () => {
  it('play only when on, and not the bounce when the system asks for less motion', () => {
    const t = readTransitions(FX_PRESETS.smooth)
    assert.deepEqual(beatFx(t).map(f => f.kind), ['bounce'])
    assert.deepEqual(beatFx(t, true), [])
    assert.deepEqual(beatFx(FX_PRESETS.glitch, true).map(f => f.kind), ['pulse'])
  })

  it('weigh each beat by its loudness and punch', () => {
    const h = beatHits([0, 0.5, 1, 1.5], [-30, -10, -10, -10], [1, 1, 1.5, 0.5], new Set([0, 2]))
    assert.equal(h.length, 4)
    assert.ok(h[0].s < h[1].s)
    assert.ok(h[2].s > h[1].s && h[1].s > h[3].s)
    assert.ok(h.every(x => x.s >= 0 && x.s <= 1))
  })
})

describe('camera moves', () => {
  const long = cut(10, 18, 'clip-a', 30, 1, { bars: 4 })

  it('move only long cuts, in two-bar phrases', () => {
    assert.ok(moves(long, 0.5))
    assert.ok(!moves(cut(0, 1.5, 'b', 0), 0.5))
    assert.ok(!moves(long, 0))
    assert.equal(phrases(long), 2)
    assert.equal(phrases(cut(0, 12, 'h', 0, 1, { bars: 0 })), 3)
    assert.deepEqual(cameraAt(cut(0, 1, 'b', 0), 0.5, 1), STILL_CAM)
  })

  it('stay within their zoom and room, and change direction between phrases', () => {
    for (const v of ['a', 'b', 'c', 'd', 'e', 'f', 'g']) {
      const c = cut(0, 16, v, 12, 1, { bars: 8 })
      const keys = cameraKeys(c, 1)
      assert.equal(keys.length, 5)
      for (const k of keys) {
        assert.ok(k.zoom >= 1 - 1e-9 && k.zoom <= maxZoom(1) + 1e-9, `${v} ${k.zoom}`)
        assert.ok(Math.abs(k.x) <= 1 && Math.abs(k.y) <= 1)
      }
      assert.ok(keys.some((k, i) => i > 0 && (Math.abs(k.zoom - keys[i - 1].zoom) > 1e-3 || Math.abs(k.x - keys[i - 1].x) > 1e-3 || Math.abs(k.y - keys[i - 1].y) > 1e-3)))
    }
  })

  it('move smoothly, the same way every time for the same piece', () => {
    let last = cameraAt(long, 10, 0.7)
    for (let t = 10.02; t < 18; t += 0.02) {
      const c = cameraAt(long, t, 0.7)
      assert.ok(Math.abs(c.zoom - last.zoom) < 0.01 && Math.abs(c.x - last.x) < 0.02 && Math.abs(c.y - last.y) < 0.02)
      last = c
    }
    assert.deepEqual(cameraAt(long, 13.3, 0.7), cameraAt({ ...long }, 13.3, 0.7))
  })

  it('zoom into the part of the picture shown, never past its edges', () => {
    const w = { sx: 0, sy: 0, sw: 1920, sh: 1080 }
    const z = camWindow(w, 1920, 1080, { zoom: 1.2, x: 1, y: -1 })
    near(z.sw, 1600)
    near(z.sh, 900)
    near(z.sx, 320)
    near(z.sy, 0)
    // A landscape clip cropped to portrait: it may pan into what the crop leaves out.
    const crop = { sx: 656.25, sy: 0, sw: 607.5, sh: 1080 }
    const pan = camWindow(crop, 1920, 1080, { zoom: 1.1, x: 1, y: 0 })
    assert.ok(pan.sx > crop.sx && pan.sx + pan.sw <= 1920)
    assert.deepEqual(camWindow(w, 1920, 1080, STILL_CAM), w)
  })
})

describe('what is on screen, and the fast export’s schedule', () => {
  const cuts = [
    cut(0, 2, 'a', 10, 1, { lane: 0 }),
    cut(2, 4, 'b', 30, 1.1, { lane: 1 }),
    cut(4, 6, 'c', 5, 1, { lane: 2, panel: 0, panels: 2 }),
    cut(4, 6, 'd', 50, 0.9, { lane: 3, panel: 1, panels: 2 }),
    cut(6, 8, 'e', 0, 1, { lane: 0, ramp: [{ t: 7, m: 1 }, { t: 7.002, m: 0.5 }, { t: 7.998, m: 0.5 }, { t: 8, m: 1 }] }),
  ]
  const list: FxPlay[][] = [[], [fx('fade', 300)], [fx('blur', 200)], [], [fx('dip', 250)]]

  it('finds the group, a split screen’s panels together', () => {
    assert.equal(groupAt(cuts, -1), null)
    assert.deepEqual(groupAt(cuts, 4.5), { first: 2, n: 2 })
  })

  it('keeps the shot before on during a blend, and the next one coming in during a slide', () => {
    const a = sceneAt(cuts, list, 2.1)
    assert.deepEqual(a.prev, { first: 0, n: 1 })
    near(a.postMs, 100, 1e-6)
    assert.equal(sceneAt(cuts, list, 2.4).prev, null)
    // A whip pan into the split screen: half its 200 ms before the cut.
    const b = sceneAt(cuts, list, 3.95)
    assert.deepEqual(b.next, { first: 2, n: 2 })
    assert.equal(b.pre.length, 1)
    assert.equal(sceneAt(cuts, list, 3.8).next, null)
    // A dip leads in 60% of its length, without needing the next shot.
    const c = sceneAt(cuts, list, 5.9)
    assert.equal(c.pre[0]?.kind, 'dip')
    assert.equal(c.next, null)
    assert.equal(leadIn([fx('dip', 250)]), 150)
    assert.equal(blendOut([fx('fade', 300), fx('flash', 100)]), 300)
    // A clip that came on late: its transition still plays whole.
    near(sceneAt(cuts, list, 2.2, { first: 1, n: 1 }, 2.15).postMs, 50, 1e-6)
  })

  it('draws a frame from what is there: the shot, and the other only when all of it is', () => {
    const src = (i: number) => ({ src: {} as never, vw: 1920, vh: 1080, slot: cuts[i].lane! })
    const o = { width: 1280, height: 720, fill: true, camera: 0, flashColor: '#fff' }
    const f = frameFor(cuts, sceneAt(cuts, list, 2.1), 2.1, src, o)
    assert.equal(f.cur.length, 1)
    assert.equal(f.look.mode, 'fade')
    assert.equal(f.other?.length, 1)
    const none = frameFor(cuts, sceneAt(cuts, list, 2.1), 2.1, i => (i === 0 ? null : src(i)), o)
    assert.equal(none.look.mode, 'none')
    assert.equal(none.other, null)
    const split = frameFor(cuts, sceneAt(cuts, list, 5), 5, src, o)
    assert.deepEqual(split.cur.map(l => l.box), [{ x: 0, y: 0, w: 640, h: 720 }, { x: 640, y: 0, w: 640, h: 720 }])
    const tall = frameFor(cuts, sceneAt(cuts, list, 5), 5, src, { ...o, width: 720, height: 1280 })
    assert.deepEqual(tall.cur.map(l => l.box.y), [0, 640])
  })

  it('counts the frames, and gets the next cuts ready ahead', () => {
    assert.equal(frameCount(8, 30), 240)
    assert.equal(frameCount(8.01, 30), 241)
    assert.deepEqual(upcoming(cuts, 3.5, 0.6), [2, 3])
    assert.deepEqual(upcoming(cuts, 0, 1), [])
  })

  it('mixes the clips’ sound by what is on screen, each at its speed and ramp', () => {
    const spans = offlineSpans(cuts, 7.5)
    assert.deepEqual(spans.map(s => [s.start, s.end, s.cuts]), [[0, 2, [0]], [2, 4, [1]], [4, 6, [2, 3]], [6, 7.5, [4]]])
    near(spans[1].from[0], 30)
    near(spans[1].to[0], 32.2)
    assert.deepEqual(spans[1].rates[0], [[2, 1.1, false]])
    const ramp = spans[3].rates[0]
    assert.deepEqual(ramp.map(r => r[0]), [6, 7, 7.002, 7.5])
    near(ramp[2][1], 0.5)
    near(ramp[3][1], 0.5)
    assert.equal(heardSpans(cuts).length, 4)
  })

  it('says how fast it goes', () => {
    assert.equal(speedLabel(3.42), '3.4× real time')
    assert.equal(speedLabel(1), 'about real time')
    assert.equal(speedLabel(12.6), '13× real time')
  })
})

describe('reading MP4s', () => {
  it('names the codecs as WebCodecs wants them', () => {
    assert.equal(avcCodec(Uint8Array.from([1, 0x4D, 0x40, 0x2A])), 'avc1.4d402a')
    // An HEVC Main 10 at level 5.1 (tier main), constraints 0x90.
    const hvcC = Uint8Array.from([1, 0x02, 0x20, 0x00, 0x00, 0x00, 0x90, 0, 0, 0, 0, 0, 153])
    assert.equal(hevcCodec(hvcC), 'hvc1.2.4.L153.90')
  })

  it('starts decoding at the keyframe before a moment', () => {
    const s = [0, 1, 2, 3, 4, 5].map(i => ({ offset: 0, size: 1, time: i, duration: 1, key: i % 2 === 0 }))
    assert.equal(keyBefore(s, 3.5), 2)
    assert.equal(keyBefore(s, 0), 0)
    assert.equal(keyBefore(s, 9), 4)
  })
})
