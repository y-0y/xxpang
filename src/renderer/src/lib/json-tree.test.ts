import { describe, expect, it } from 'vitest'
import { CHILD_PAGE, containerPaths, flattenTree, initialExpanded, matchingPaths, parseJson, pathLabel, stringifyJson, type TreeRow } from './json-tree'

const keys = (rows: TreeRow[]) => rows.map((r) => `${'  '.repeat(r.depth)}${r.key ?? ''}`)

describe('parseJson', () => {
  it('parses a document', () => {
    expect(parseJson('{"a": [1, 2]}')).toEqual({ ok: true, value: { a: [1, 2] } })
  })

  it('accepts a byte order mark', () => {
    expect(parseJson('﻿{"a":1}').ok).toBe(true)
  })

  it('finds the error itself, not the end of the file, when the engine gives no position', () => {
    // Current Chromium messages carry no offset; a trailing newline must not move the line.
    const result = parseJson('{\n  "a": 1,\n  "b": \n}\n')
    expect(result).toMatchObject({ ok: false, line: 4, column: 1 })
    expect(parseJson('[1, 2,]\n\n')).toMatchObject({ ok: false, line: 1, column: 7 })
    expect(parseJson('{"a": "unclosed\n}')).toMatchObject({ ok: false, line: 1 })
    expect(parseJson('{"a": 1} extra')).toMatchObject({ ok: false, line: 1, column: 10 })
  })

  it('reports the line and column of a syntax error', () => {
    const result = parseJson('{\n  "a": 1,\n  "b": \n}')
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.line).toBe(4)
      expect(result.column).toBeGreaterThan(0)
    }
  })
})

describe('flattenTree', () => {
  const value = { name: 'x', list: [1, { deep: true }], empty: {} }

  it('shows the root and expanded containers in document order', () => {
    const rows = flattenTree(value, new Set(['$', '$.list']))
    expect(keys(rows)).toEqual(['', '  name', '  list', '    0', '    1', '  empty'])
    expect(rows[0]).toMatchObject({ kind: 'object', size: 3 })
    expect(rows[4]).toMatchObject({ kind: 'object', size: 1, expanded: false })
  })

  it('collapsed containers hide their children', () => {
    expect(flattenTree(value, new Set())).toHaveLength(1)
  })

  it('pages long arrays and offers the rest', () => {
    const big = Array.from({ length: CHILD_PAGE + 5 }, (_, i) => i)
    const rows = flattenTree(big, new Set(['$']))
    expect(rows).toHaveLength(1 + CHILD_PAGE + 1)
    expect(rows.at(-1)).toMatchObject({ kind: 'more', remaining: 5 })
    const all = flattenTree(big, new Set(['$']), new Map([['$', CHILD_PAGE * 2]]))
    expect(all).toHaveLength(1 + CHILD_PAGE + 5)
  })

  it('reveals a search hit beyond the current child page without opening all preceding entries', () => {
    const value = Array.from({ length: CHILD_PAGE + 5 }, (_, i) => i === CHILD_PAGE + 4 ? { name: 'needle' } : null)
    const { open, visible } = matchingPaths(value, 'needle')
    const rows = flattenTree(value, open, new Map(), visible)
    expect(rows.at(-2)).toMatchObject({ value: 'needle' })
    expect(rows.at(-1)).toMatchObject({ kind: 'more', remaining: 4 })
  })
})

describe('paths', () => {
  it('writes JavaScript-style paths, quoting keys that need it', () => {
    expect(pathLabel(['$', 'a', 0, 'b c', '中文'])).toBe('$.a[0]["b c"].中文')
  })

  it('opens the first two levels by default', () => {
    const expanded = initialExpanded({ a: { b: { c: 1 } }, d: [1] })
    expect([...expanded].sort()).toEqual(['$', '$.a', '$.d'])
  })

  it('finds keys and values matching a search, with every ancestor to open', () => {
    const { hits, open } = matchingPaths({ user: { name: 'Alice', tags: ['admin'] }, other: 1 }, 'ADMIN')
    expect([...hits]).toEqual(['$.user.tags[0]'])
    expect([...open].sort()).toEqual(['$', '$.user', '$.user.tags'])
    expect([...matchingPaths({ title: 1 }, 'tit').hits]).toEqual(['$.title'])
  })
})

describe('containerPaths', () => {
  it('expands and searches deeply nested JSON without exhausting the stack', () => {
    const depth = 6000
    const root = JSON.parse('['.repeat(depth) + '"needle"' + ']'.repeat(depth))
    expect(containerPaths(root, '$', depth + 1)).toHaveLength(depth)
    const { hits, open } = matchingPaths(root, 'needle')
    expect([...hits]).toEqual(['$' + '[0]'.repeat(depth)])
    const rows = flattenTree(root, open)
    expect(rows).toHaveLength(depth + 1)
    expect(rows.at(-1)).toMatchObject({ depth, value: 'needle' })
  })

  it('copies a deeply nested value as compact JSON when native pretty-printing exceeds the stack', () => {
    const source = '['.repeat(9000) + '{"a":"line\\n","b":null,"c":[]}' + ']'.repeat(9000)
    expect(stringifyJson(JSON.parse(source))).toBe(source)
    expect(stringifyJson({ a: [1, 2] })).toBe('{\n  "a": [\n    1,\n    2\n  ]\n}')
  })

  it('lists the container and every nested container, with paths matching the tree', () => {
    expect(containerPaths({ a: { b: [1, { c: 2 }] }, 'x y': [] }, '$')).toEqual(['$', '$.a', '$.a.b', '$.a.b[1]', '$["x y"]'])
  })
})
