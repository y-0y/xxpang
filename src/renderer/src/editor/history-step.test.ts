import { history } from '@codemirror/commands'
import { Compartment, EditorState } from '@codemirror/state'
import { describe, expect, it } from 'vitest'
import type { EditorView } from '@codemirror/view'
import { historyStep, readingHistory, readingLock, runHistoryStep } from './history-step'

function reading(doc: string) {
  return EditorState.create({ doc, extensions: [history(), readingHistory, readingLock.of(EditorState.readOnly.of(true))] })
}

function apply(state: EditorState, dir: 'undo' | 'redo') {
  const trs = historyStep(state, dir)
  return trs ? trs[trs.length - 1].state : null
}

describe('historyStep', () => {
  it('undoes and redoes a highlight made in read-only reading mode, then locks again', () => {
    const start = reading('读 Spark')
    const marked = start.update({ changes: { from: 2, to: 7, insert: '==Spark==' } }).state
    const undone = apply(marked, 'undo')!
    expect(undone.doc.toString()).toBe('读 Spark')
    expect(undone.readOnly).toBe(true)
    const redone = apply(undone, 'redo')!
    expect(redone.doc.toString()).toBe('读 ==Spark==')
    expect(redone.readOnly).toBe(true)
  })

  it('hands the view all steps as one array (separate arguments would be merged as specs)', () => {
    const marked = reading('读 Spark').update({ changes: { from: 2, to: 7, insert: '==Spark==' } }).state
    const calls: unknown[][] = []
    const view = { state: marked, dispatch: (...args: unknown[]) => calls.push(args) } as unknown as EditorView
    expect(runHistoryStep(view, 'undo')).toBe(true)
    expect(calls).toHaveLength(1)
    expect(calls[0]).toHaveLength(1)
    expect(Array.isArray(calls[0][0])).toBe(true)
    expect((calls[0][0] as { state: EditorState }[]).at(-1)!.state.doc.toString()).toBe('读 Spark')
  })

  it('protects edits and redo history from before reading mode', () => {
    const mode = new Compartment()
    const start = EditorState.create({ doc: 'A', extensions: [history(), mode.of([])] })
    const edited = start.update({ changes: { from: 1, insert: 'B' } }).state
    for (const state of [edited, apply(edited, 'undo')!]) {
      const locked = state.update({ effects: mode.reconfigure([readingHistory, readingLock.of(EditorState.readOnly.of(true))]) }).state
      expect(historyStep(locked, 'undo')).toBeNull()
      expect(historyStep(locked, 'redo')).toBeNull()
    }
  })

  it('works on an editable document and returns null when there is nothing to undo', () => {
    const state = EditorState.create({ doc: 'a', extensions: [history()] })
    expect(historyStep(state, 'undo')).toBeNull()
    const edited = state.update({ changes: { from: 1, insert: 'b' } }).state
    expect(apply(edited, 'undo')!.doc.toString()).toBe('a')
    expect(historyStep(reading('x'), 'undo')).toBeNull()
  })
})
