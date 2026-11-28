import type { Cue, Transitions } from '../src/fx.ts'
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { FLASH_CAP, FX_PRESETS, fxPresetOf, readTransitions, scheduleFx } from '../src/fx.ts'

/** A cut every `step` seconds for `n` cuts; every fourth on a bar line; a break before cut 10. */
function cues(n: number, step: number, flash = false): Cue[] {
  return Array.from({ length: n }, (_, i) => ({ start: i * step, energy: (i % 5) / 4, downbeat: i % 4 === 0, afterBreak: i === 10, flash }))
}

const only = (kind: keyof Transitions['fx'], over: Partial<Transitions> = {}): Transitions => {
  const t = readTransitions(FX_PRESETS.none)
  t.fx[kind] = { on: true, strength: 0.8, ms: 120 }
  return { ...t, ...over }
}

describe('transitions', () => {
  it('none does nothing, and the first cut never has one', () => {
    assert.ok(scheduleFx(cues(20, 1), FX_PRESETS.none, 1).every(x => !x.length))
    assert.deepEqual(scheduleFx(cues(5, 1), only('zoom'), 1)[0], [])
  })

  it('picks the cuts: every one, bar lines, the drop, by chance', () => {
    const c = cues(40, 1)
    const n = (t: Transitions) => scheduleFx(c, t, 1).filter(x => x.length).length
    assert.equal(n(only('zoom')), 39)
    assert.equal(n(only('zoom', { when: 'downbeat' })), 9)
    assert.deepEqual(scheduleFx(c, only('zoom', { when: 'drop' }), 1).map((x, i) => (x.length ? i : -1)).filter(i => i >= 0), [10])
    const some = n(only('zoom', { when: 'chance', chance: 0.5 }))
    assert.ok(some > 8 && some < 32, `${some}`)
  })

  it('never flashes more than 3 times a second, strobes counting twice', () => {
    for (const kind of ['flash', 'strobe'] as const) {
      const c = cues(200, 0.12, true)
      const out = scheduleFx(c, only(kind), 3)
      for (let i = 0; i < c.length; i++) {
        let count = 0
        for (let j = 0; j < c.length; j++) {
          if (c[j].start > c[i].start - 1 && c[j].start <= c[i].start)
            count += out[j].filter(f => f.kind === 'flash').length + 2 * out[j].filter(f => f.kind === 'strobe').length
        }
        assert.ok(count <= FLASH_CAP, `${kind}: ${count} in the second up to ${c[i].start}`)
      }
      assert.ok(out.filter(x => x.length).length >= 20)
    }
  })

  it('keeps the strobe for flash cuts', () => {
    assert.ok(scheduleFx(cues(30, 1, false), only('strobe'), 1).every(x => !x.length))
    assert.ok(scheduleFx(cues(30, 1, true), only('strobe'), 1).some(x => x.length))
  })

  it('reduces flashing on request, or when the system asks for less motion', () => {
    const t: Transitions = { ...FX_PRESETS.hard }
    for (const out of [scheduleFx(cues(60, 0.5, true), { ...t, reduceFlashing: true }, 1), scheduleFx(cues(60, 0.5, true), t, 1, true)]) {
      const kinds = new Set(out.flat().map(f => f.kind))
      assert.ok(!kinds.has('flash') && !kinds.has('strobe') && !kinds.has('shake'))
      assert.ok(kinds.size > 0)
    }
  })

  it('mixes one effect per cut (now and then a second that goes with it), or plays them all together', () => {
    const t = { ...FX_PRESETS.club }
    const mixed = scheduleFx(cues(60, 1), t, 2)
    assert.ok(mixed.every(x => x.length <= 2))
    assert.ok(mixed.some(x => x.length === 1) && mixed.some(x => x.length === 2))
    assert.ok(scheduleFx(cues(30, 1), { ...t, mix: false, when: 'every' }, 2).some(x => x.length > 1))
    // Never two that change the cut itself (a crossfade with a wipe, a dip with a zoom through).
    const main = new Set(['fade', 'wipe', 'through', 'blur', 'dip', 'glitch', 'leak'])
    for (const x of scheduleFx(cues(200, 1), { ...FX_PRESETS.smooth, when: 'every' }, 5))
      assert.ok(x.filter(f => main.has(f.kind)).length <= 1, x.map(f => f.kind).join('+'))
  })

  it('picks soft effects for calm music and hard ones for loud', () => {
    const t = readTransitions({ ...FX_PRESETS.none, mix: true, followMusic: false, fx: { ...FX_PRESETS.none.fx, fade: { on: true, strength: 0.6, ms: 200 }, flash: { on: true, strength: 0.6, ms: 120 } } })
    const quiet = Array.from({ length: 300 }, (_, i) => ({ start: i * 2, energy: 0.05, downbeat: true, afterBreak: false, flash: false }))
    const loud = quiet.map(c => ({ ...c, energy: 0.95 }))
    const share = (cs: Cue[]) => scheduleFx(cs, t, 9).flat().filter(f => f.kind === 'fade').length / scheduleFx(cs, t, 9).flat().length
    assert.ok(share(quiet) > 0.65, `${share(quiet)}`)
    assert.ok(share(loud) < 0.35, `${share(loud)}`)
  })

  it('keeps an effect within the cuts around it: a blend shorter than a flash cut, a lead-in within the cut before', () => {
    const t = readTransitions({ ...FX_PRESETS.none, fx: { ...FX_PRESETS.none.fx, fade: { on: true, strength: 1, ms: 400 }, through: { on: true, strength: 1, ms: 400 } } })
    const short = [0, 0.4, 0.8, 1.2].map(start => ({ start, energy: 0.5, downbeat: true, afterBreak: false, flash: true, len: 0.4, prevLen: 0.4 }))
    for (const list of scheduleFx(short, t, 1).slice(1)) {
      for (const f of list) {
        const pre = f.kind === 'through' ? 0.5 : 0
        assert.ok(f.ms * (1 - pre) <= 400 * 0.9 + 1e-9, `${f.kind} ${f.ms}`)
        assert.ok(f.ms * pre <= 400 * 0.9 + 1e-9)
        if (f.kind === 'fade')
          assert.ok(f.ms <= 0.6 * 400 + 1e-9, `${f.ms}`)
      }
    }
  })

  it('follows the music: louder, stronger', () => {
    const out = scheduleFx(cues(10, 1), only('zoom'), 1)
    assert.ok(out[4][0].strength > out[1][0].strength)
    const flat = scheduleFx(cues(10, 1), only('zoom', { followMusic: false }), 1)
    assert.equal(flat[4][0].strength, flat[1][0].strength)
  })

  it('reads its presets back as themselves, Custom when changed', () => {
    for (const [id, t] of Object.entries(FX_PRESETS))
      assert.equal(fxPresetOf(readTransitions(JSON.parse(JSON.stringify(t)))), id)
    assert.equal(fxPresetOf({ ...FX_PRESETS.subtle, when: 'every' }), 'custom')
    // Reduce flashing is the viewer's, not the look's.
    assert.equal(fxPresetOf({ ...FX_PRESETS.club, reduceFlashing: true }), 'club')
    const r = readTransitions({ fx: { flash: { on: true, strength: 9, ms: 5 } } })
    assert.deepEqual(r.fx.flash, { on: true, strength: 1, ms: 50 })
  })
})
