/**
 * A small undo stack: snapshots of what an edit changed, newest last, at
 * most `limit` of them. Pure; the app keeps one for cut and caption edits
 * (lock, another clip, never this bit, captions added, changed, removed).
 */

export interface Undo<T> {
  /** Remember the state before an edit, with what the edit was ("Caption removed"). */
  push: (state: T, label: string) => void
  /** The state before the last edit, and its label; null with nothing to undo. */
  undo: () => { state: T, label: string } | null
  /** What undo would undo, or null. */
  peek: () => string | null
  clear: () => void
  readonly size: number
}

export function createUndo<T>(limit = 30): Undo<T> {
  let stack: { state: T, label: string }[] = []
  return {
    push(state, label) {
      stack.push({ state, label })
      if (stack.length > limit)
        stack = stack.slice(-limit)
    },
    undo() {
      return stack.pop() ?? null
    },
    peek() {
      return stack.length ? stack[stack.length - 1].label : null
    },
    clear() {
      stack = []
    },
    get size() {
      return stack.length
    },
  }
}
