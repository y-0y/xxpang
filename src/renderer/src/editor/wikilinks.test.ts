import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { ensureSyntaxTree } from '@codemirror/language'
import { EditorSelection, EditorState } from '@codemirror/state'
import { afterEach, describe, expect, it } from 'vitest'
import { buildDecorations, linkTargetAt } from './live-preview'
import { resolveWikiTarget, setWikiDocument, setWikiIndex, wikiLinkSyntax } from './wikilinks'

function stateAt(doc: string, cursor: number): EditorState {
  return EditorState.create({
    doc,
    selection: EditorSelection.cursor(cursor),
    extensions: [markdown({ base: markdownLanguage, extensions: [wikiLinkSyntax] })]
  })
}

function decorate(doc: string, cursor = doc.length, reveal = true) {
  const state = stateAt(doc, cursor)
  const tree = ensureSyntaxTree(state, state.doc.length, 5000)!
  return buildDecorations(state, tree, 0, state.doc.length, { reveal }).map((range) => ({
    text: doc.slice(range.from, range.to),
    kind: range.value.spec.lp as string,
    cls: range.value.spec.class as string | undefined
  }))
}

const hidden = (doc: string, cursor?: number, reveal?: boolean) =>
  decorate(doc, cursor, reveal)
    .filter((d) => d.kind === 'hide')
    .map((d) => d.text)
const linked = (doc: string, cursor?: number, reveal?: boolean) =>
  decorate(doc, cursor, reveal).filter((d) => d.cls?.includes('cm-lp-wikilink'))

const root = 'C:\\vault'
afterEach(() => {
  setWikiIndex(null, null)
  setWikiDocument(() => null)
})

describe('wikilinks in live preview', () => {
  it('shows [[note]] as link text, brackets hidden', () => {
    const doc = '- [[英语六级]]\n'
    expect(hidden(doc, 0)).toContain('[[')
    expect(hidden(doc, 0)).toContain(']]')
    expect(linked(doc, 0).map((d) => d.text)).toEqual(['英语六级'])
  })

  it('shows only the alias of [[note|alias]]', () => {
    const doc = 'see [[长难句|难句笔记]] here'
    expect(hidden(doc, 0).sort()).toEqual(['[[', '长难句|', ']]'].sort())
    expect(linked(doc, 0).map((d) => d.text)).toEqual(['难句笔记'])
  })

  it('reveals the source while the cursor is inside', () => {
    const doc = 'x [[同义替换]] y'
    expect(hidden(doc, 5)).toEqual([])
    expect(linked(doc, 5).map((d) => d.text)).toEqual(['同义替换'])
  })

  it('reading mode always hides the brackets', () => {
    expect(hidden('[[a]]', 2, false)).toEqual(['[[', ']]'])
  })

  it('is not a wikilink inside code, and [x] alone stays plain text', () => {
    expect(linked('`[[code]]`', 0)).toEqual([])
    expect(linked('[not a link]', 0)).toEqual([])
  })

  it('marks links to notes that do not exist yet', () => {
    setWikiIndex(root, [`${root}\\40 英语\\英语六级.md`])
    setWikiDocument(() => `${root}\\40 英语\\jiebinyin.md`)
    const found = linked('[[英语六级]] [[错题复盘]]', 0)
    expect(found.map((d) => [d.text, d.cls?.includes('missing')])).toEqual([
      ['英语六级', false],
      ['错题复盘', true]
    ])
  })
})

describe('wikilink targets', () => {
  it('a click inside returns the [[body]] for openLink', () => {
    const state = stateAt('a [[六级阅读#技巧|读]] b', 0)
    ensureSyntaxTree(state, state.doc.length, 5000)
    expect(linkTargetAt(state, 6)).toBe('[[六级阅读#技巧|读]]')
    expect(linkTargetAt(state, 0)).toBeNull()
  })

  it('resolves by name anywhere in the workspace, and to the root when missing', () => {
    setWikiIndex(root, [`${root}\\40 英语\\长难句.md`])
    setWikiDocument(() => `${root}\\notes\\a.md`)
    expect(resolveWikiTarget('长难句|x')).toEqual({ path: `${root}\\40 英语\\长难句.md`, exists: true })
    expect(resolveWikiTarget('新笔记')).toEqual({ path: `${root}\\新笔记.md`, exists: false })
  })

  it('without a workspace, assumes the note sits next to the document', () => {
    setWikiDocument(() => 'D:\\docs\\a.md')
    expect(resolveWikiTarget('b')).toEqual({ path: 'D:\\docs\\b.md', exists: true })
  })
})
