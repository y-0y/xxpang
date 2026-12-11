import type { Command } from '@codemirror/view'

/** An empty top-level list item: `- `, `* `, `+ `, `1. `, `1) `, with or without `[ ]`. */
const EMPTY_ITEM = /^([-*+]|\d+[.)])(\s+\[[ xX]\])?\s*$/

/**
 * Enter on an empty top-level list item ends the list with a blank line.
 * Markdown's own Enter only drops the marker, so text typed next sits right
 * under the last item and becomes part of it (lazy continuation) when read
 * or exported. Nested items, non-empty ones and lists already followed by a
 * blank line are left to the usual Markdown Enter.
 */
export const exitListWithBlankLine: Command = (view) => {
  const { state } = view
  const range = state.selection.main
  if (state.selection.ranges.length > 1 || !range.empty) return false
  const line = state.doc.lineAt(range.head)
  if (range.head !== line.to || !EMPTY_ITEM.test(line.text) || line.number === 1) return false
  if (!state.doc.line(line.number - 1).text.trim()) return false
  view.dispatch(
    state.update({
      changes: { from: line.from, to: line.to, insert: state.lineBreak },
      selection: { anchor: line.from + state.lineBreak.length },
      scrollIntoView: true,
      userEvent: 'input'
    })
  )
  return true
}
