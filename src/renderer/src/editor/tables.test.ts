import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { ensureSyntaxTree } from '@codemirror/language'
import { EditorState } from '@codemirror/state'
import { describe, expect, it } from 'vitest'
import { isQuotedTable, parseTable, splitRow, tableRanges } from './tables'

describe('splitRow', () => {
  it('splits on pipes outside code spans and escapes', () => {
    expect(splitRow('| a | `x | y` | b \\| c |').map((c) => c.text)).toEqual(['a', '`x | y`', 'b \\| c'])
  })

  it('reports trimmed cell offsets', () => {
    const line = '|  ab | c |'
    const [first, second] = splitRow(line, 10)
    expect([first.from, first.to]).toEqual([10 + 3, 10 + 5])
    expect(line.slice(second.from - 10, second.to - 10)).toBe('c')
  })
})

describe('parseTable', () => {
  it('reads header, alignment and rows, padding short rows', () => {
    const table = parseTable('| A | B | C |\n|:--|:-:|--:|\n| 1 | 2 |\n| x | y | z |')!
    expect(table.header.map((c) => c.text)).toEqual(['A', 'B', 'C'])
    expect(table.align).toEqual(['left', 'center', 'right'])
    expect(table.rows.map((r) => r.map((c) => c.text))).toEqual([
      ['1', '2'],
      ['x', 'y', 'z']
    ])
    expect(table.columns).toBe(3)
  })

  it('rejects text without a delimiter row', () => {
    expect(parseTable('| a |\n| b |')).toBeNull()
  })

  it('reads tables inside quotes and lists, keeping source offsets', () => {
    const source = '> | 示例目录 | 内容 |\n> |---|---|\n> | `examples/ch02-routing/` | HTTP 方法 |'
    const table = parseTable(source)!
    expect(isQuotedTable(source)).toBe(true)
    expect(table.header.map((c) => c.text)).toEqual(['示例目录', '内容'])
    expect(table.rows[0].map((c) => c.text)).toEqual(['`examples/ch02-routing/`', 'HTTP 方法'])
    // Offsets point into the original text, quote markers included.
    const cell = table.rows[0][1]
    expect(source.slice(cell.from, cell.to)).toBe('HTTP 方法')

    const nested = parseTable('> > | a |\n> > |---|\n> > | b |')!
    expect(nested.rows[0][0].text).toBe('b')
    const listed = parseTable('   | a |\n   |---|\n   | b |')!
    expect(listed.rows[0][0].text).toBe('b')
    expect(isQuotedTable('| a |\n|---|')).toBe(false)
  })
})

describe('tableRanges', () => {
  it('finds whole-line table ranges, including inside quotes', () => {
    const doc = 'intro\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\n> | q |\n> |---|\n> | r |\n'
    const state = EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage })] })
    ensureSyntaxTree(state, doc.length, 5000)
    const ranges = tableRanges(state).map(({ from, to }) => doc.slice(from, to))
    expect(ranges[0]).toBe('| a | b |\n| - | - |\n| 1 | 2 |')
    expect(ranges).toHaveLength(2)
  })
})
