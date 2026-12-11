import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { ensureSyntaxTree } from '@codemirror/language'
import { EditorSelection, EditorState } from '@codemirror/state'
import { afterEach, describe, expect, it } from 'vitest'
import { insertBlock, insertMathBlock } from './formatting'
import { imageSource, localImageUrl, parseImageAlt } from './images'
import { buildDecorations } from './live-preview'
import { blockTex, mathSyntax } from './math'
import {
  cycleAlign,
  deleteColumn,
  deleteRow,
  escapeCell,
  insertColumn,
  insertRow,
  NEW_TABLE,
  parseTable,
  serializeTable,
  tableModel,
  tablePrefix,
  unescapeCell
} from './tables'
import { setWikiDocument, setWikiIndex, wikiLinkSyntax } from './wikilinks'

function state(doc: string, cursor = 0): EditorState {
  return EditorState.create({
    doc,
    selection: EditorSelection.cursor(cursor),
    extensions: [markdown({ base: markdownLanguage, extensions: [wikiLinkSyntax, mathSyntax] })]
  })
}

function nodes(doc: string, name: string): string[] {
  const s = state(doc)
  const out: string[] = []
  ensureSyntaxTree(s, s.doc.length, 5000)!.iterate({
    enter: (n) => {
      if (n.name === name) out.push(doc.slice(n.from, n.to))
    }
  })
  return out
}

function decorations(doc: string, cursor = 0, reveal = true) {
  const s = state(doc, cursor)
  const tree = ensureSyntaxTree(s, s.doc.length, 5000)!
  return buildDecorations(s, tree, 0, s.doc.length, { reveal }).map((r) => ({
    text: doc.slice(r.from, r.to),
    kind: r.value.spec.lp as string,
    widget: (r.value.spec.widget ?? null) as { src?: string | null; width?: number | null; tex?: string; preview?: boolean } | null
  }))
}

afterEach(() => {
  setWikiIndex(null, null)
  setWikiDocument(() => null)
})

describe('math syntax', () => {
  it('finds inline formulas, Pandoc-style', () => {
    expect(nodes('质能 $E=mc^2$ 与 $$\\sum_i x_i$$ 。', 'InlineMath')).toEqual(['$E=mc^2$', '$$\\sum_i x_i$$'])
    // Prices, spaced dollars and escaped dollars stay text.
    expect(nodes('costs $5 and $6 now', 'InlineMath')).toEqual([])
    expect(nodes('a $ x$ b and $y $ c', 'InlineMath')).toEqual([])
    expect(nodes('\\$x$ y', 'InlineMath')).toEqual([])
    expect(nodes('`$x$` code', 'InlineMath')).toEqual([])
  })

  it('finds display blocks over several lines and on one line', () => {
    expect(nodes('a\n\n$$\n\\int_0^1 x\\,dx\n$$\n\nb', 'MathBlock')).toEqual(['$$\n\\int_0^1 x\\,dx\n$$'])
    expect(nodes('$$ a^2 + b^2 $$\n', 'MathBlock')).toEqual(['$$ a^2 + b^2 $$'])
    expect(blockTex('$$\n\\frac{1}{2}\n$$')).toBe('\\frac{1}{2}')
  })

  it('live preview: a formula widget, or its source with a preview while edited', () => {
    const doc = 'x $a^2$ y'
    const off = decorations(doc, 0).filter((d) => d.kind === 'math')
    expect(off.map((d) => [d.text, d.widget?.tex, d.widget?.preview])).toEqual([['$a^2$', 'a^2', false]])
    const on = decorations(doc, 4).filter((d) => d.kind === 'math')
    expect(on.map((d) => [d.text, d.widget?.preview])).toEqual([['', true]])
  })
})

describe('images', () => {
  it('resolves sources relative to the note, the web as is', () => {
    expect(imageSource('assets/a b.png', 'C:\\vault\\notes\\n.md')).toBe(localImageUrl('C:\\vault\\notes\\assets\\a b.png'))
    expect(imageSource('../img/x.png', 'C:\\vault\\notes\\n.md')).toBe(localImageUrl('C:\\vault\\img\\x.png'))
    expect(imageSource('<my pics/x.png>', 'C:\\v\\n.md')).toBe(localImageUrl('C:\\v\\my pics\\x.png'))
    expect(imageSource('https://example.com/x.png', null)).toBe('https://example.com/x.png')
    expect(imageSource('assets/x.png', null)).toBeNull()
    expect(imageSource('javascript:alert(1)', 'C:\\v\\n.md')).toBeNull()
  })

  it('reads an Obsidian-style width from the alt text', () => {
    expect(parseImageAlt('图|300')).toEqual({ alt: '图', width: 300 })
    expect(parseImageAlt('图|300x200')).toEqual({ alt: '图', width: 300 })
    expect(parseImageAlt('just alt')).toEqual({ alt: 'just alt', width: null })
  })

  it('live preview shows ![](…) and ![[x.png]] as pictures', () => {
    setWikiDocument(() => 'C:\\vault\\n.md')
    setWikiIndex('C:\\vault', ['C:\\vault\\n.md', 'C:\\vault\\img\\fig.png'])
    const doc = '![流程|240](assets/flow.png)\n\n![[fig.png|120]]\n\n![[nope.png]]\n'
    const images = decorations(doc, doc.length).filter((d) => d.kind === 'image')
    expect(images.map((d) => [d.widget?.src, d.widget?.width])).toEqual([
      [localImageUrl('C:\\vault\\assets\\flow.png'), 240],
      [localImageUrl('C:\\vault\\img\\fig.png'), 120],
      ['xxpang-img://local/missing', null]
    ])
  })
})

describe('table editing operations', () => {
  const model = () => tableModel(parseTable('| a | b |\n| :-- | --: |\n| 1 | 2 |')!)

  it('escapes cell text to one safe line, and back', () => {
    expect(escapeCell('x | y || z\nnext')).toBe('x \\| y \\|\\| z next')
    expect(escapeCell('already \\| escaped')).toBe('already \\| escaped')
    expect(unescapeCell('x \\| y')).toBe('x | y')
  })

  it('serializes with alignment and keeps a quote prefix', () => {
    expect(serializeTable(model())).toBe('| a | b |\n| :--- | ---: |\n| 1 | 2 |')
    expect(serializeTable(model(), '> ')).toBe('> | a | b |\n> | :--- | ---: |\n> | 1 | 2 |')
    expect(tablePrefix('> | a |\n> | --- |')).toBe('> ')
  })

  it('inserts and deletes rows and columns, cycles alignment', () => {
    expect(serializeTable(insertRow(model(), 0))).toBe('| a | b |\n| :--- | ---: |\n|   |   |\n| 1 | 2 |')
    expect(serializeTable(insertColumn(model(), 1))).toBe('| a |   | b |\n| :--- | --- | ---: |\n| 1 |   | 2 |')
    expect(serializeTable(deleteColumn(model(), 0))).toBe('| b |\n| ---: |\n| 2 |')
    expect(deleteRow(model(), 0).rows).toEqual([])
    expect(cycleAlign(model(), 0).align[0]).toBe('center')
    expect(cycleAlign(cycleAlign(cycleAlign(model(), 1), 1), 1).align[1]).toBe('center')
  })

  it('a new table parses as a 3 × 2 table', () => {
    const t = parseTable(NEW_TABLE)!
    expect([t.columns, t.rows.length]).toEqual([3, 2])
  })
})

describe('insertBlock', () => {
  it('puts a block on its own lines with blank lines around it', () => {
    const s = state('intro\nnext', 3)
    const spec = insertBlock(s, '---')
    const doc = s.update(spec).state.doc.toString()
    expect(doc).toBe('intro\n\n---\n\nnext')
  })

  it('a formula block leaves the cursor on its middle line', () => {
    const s = state('', 0)
    const next = s.update(insertMathBlock(s)).state
    expect(next.doc.toString()).toBe('$$\n\n$$')
    expect(next.selection.main.head).toBe(3)
  })
})
