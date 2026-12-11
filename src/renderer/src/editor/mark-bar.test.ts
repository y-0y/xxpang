import { EditorSelection, EditorState } from '@codemirror/state'
import { describe, expect, it } from 'vitest'
import { markBar, markBarOpen, markControls, openMarkBar } from './mark-bar'

const at = (doc: string, from: number, to: number) =>
  EditorState.create({ doc, selection: EditorSelection.range(from, to), extensions: [markBarOpen] })

describe('markControls', () => {
  it('offers four colors and underline for a plain selection, no clear button', () => {
    const controls = markControls(at('读 Spark 文档', 2, 7))
    expect(controls.map((c) => c.id)).toEqual([
      'format.highlight',
      'format.highlightGreen',
      'format.highlightBlue',
      'format.highlightRed',
      'format.underline'
    ])
    expect(controls.some((c) => c.active)).toBe(false)
  })

  it('marks the styles already applied and adds a clear button', () => {
    const doc = '读 ==<u>Spark</u>== 文档'
    const controls = markControls(at(doc, doc.indexOf('Spark'), doc.indexOf('Spark') + 5))
    expect(controls.filter((c) => c.active).map((c) => c.id)).toEqual(['format.highlight', 'format.underline'])
    expect(controls.at(-1)?.id).toBe('format.highlightClear')
  })
})

describe('markBarOpen', () => {
  it('opens on request after a mouse selection and stays open while marking', () => {
    let state = at('读 Spark 文档', 2, 7)
    expect(state.field(markBarOpen)).toBe(false)
    state = state.update({ effects: openMarkBar.of(true) }).state
    expect(state.field(markBarOpen)).toBe(true)
    // Applying a highlight changes the text and keeps a selection: still open.
    state = state.update({ changes: { from: 2, to: 7, insert: '==Spark==' }, selection: EditorSelection.range(4, 9) }).state
    expect(state.field(markBarOpen)).toBe(true)
  })

  it('closes when the selection collapses or moves without a mark', () => {
    const open = at('读 Spark 文档', 2, 7).update({ effects: openMarkBar.of(true) }).state
    expect(open.update({ selection: EditorSelection.cursor(3) }).state.field(markBarOpen)).toBe(false)
    expect(open.update({ selection: EditorSelection.range(0, 4) }).state.field(markBarOpen)).toBe(false)
  })
})

describe('reading selection', () => {
  const doc = '前文\n\n甲段\n\n乙段\n\n后文'
  const state = EditorState.create({ doc, extensions: markBar(() => undefined) })
  const start = doc.indexOf('甲')
  const end = doc.indexOf('乙') + 2

  it('skips only the empty edges of a drag while keeping the reverse direction and inner break', () => {
    const tr = state.update({ selection: EditorSelection.range(end + 1, start - 1), userEvent: 'select.pointer' })
    expect(tr.newSelection.main.anchor).toBe(end)
    expect(tr.newSelection.main.head).toBe(start)
    expect(tr.newDoc.sliceString(start, end)).toBe('甲段\n\n乙段')
  })

  it('keeps intentional whole-document selections from the keyboard', () => {
    const tr = state.update({ selection: EditorSelection.range(0, doc.length), userEvent: 'select' })
    expect(tr.newSelection.main.to).toBe(doc.length)
  })
})
