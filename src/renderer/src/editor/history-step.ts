/**
 * Undo / redo that also works in reading mode. Reading mode is read-only so
 * typing can't change the note, but marks made there (highlight, underline)
 * are real edits and must be undoable. CodeMirror's undo refuses to run on a
 * read-only state, so the lock sits in a compartment that is lifted for the
 * one history step and put back right after.
 */
import { redo, undo, redoDepth, undoDepth } from '@codemirror/commands'
import { Compartment, EditorState, StateField, type Transaction } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'

/** Holds reading mode's `EditorState.readOnly`. */
export const readingLock = new Compartment()

// A reading session may undo its own annotations, never edits from a previous mode.
export const readingHistory = StateField.define<{ undo: number; redo: number }>({
  create: () => ({ undo: 0, redo: 0 }),
  update(counts, tr) {
    if (!tr.docChanged) return counts
    const delta = undoDepth(tr.state) - undoDepth(tr.startState)
    if (tr.isUserEvent('undo')) return { undo: Math.max(0, counts.undo - 1), redo: counts.redo + 1 }
    if (tr.isUserEvent('redo')) return { undo: counts.undo + 1, redo: Math.max(0, counts.redo - 1) }
    return { undo: Math.max(0, counts.undo + delta), redo: 0 }
  }
})

export function availableHistory(state: EditorState) {
  if (state.readOnly) return state.field(readingHistory, false) ?? { undo: 0, redo: 0 }
  return { undo: undoDepth(state), redo: redoDepth(state) }
}

const LOCKED = EditorState.readOnly.of(true)

/** The transactions for one history step (unlock, step, relock when read-only); null when there is nothing to do. */
export function historyStep(state: EditorState, dir: 'undo' | 'redo'): Transaction[] | null {
  const command = dir === 'undo' ? undo : redo
  let step: Transaction | null = null
  const capture = (target: EditorState) => command({ state: target, dispatch: (tr) => (step = tr) })
  if (!state.readOnly) {
    capture(state)
    return step ? [step] : null
  }
  if (!availableHistory(state)[dir]) return null
  const unlock = state.update({ effects: readingLock.reconfigure([]) })
  capture(unlock.state)
  if (!step) return null
  const relock = (step as Transaction).state.update({ effects: readingLock.reconfigure(LOCKED) })
  return [unlock, step, relock]
}

/** Runs one undo / redo step on the view; false when there was nothing to do. */
export function runHistoryStep(view: EditorView, dir: 'undo' | 'redo'): boolean {
  const steps = historyStep(view.state, dir)
  if (!steps) return false
  // An array, not separate arguments: several arguments are read as
  // transaction *specs* and merged into one, which loses the steps.
  view.dispatch(steps)
  return true
}
