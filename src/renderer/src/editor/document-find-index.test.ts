import { describe, expect, it } from 'vitest'
import { EditorState } from '@codemirror/state'
import { SearchQuery } from '@codemirror/search'
import { DocumentFindIndex } from './document-find-index'

function index(doc: string, query: SearchQuery) {
  const result = new DocumentFindIndex(EditorState.create({doc}), query)
  result.advance(0)
  return result
}
describe('document find', () => {
  it('indexes dense CJK matches incrementally, including packed-page boundaries', () => {
    const r = index('證据/证据;'.repeat(2300), new SearchQuery({search:'证据', literal:true}))
    expect(r.done).toBe(false)
    while (!r.done) r.advance(0)
    expect(r.count).toBe(2300)
    for (const i of [0, 63, 1023, 1024, 2048, 2299]) {
      expect(r.at(i)).toEqual({from:i*6+3,to:i*6+5})
      expect(r.lowerBound(i*6+3)).toBe(i)
      expect(r.lowerBound(i*6+4)).toBe(i+1)
    }
    expect(r.at(-1)).toBeNull()
    expect(r.at(2300)).toBeNull()
  })
  it('uses original offsets through emoji and preserves regex context', () => {
    const r=index('🍃abc 🍃abc', new SearchQuery({search:'(?<=🍃)abc',regexp:true}))
    expect(r.at(0)).toEqual({from:2,to:5})
    expect(r.at(1)).toEqual({from:8,to:11})
  })
  it('counts nonoverlapping literal hits and returns safe empty states', () => {
    const r=index('aaaa',new SearchQuery({search:'aa'}))
    expect(r.count).toBe(2)
    expect(r.at(1)).toEqual({from:2,to:4})
    const empty=index('abc',new SearchQuery({search:'无'}))
    expect(empty.done).toBe(true)
    expect(empty.count).toBe(0)
    expect(empty.lowerBound(1)).toBe(0)
  })
})
