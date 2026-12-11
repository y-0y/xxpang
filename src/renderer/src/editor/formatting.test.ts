import { EditorSelection, EditorState, type TransactionSpec } from '@codemirror/state'
import { describe, expect, it } from 'vitest'
import { insertCodeBlock, insertLink, setHeading, toggleBlock, toggleWrap } from './formatting'

function make(doc: string, ...ranges: [number, number][]): EditorState {
  return EditorState.create({
    doc,
    selection: EditorSelection.create(ranges.map(([a, h]) => EditorSelection.range(a, h))),
    extensions: [EditorState.allowMultipleSelections.of(true)]
  })
}

function apply(state: EditorState, spec: TransactionSpec) {
  const next = state.update(spec).state
  const main = next.selection.main
  return { doc: next.doc.toString(), from: main.from, to: main.to }
}

describe('toggleWrap', () => {
  it('inserts an empty pair around the cursor', () => {
    const state = make('ab', [1, 1])
    expect(apply(state, toggleWrap(state, '**'))).toEqual({ doc: 'a****b', from: 3, to: 3 })
  })

  it('wraps and unwraps a selection, keeping it selected', () => {
    const state = make('hello', [0, 5])
    const wrapped = apply(state, toggleWrap(state, '**'))
    expect(wrapped).toEqual({ doc: '**hello**', from: 2, to: 7 })
    const again = make(wrapped.doc, [2, 7])
    expect(apply(again, toggleWrap(again, '**'))).toEqual({ doc: 'hello', from: 0, to: 5 })
  })

  it('unwraps when the markers are inside the selection', () => {
    const state = make('**hello**', [0, 9])
    expect(apply(state, toggleWrap(state, '**')).doc).toBe('hello')
  })

  it('distinguishes italic from bold delimiters', () => {
    const bold = make('**hello**', [2, 7])
    expect(apply(bold, toggleWrap(bold, '*')).doc).toBe('***hello***')
    const both = make('***hello***', [3, 8])
    expect(apply(both, toggleWrap(both, '*')).doc).toBe('**hello**')
  })

  it('applies to every cursor in one transaction', () => {
    const state = make('a b', [0, 1], [2, 3])
    expect(apply(state, toggleWrap(state, '`')).doc).toBe('`a` `b`')
  })
})

describe('setHeading', () => {
  it('sets, changes and toggles off heading levels', () => {
    const plain = make('Title', [2, 2])
    const h2 = apply(plain, setHeading(plain, 2))
    expect(h2.doc).toBe('## Title')
    const h3State = make(h2.doc, [5, 5])
    expect(apply(h3State, setHeading(h3State, 3)).doc).toBe('### Title')
    const off = make(h2.doc, [5, 5])
    expect(apply(off, setHeading(off, 2)).doc).toBe('Title')
    expect(apply(off, setHeading(off, 0)).doc).toBe('Title')
  })
})

describe('toggleBlock', () => {
  it('toggles quotes on all selected lines', () => {
    const state = make('a\nb', [0, 3])
    const quoted = apply(state, toggleBlock(state, 'quote'))
    expect(quoted.doc).toBe('> a\n> b')
    const back = make(quoted.doc, [0, quoted.doc.length])
    expect(apply(back, toggleBlock(back, 'quote')).doc).toBe('a\nb')
  })

  it('numbers ordered lists and converts between list kinds', () => {
    const state = make('a\nb', [0, 3])
    const ordered = apply(state, toggleBlock(state, 'ordered'))
    expect(ordered.doc).toBe('1. a\n2. b')
    const bulletState = make(ordered.doc, [0, ordered.doc.length])
    expect(apply(bulletState, toggleBlock(bulletState, 'bullet')).doc).toBe('- a\n- b')
  })

  it('turns a bullet into a task and back', () => {
    const state = make('- a', [3, 3])
    const task = apply(state, toggleBlock(state, 'task'))
    expect(task.doc).toBe('- [ ] a')
    const again = make(task.doc, [7, 7])
    expect(apply(again, toggleBlock(again, 'task')).doc).toBe('a')
  })

  it('skips blank lines in a multi-line selection', () => {
    const state = make('a\n\nb', [0, 4])
    expect(apply(state, toggleBlock(state, 'bullet')).doc).toBe('- a\n\n- b')
  })
})

describe('insertions', () => {
  it('wraps text as a link and places the cursor in the URL', () => {
    const state = make('site', [0, 4])
    expect(apply(state, insertLink(state))).toEqual({ doc: '[site]()', from: 7, to: 7 })
    const url = make('https://x.io', [0, 12])
    expect(apply(url, insertLink(url))).toEqual({ doc: '[](https://x.io)', from: 1, to: 1 })
  })

  it('inserts a fenced block on an empty line', () => {
    const state = make('', [0, 0])
    expect(apply(state, insertCodeBlock(state))).toEqual({ doc: '```\n\n```', from: 3, to: 3 })
  })
})
