/**
 * Undo / redo that also works in reading mode. Reading mode is read-only so
 * typing can't change the note, but marks made there (highlight, underline)
 * are real edits and must be undoable. CodeMirror's undo refuses to run on a
 * read-only state, so the lock sits in a compartment that is lifted for the
 * one history step and put back right after.
 */
import { redo, undo } from '@codemirror/commands'
import { Compartment, EditorState, type Transaction } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'

/** Holds reading mode's `EditorState.readOnly`. */
export const readingLock = new Compartment()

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
