import type { Caption } from '../src/captions.ts'
import type { Cut } from '../src/planner.ts'
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { CAPTION_DEFAULTS, dropIfEmpty } from '../src/captions.ts'
import { cutCounts, cutNumber, keyAction } from '../src/facts.ts'
import { createUndo } from '../src/undo.ts'

describe('undo', () => {
  it('gives back the states before, newest first, with what they were', () => {
    const u = createUndo<number>()
    assert.equal(u.undo(), null)
    u.push(1, 'Lock')
    u.push(2, 'Caption added')
    assert.equal(u.peek(), 'Caption added')
    assert.deepEqual(u.undo(), { state: 2, label: 'Caption added' })
    assert.deepEqual(u.undo(), { state: 1, label: 'Lock' })
    assert.equal(u.undo(), null)
  })

  it('keeps only the last few, and clears', () => {
    const u = createUndo<number>(3)
    for (let i = 0; i < 5; i++)
      u.push(i, `e${i}`)
    assert.equal(u.size, 3)
    assert.equal(u.undo()!.state, 4)
    u.clear()
    assert.equal(u.peek(), null)
  })

  it('maps Ctrl+Z (or Cmd+Z) and Delete, not while typing', () => {
    assert.equal(keyAction({ key: 'z', ctrlKey: true }, false), 'undo')
    assert.equal(keyAction({ key: 'Z', metaKey: true }, false), 'undo')
    assert.equal(keyAction({ key: 'z', ctrlKey: true, altKey: true }, false), null)
    assert.equal(keyAction({ key: 'z', ctrlKey: true }, true), null)
    assert.equal(keyAction({ key: 'Delete' }, false), 'delete')
    assert.equal(keyAction({ key: 'Backspace' }, false), 'delete')
    assert.equal(keyAction({ key: 'Backspace' }, true), null)
  })
})

describe('a caption left empty', () => {
  const cap = (id: string, text: string): Caption => ({ ...CAPTION_DEFAULTS, id, at: 1, text })

  it('goes when its editor closes, and only it', () => {
    const list = [cap('a', ''), cap('b', '  '), cap('c', 'GO')]
    assert.deepEqual(dropIfEmpty(list, 'a').map(c => c.id), ['b', 'c'])
    assert.deepEqual(dropIfEmpty(list, 'b').map(c => c.id), ['a', 'c'])
    assert.equal(dropIfEmpty(list, 'c').length, 3)
    assert.equal(dropIfEmpty(list, null).length, 3)
  })
})

describe('counting cuts', () => {
  const cut = (start: number, over: Partial<Cut> = {}): Cut => ({ start, end: start + 1, video: 'v', from: 0, rate: 1, bars: 1, ratio: 1, spm: 0, error: 0, ...over })
  // Two plain cuts, a split screen (2 panels at 2), and a flash part (two deck runs, 4 flash cuts).
  const shots = [cut(0), cut(1), cut(2, { panel: 0, panels: 2 }), cut(2, { panel: 1, panels: 2 }), cut(3, { lane: 0 }), cut(3, { lane: 1 })]
  const shown = [cut(0), cut(1), cut(2, { panel: 0 }), cut(2, { panel: 1 }), cut(3), cut(3.4), cut(3.8), cut(4.2)]

  it('says one number for cuts (panels together, deck runs not), and the clip changes', () => {
    assert.deepEqual(cutCounts(shots, shown), { cuts: 3, changes: 7 })
  })

  it('numbers a cut as it is counted', () => {
    assert.equal(cutNumber(shots, 1), 2)
    assert.equal(cutNumber(shots, 3), 3)
    assert.equal(cutNumber(shots, 4), 0)
  })
})
