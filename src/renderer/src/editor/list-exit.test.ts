import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { EditorSelection, EditorState, type Transaction } from '@codemirror/state'
import { describe, expect, it } from 'vitest'
import { exitListWithBlankLine } from './list-exit'

/** Runs the command with the caret at `|` and returns the text with the new caret, or null if it passed. */
function enter(withCaret: string): string | null {
  const at = withCaret.indexOf('|')
  let state = EditorState.create({
    doc: withCaret.replace('|', ''),
    selection: EditorSelection.cursor(at),
    extensions: [markdown({ base: markdownLanguage })]
  })
  let handled = false
  const view = { state, dispatch: (tr: Transaction) => ((state = tr.state), (handled = true)) }
  exitListWithBlankLine(view as never)
  if (!handled) return null
  const head = state.selection.main.head
  return state.doc.sliceString(0, head) + '|' + state.doc.sliceString(head)
}

describe('leaving a list with Enter on an empty item', () => {
  it('leaves a blank line, so the next paragraph is not swallowed by the last item', () => {
    expect(enter('- 第一点\n- 第二点\n- |')).toBe('- 第一点\n- 第二点\n\n|')
    expect(enter('- [ ] 待办一\n- [ ] |')).toBe('- [ ] 待办一\n\n|')
    expect(enter('1. 有序一\n2. |')).toBe('1. 有序一\n\n|')
    expect(enter('* a\n* |\nafter')).toBe('* a\n\n|\nafter')
  })

  it('leaves everything else to the usual Markdown Enter', () => {
    expect(enter('- 第一点|')).toBeNull() // not empty: continue the list
    expect(enter('- a\n  - |')).toBeNull() // nested: outdent one level
    expect(enter('- |')).toBeNull() // a lone marker, no list above
    expect(enter('- a\n\n- |')).toBeNull() // already separated by a blank line
    expect(enter('- a\n- | ')).toBeNull() // caret not at the end of the line
    expect(enter('plain|')).toBeNull()
  })
})
