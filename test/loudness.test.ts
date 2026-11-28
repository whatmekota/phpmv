import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { combineLoudness, dbWords, EVEN_FLOOR, EVEN_MAX_BOOST_DB, EVEN_MAX_CUT_DB, EVEN_TARGET, evenGain, gatedLoudness, lufsOf, makeupUndo, readMeasured, softClip, softClipCurve, stretchKey, trimMeasured } from '../src/loudness.ts'

const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≉ ${b}`)
/** The mean square a block at `lufs` has. */
const ms = (lufs: number) => 10 ** ((lufs + 0.691) / 10)
const db = (gain: number) => 20 * Math.log10(gain)

describe('loudness', () => {
  it('reads a steady stretch as its blocks’ level', () => {
    near(gatedLoudness([ms(-20), ms(-20), ms(-20)])!, -20)
    near(lufsOf(ms(-31.5)), -31.5)
  })

  it('leaves out silence and pauses: a quiet gap doesn’t pull a clip’s level down', () => {
    // Three loud blocks and two near-silent ones (under the relative gate), plus true silence.
    near(gatedLoudness([ms(-15), ms(-15), ms(-15), ms(-40), ms(-45), 0, ms(-80)])!, -15)
    // Blocks within 10 LU of the rest all count.
    const l = gatedLoudness([ms(-15), ms(-20)])!
    assert.ok(l < -15 && l > -20)
  })

  it('says null for a silent stretch or a clip with no sound', () => {
    assert.equal(gatedLoudness([]), null)
    assert.equal(gatedLoudness([0, 0, ms(-75)]), null)
    assert.equal(gatedLoudness([Number.NaN]), null)
  })

  it('weighs a clip’s stretches by their length, leaving silent ones out', () => {
    near(combineLoudness([{ lufs: -20, secs: 4 }, { lufs: -20, secs: 1 }])!, -20)
    // 3 s at -10 and 1 s at -30: the loud one dominates.
    const l = combineLoudness([{ lufs: -10, secs: 3 }, { lufs: -30, secs: 1 }])!
    assert.ok(l > -11.3 && l < -11.2, String(l))
    near(combineLoudness([{ lufs: null, secs: 5 }, { lufs: -25, secs: 2 }])!, -25)
    assert.equal(combineLoudness([{ lufs: null, secs: 5 }]), null)
    assert.equal(combineLoudness([]), null)
  })
})

describe('evening out', () => {
  it('brings a clip to the target, up or down', () => {
    near(db(evenGain(EVEN_TARGET)), 0)
    near(db(evenGain(EVEN_TARGET - 6)), 6)
    near(db(evenGain(EVEN_TARGET + 5)), -5)
  })

  it('turns a quiet clip up at most 12 dB, and a loud one down at most 12 dB', () => {
    near(db(evenGain(-35)), EVEN_MAX_BOOST_DB)
    near(db(evenGain(EVEN_TARGET + 30)), -EVEN_MAX_CUT_DB)
  })

  it('leaves a near-silent clip as it is, and turns a very quiet one up less, never jumping', () => {
    assert.equal(evenGain(EVEN_FLOOR), 1)
    assert.equal(evenGain(-65), 1)
    const a = db(evenGain(EVEN_FLOOR + 6))
    assert.ok(a > 0 && a < EVEN_MAX_BOOST_DB, String(a))
    // Quieter never ends up louder than a louder clip does.
    let prev = Number.NEGATIVE_INFINITY
    for (let l = -70; l <= 0; l += 0.5) {
      const out = l + db(evenGain(l))
      assert.ok(out >= prev - 1e-9, `at ${l}`)
      prev = out
    }
  })

  it('does nothing for a clip not measured or silent', () => {
    assert.equal(evenGain(null), 1)
    assert.equal(evenGain(undefined), 1)
    assert.equal(evenGain(Number.NaN), 1)
  })

  it('says a gain in dB', () => {
    assert.equal(dbWords(2), '+6 dB')
    assert.equal(dbWords(0.5), '−6 dB')
    assert.equal(dbWords(1), '0 dB')
  })
})

describe('measurements kept', () => {
  it('are kept by fingerprint and stretch, to a tenth of a second', () => {
    assert.equal(stretchKey('v1:9:ab', 12.345, 20.04), 'v1:9:ab@12.3+7.7')
    assert.equal(stretchKey('fp', 3, 3), 'fp@3.0+0.0')
  })

  it('read back what is readable, silence included', () => {
    assert.deepEqual(readMeasured({ a: { l: -20.5, at: 5 }, b: { l: null, at: 1 }, c: { l: 'x' }, d: 7, e: { l: -9 } }), { a: { l: -20.5, at: 5 }, b: { l: null, at: 1 }, e: { l: -9, at: 0 } })
    assert.deepEqual(readMeasured(null), {})
    assert.deepEqual(readMeasured([1]), {})
  })

  it('keep the newest', () => {
    const m = { a: { l: -1, at: 1 }, b: { l: -2, at: 3 }, c: { l: -3, at: 2 } }
    assert.deepEqual(Object.keys(trimMeasured(m, 2)).sort(), ['b', 'c'])
    assert.equal(trimMeasured(m, 5), m)
  })
})

describe('the limiter', () => {
  it('undoes the compressor’s own make-up gain', () => {
    // threshold -2 dB, ratio 20: full-range gain -1.9 dB, make-up +1.14 dB, undone.
    near(db(makeupUndo(-2, 20)), -1.14, 1e-9)
    assert.equal(makeupUndo(0, 20), 1)
  })

  it('leaves the sound as it is under the knee and never passes full scale', () => {
    assert.equal(softClip(0.5), 0.5)
    assert.equal(softClip(-0.9), -0.9)
    for (const x of [0.95, 1, 1.5, 2, 10]) {
      assert.ok(softClip(x) <= 1 && softClip(x) > 0.9, String(x))
      near(softClip(-x), -softClip(x))
    }
    assert.ok(softClip(1.5) > softClip(1.2))
  })

  it('makes a WaveShaper curve over ±range', () => {
    const c = softClipCurve(5, 2)
    assert.equal(c.length, 5)
    near(c[2], 0)
    near(c[4], softClip(2), 1e-6)
    near(c[0], -softClip(2), 1e-6)
    near(c[3], 0.9 + 0.1 * Math.tanh(1), 1e-6)
  })
})
