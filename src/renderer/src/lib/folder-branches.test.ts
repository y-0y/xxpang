import { describe, expect, it } from 'vitest'
import { folderBranches } from './folder-branches'

const dir = (path: string, depth: number) => ({ entry: { kind: 'dir', path }, depth })
const file = (path: string, depth: number) => ({ entry: { kind: 'file', path }, depth })

describe('folderBranches', () => {
  // a/ (collapsed), b/ (open: x, c/ (open: y)), root file, d/
  const rows = [dir('a', 0), dir('b', 0), file('b/x', 1), dir('b/c', 1), file('b/c/y', 2), file('r', 0), dir('d', 0)]
  const expanded = new Set(['b', 'b/c'])
  const isOpen = (path: string) => expanded.has(path)

  it('numbers top-level folders and spans each over its open contents', () => {
    expect(folderBranches(rows, { isOpen }).map((b) => b && [b.branch, b.first, b.last])).toEqual([
      [1, true, true],
      [2, true, false],
      [2, false, false],
      [2, false, false],
      [2, false, true],
      null,
      [3, true, true]
    ])
  })

  it('marks every row of an expanded top-level folder as open', () => {
    expect(folderBranches(rows, { isOpen }).map((b) => b?.open)).toEqual([false, true, true, true, true, undefined, false])
  })

  it('marks the folder holding the open document as current', () => {
    const current = (activePath: string | null) => folderBranches(rows, { isOpen, activePath }).map((b) => b?.current)
    expect(current('b/c/y')).toEqual([false, true, true, true, true, undefined, false])
    // A document in a collapsed folder still marks that folder.
    expect(current('a/hidden.md')).toEqual([true, false, false, false, false, undefined, false])
    expect(current('r')).toEqual([false, false, false, false, false, undefined, false])
    expect(current(null)).toEqual([false, false, false, false, false, undefined, false])
  })

  it('matches Windows paths case-insensitively', () => {
    const win = [dir('C:\\v\\Notes', 0)]
    expect(folderBranches(win, { isOpen, activePath: 'C:\\v\\notes\\a.md' })[0]?.current).toBe(true)
    expect(folderBranches(win, { isOpen, activePath: 'C:\\v\\Notes2\\a.md' })[0]?.current).toBe(false)
  })

  it('cycles through 15 colors', () => {
    const many = Array.from({ length: 17 }, (_, i) => dir(String(i), 0))
    expect(folderBranches(many, { isOpen }).map((b) => b?.branch)).toEqual([...Array.from({ length: 15 }, (_, i) => i + 1), 1, 2])
  })

  it('leaves an empty tree alone', () => {
    expect(folderBranches([], { isOpen })).toEqual([])
  })
})
