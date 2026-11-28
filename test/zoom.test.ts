import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { apart, clampPps, fitPps, followScroll, MAX_PPS, pinchFactor, tickStep, visibleRange, wheelFactor, ZOOM_STEP, zoomAbout } from '../src/zoom.ts'

describe('the timeline\'s zoom', () => {
  it('fits the song, and goes no further out or in than that and MAX_PPS', () => {
    const fit = fitPps(1002, 200)
    assert.equal(fit, 5)
    assert.equal(clampPps(1, fit), 5)
    assert.equal(clampPps(10_000, fit), MAX_PPS)
    // A clip of a song shorter than the view at MAX_PPS: its fit is the most.
    assert.equal(clampPps(10_000, 600), 600)
  })

  it('keeps the moment under the pointer where it is', () => {
    const fit = 5
    const before = { pps: 10, scrollLeft: 300 }
    const x = 250
    const t = (before.scrollLeft + x) / before.pps
    const after = zoomAbout(before.pps, 2, before.scrollLeft, x, fit)
    assert.equal(after.pps, 20)
    assert.ok(Math.abs((after.scrollLeft + x) / after.pps - t) < 1e-9)
    // Out past the fit: held there, and never scrolled before the start.
    const out = zoomAbout(6, 0.1, 10, 500, fit)
    assert.equal(out.pps, 5)
    assert.ok(out.scrollLeft >= 0)
  })

  it('zooms a step a wheel notch, finer for a trackpad, and by the fingers for a pinch', () => {
    assert.ok(Math.abs(wheelFactor(-100) - ZOOM_STEP) < 1e-9)
    assert.ok(Math.abs(wheelFactor(100) - 1 / ZOOM_STEP) < 1e-9)
    assert.ok(wheelFactor(-4) > 1 && wheelFactor(-4) < 1.02)
    assert.ok(Math.abs(wheelFactor(-3, 1) - ZOOM_STEP) < 0.02)
    assert.equal(pinchFactor(100, 150), 1.5)
    assert.equal(pinchFactor(0, 150), 1)
  })

  it('labels ticks as densely as there is room for', () => {
    assert.equal(tickStep(5), 15)
    assert.equal(tickStep(40), 2)
    assert.equal(tickStep(300), 0.5)
    assert.equal(tickStep(0.05), 1200)
  })

  it('knows what is in view, with some either side, within the song', () => {
    assert.deepEqual(visibleRange(1000, 500, 10, 600), { from: 75, to: 175 })
    assert.deepEqual(visibleRange(0, 500, 10, 60), { from: 0, to: 60 })
  })

  it('draws detail once it can be told apart', () => {
    assert.equal(apart(0.5, 10), false)
    assert.equal(apart(0.5, 20), true)
  })

  it('turns the page as the playhead nears the right edge, and stays put before', () => {
    assert.equal(followScroll(500, 0, 1000), null)
    assert.equal(followScroll(980, 0, 1000), 980 - 80)
    assert.equal(followScroll(100, 500, 1000), 20)
    assert.equal(followScroll(5000, 0, 1000, 3000), 3000)
  })
})
