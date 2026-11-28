import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { clipLevel, deckGains, heardAt, MAX_DECK_GAIN, readClipLevels } from '../src/mix.ts'
import { DEFAULT_SETTINGS, readSettings } from '../src/project.ts'

const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≉ ${b}`)

describe('clip sound', () => {
  it('is off by default, saved with the settings, held to 0–200%', () => {
    assert.equal(DEFAULT_SETTINGS.clipSound, 0)
    assert.equal(readSettings({}).clipSound, 0)
    assert.equal(readSettings({ clipSound: 0.35 }).clipSound, 0.35)
    assert.equal(readSettings({ clipSound: 1.5 }).clipSound, 1.5)
    assert.equal(readSettings({ clipSound: 7 }).clipSound, 2)
    assert.equal(readSettings({ clipSound: 'loud' }).clipSound, 0)
  })

  it('evens out only when asked, and settings saved before it read as off', () => {
    assert.equal(DEFAULT_SETTINGS.evenClips, false)
    assert.equal(readSettings({ clipSound: 0.6 }).evenClips, false)
    assert.equal(readSettings({ evenClips: true }).evenClips, true)
    assert.equal(readSettings({ evenClips: 'yes' }).evenClips, false)
  })

  it('sits under the song’s own volume and mute', () => {
    near(clipLevel(0.5, 0.8, false), 0.4)
    near(clipLevel(2, 0.5, false), 1)
    near(clipLevel(9, 1, false), 2)
    assert.equal(clipLevel(0.5, 0.8, true), 0)
    assert.equal(clipLevel(0, 1, false), 0)
  })

  it('is heard only from the decks on screen', () => {
    // Deck 2 shows; hidden and parked decks stay silent.
    assert.deepEqual(deckGains(4, [2], 0.6), [0, 0, 0.6, 0])
    // Two panels share it at equal power.
    const g = deckGains(4, [0, 3], 0.6)
    near(g[0], 0.6 / Math.SQRT2)
    near(g[3], 0.6 / Math.SQRT2)
    assert.equal(g[1] + g[2], 0)
    // Off, paused, or nothing on screen: all silent.
    assert.deepEqual(deckGains(3, [1], 0), [0, 0, 0])
    assert.deepEqual(deckGains(3, [], 0.5), [0, 0, 0])
  })

  it('takes each clip at its own level: muted is silent, one never set at full', () => {
    assert.deepEqual(deckGains(3, [0, 2], 1, [0, 1, 0.5]).map(x => Math.round(x * 1000) / 1000), [0, 0, 0.354])
    assert.equal(heardAt(undefined), 1)
    assert.equal(heardAt({ level: 0.4, muted: true }), 0)
    assert.equal(heardAt({ level: 0.4 }), 0.4)
    assert.equal(heardAt({ level: 1.6 }), 1.6)
  })

  it('goes past full: Clip sound and a clip’s own volume at 200% each, held under the most a deck gets', () => {
    near(deckGains(2, [0], 2, [1.5])[0], 3)
    near(deckGains(2, [1], 1.2)[1], 1.2)
    // Turned up and evened out on top: never past MAX_DECK_GAIN.
    assert.equal(deckGains(1, [0], 2, [20])[0], MAX_DECK_GAIN)
    assert.equal(deckGains(1, [0], 5, [1])[0], 2)
  })

  it('reads stored clip levels, keeping the volume of a muted one and leaving out the defaults', () => {
    assert.deepEqual(readClipLevels({ a: { level: 0.4, muted: true, title: 'A' }, b: { level: 1 }, c: { level: 'x' }, d: { level: 1, muted: true } }), { a: { level: 0.4, muted: true, title: 'A' }, d: { level: 1, muted: true } })
    assert.deepEqual(readClipLevels([1]), {})
  })

  it('keeps a clip turned up past 100%, up to 200%', () => {
    assert.deepEqual(readClipLevels({ a: { level: 1.5 }, b: { level: 3 }, c: { level: 1.004 } }), { a: { level: 1.5 }, b: { level: 2 } })
  })
})
