import { describe, expect, it } from 'vitest'
import { compareCells, detectDelimiter, filterRows, looksMisdecoded, parseCsv, sortRows } from './csv'

describe('parseCsv', () => {
  it('splits plain rows and fields', () => {
    expect(parseCsv('a,b,c\n1,2,3\n').rows).toEqual([['a', 'b', 'c'], ['1', '2', '3']])
  })

  it('keeps commas, quotes and line breaks inside quoted fields (RFC 4180)', () => {
    const text = 'name,note\n"Smith, J","He said ""hi""\nthen left"\n'
    expect(parseCsv(text).rows).toEqual([['name', 'note'], ['Smith, J', 'He said "hi"\nthen left']])
  })

  it('handles CRLF line endings and a missing final newline', () => {
    expect(parseCsv('a,b\r\n1,2').rows).toEqual([['a', 'b'], ['1', '2']])
  })

  it('keeps explicit empty fields and measures width without padding short rows', () => {
    const { rows, columns } = parseCsv('a,b,c\n1,,\n2\n')
    expect(columns).toBe(3)
    expect(rows).toEqual([['a', 'b', 'c'], ['1', '', ''], ['2']])
  })

  it('ignores blank lines between records', () => {
    expect(parseCsv('a,b\n\n1,2\n\n').rows).toEqual([['a', 'b'], ['1', '2']])
  })

  it('keeps quoted empty records while skipping blank lines', () => {
    expect(parseCsv('header\r\n""\r\n\r\n""').rows).toEqual([['header'], [''], ['']])
  })

  it('ignores separators on continuation lines of a quoted field', () => {
    const result = parseCsv('name;note\r\none;"a,b\r\nc,d\r\ne,f\r\ng,h\r\ni,j"\r\ntwo;end')
    expect(result.delimiter).toBe(';')
    expect(result.rows).toEqual([['name', 'note'], ['one', 'a,b\r\nc,d\r\ne,f\r\ng,h\r\ni,j'], ['two', 'end']])
  })

  it('uses the given delimiter, or detects tab, semicolon and pipe', () => {
    expect(parseCsv('a\tb\n1\t2', '\t').rows).toEqual([['a', 'b'], ['1', '2']])
    expect(detectDelimiter('a;b;c\n1;2;3\n4;5;6')).toBe(';')
    expect(detectDelimiter('a\tb\n1\t2')).toBe('\t')
    expect(detectDelimiter('a|b\n1|2')).toBe('|')
    expect(detectDelimiter('名称,得分\n张三,90')).toBe(',')
    // Commas inside quotes don't count.
    expect(detectDelimiter('"a,b,c";d\n"1,2,3";4')).toBe(';')
  })

  it('reports an unterminated quote instead of swallowing the file', () => {
    const result = parseCsv('a,b\n"open,1\n2,3\n')
    expect(result.warning).toMatch(/引号/)
  })
})

describe('sorting and filtering', () => {
  const rows = [['b', '10'], ['a', '9'], ['c', ''], ['d', '1e3']]

  it('compares numbers as numbers and text naturally', () => {
    expect(compareCells('9', '10')).toBeLessThan(0)
    expect(compareCells('file2', 'file10')).toBeLessThan(0)
    expect(compareCells('-1.5', '0.3')).toBeLessThan(0)
  })

  it('sorts by a column both ways, keeping empty cells last', () => {
    expect(sortRows(rows, 1, 'asc').map((r) => r[0])).toEqual(['a', 'b', 'd', 'c'])
    expect(sortRows(rows, 1, 'desc').map((r) => r[0])).toEqual(['d', 'b', 'a', 'c'])
  })

  it('does not change the original order', () => {
    sortRows(rows, 0, 'desc')
    expect(rows[0][0]).toBe('b')
  })

  it('filters rows containing the text in any cell, ignoring case', () => {
    expect(filterRows([['Alpha', '1'], ['beta', '2']], 'ALP')).toEqual([['Alpha', '1']])
    expect(filterRows([['a']], '')).toEqual([['a']])
  })
})

describe('looksMisdecoded', () => {
  it('flags text with replacement characters (e.g. a GBK file read as UTF-8)', () => {
    expect(looksMisdecoded('��,�')).toBe(true)
    expect(looksMisdecoded('名称,得分')).toBe(false)
  })
})
