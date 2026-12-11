import { describe, expect, it } from 'vitest'
import type { DirEntry } from './ipc'
import { sortEntries, type FileSort } from './file-sort'

const entry = (name: string, kind: 'file' | 'dir', mtimeMs: number, birthtimeMs = 0): DirEntry => ({ name, path: `/${name}`, kind, mtimeMs, birthtimeMs })
const list = () => [
  entry('b.md', 'file', 300),
  entry('a10.md', 'file', 100),
  entry('a2.md', 'file', 200),
  entry('z', 'dir', 50),
  entry('c', 'dir', 900),
  entry('same.md', 'file', 200)
]
const names = (order: FileSort) => sortEntries(list(), order).map((e) => e.name)

describe('sortEntries', () => {
  it('sorts by name with numbers in order, folders first', () => {
    expect(names('name-asc')).toEqual(['c', 'z', 'a2.md', 'a10.md', 'b.md', 'same.md'])
    expect(names('name-desc')).toEqual(['z', 'c', 'same.md', 'b.md', 'a10.md', 'a2.md'])
  })

  it('sorts by modified time, ties by name, folders first', () => {
    expect(names('mtime-desc')).toEqual(['c', 'z', 'b.md', 'a2.md', 'same.md', 'a10.md'])
    expect(names('mtime-asc')).toEqual(['z', 'c', 'a10.md', 'a2.md', 'same.md', 'b.md'])
  })

  it('sorts by created time, using modified time where it is unknown', () => {
    const created = () => [entry('old.md', 'file', 900, 100), entry('new.md', 'file', 50, 800), entry('unknown.md', 'file', 500), entry('d', 'dir', 1, 1)]
    expect(sortEntries(created(), 'birth-desc').map((e) => e.name)).toEqual(['d', 'new.md', 'unknown.md', 'old.md'])
    expect(sortEntries(created(), 'birth-asc').map((e) => e.name)).toEqual(['d', 'old.md', 'unknown.md', 'new.md'])
  })
})
