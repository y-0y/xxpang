import { describe, expect, it } from 'vitest'
import { isSearchablePath, searchText } from './text-search'

describe('searchText', () => {
  it('finds every occurrence with line, column and a highlighted preview', () => {
    const text = '第一行 LBFGS 算法\n第二行\n更新 lbfgs 与 LBFGS'
    const hits = searchText(text, 'lbfgs')
    expect(hits.map((h) => [h.line, h.column])).toEqual([
      [1, 4],
      [3, 3],
      [3, 11]
    ])
    for (const h of hits) expect(h.preview.slice(h.previewFrom, h.previewTo).toLowerCase()).toBe('lbfgs')
    expect(text.slice(hits[1].offset, hits[1].offset + 5)).toBe('lbfgs')
  })

  it('is case-sensitive only when the query has capitals', () => {
    expect(searchText('LBFGS lbfgs', 'LBFGS')).toHaveLength(1)
    expect(searchText('LBFGS lbfgs', 'lbfgs')).toHaveLength(2)
  })

  it('keeps offsets in the original text when lowercasing would change its length', () => {
    const text = 'İ İstanbul\r\nİ Alpha [x]'
    expect(searchText(text, 'alpha')[0]).toMatchObject({ line: 2, column: 2, offset: text.indexOf('Alpha') })
    const [literal] = searchText(text, '[x]')
    expect(literal.preview.slice(literal.previewFrom, literal.previewTo)).toBe('[x]')
  })

  it('finds LaTeX and Chinese text, and trims long lines around the match', () => {
    const long = 'x'.repeat(300) + ' \\epsilon_Z ' + 'y'.repeat(300)
    const [hit] = searchText(long, '\\epsilon_Z')
    expect(hit.preview.startsWith('…')).toBe(true)
    expect(hit.preview.endsWith('…')).toBe(true)
    expect(hit.preview.slice(hit.previewFrom, hit.previewTo)).toBe('\\epsilon_Z')
    expect(searchText('计算完整目标值', '目标')[0].column).toBe(4)
  })

  it('handles CRLF files, limits and empty queries', () => {
    const hits = searchText('a\r\nb a\r\n', 'a')
    expect(hits.map((h) => [h.line, h.preview])).toEqual([
      [1, 'a'],
      [2, 'b a']
    ])
    expect(searchText('aaaa', 'a', 2)).toHaveLength(2)
    expect(searchText('abc', '')).toEqual([])
  })

  it('only searches text documents', () => {
    expect(isSearchablePath('C:\\notes\\第三章.md')).toBe(true)
    expect(isSearchablePath('/x/paper.tex')).toBe(true)
    expect(isSearchablePath('/x/figure.png')).toBe(false)
  })
})

describe('a very long pasted query', () => {
  it('still finds the text instead of failing to build a pattern', () => {
    const long = 'a'.repeat(60000) // too large for a RegExp
    const text = 'before\nİx' + long + 'END y'
    expect(searchText(text, long + 'end')).toMatchObject([{ line: 2, column: 2, offset: 9, length: 60003 }])
    expect(searchText(text, long + 'END')).toHaveLength(1)
    expect(searchText(text, long + 'End')).toEqual([])
  })
})
