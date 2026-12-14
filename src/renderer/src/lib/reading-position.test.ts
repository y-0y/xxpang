import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clearReadingLines, MAX_READING_POSITIONS, readingLine, rememberReadingLine } from './reading-position'

const stamp = { mtimeMs: 21.25, length: 8000, lines: 300 }
let data: Map<string, string>
beforeEach(() => {
  data = new Map()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => data.set(k, v),
    removeItem: (k: string) => data.delete(k)
  })
})

describe('local Markdown reading position', () => {
  it('remembers only valid lines for the same version of the same file', () => {
    rememberReadingLine('/notes/a.md', stamp, 200)
    expect(readingLine('/notes/a.md', stamp)).toBe(200)
    expect(readingLine('/notes/A.md', stamp)).toBeNull()
    for (const changed of [{ length: 7999 }, { mtimeMs: 22 }, { lines: 310 }]) {
      expect(readingLine('/notes/a.md', { ...stamp, ...changed })).toBeNull()
    }
    rememberReadingLine('/notes/b.md', stamp, 301)
    rememberReadingLine('/notes/c.pdf', stamp, 190)
    expect(readingLine('/notes/b.md', stamp)).toBeNull()
    expect(readingLine('/notes/c.pdf', stamp)).toBeNull()
  })
  it('deduplicates Windows names without treating POSIX paths as case-insensitive', () => {
    rememberReadingLine('C:\\Notes\\A.MD', stamp, 77)
    rememberReadingLine('c:/NOTES/a.md', stamp, 88)
    expect(readingLine('C:\\Notes\\a.md', stamp)).toBe(88)
    expect(JSON.parse([...data.values()][0])).toHaveLength(1)
  })
  it('does not retain untouched files; going back to the start forgets a place', () => {
    rememberReadingLine('/n.md', stamp, 1)
    expect(data.size).toBe(0)
    rememberReadingLine('/n.md', stamp, 10)
    rememberReadingLine('/n.md', stamp, 2)
    expect(data.size).toBe(0)
  })
  it('evicts oldest records and supports explicit clearing', () => {
    for (let n = 0; n <= MAX_READING_POSITIONS; n++) rememberReadingLine('/'+n+'.md', stamp, 10)
    expect(readingLine('/0.md', stamp)).toBeNull()
    expect(readingLine('/1.md', stamp)).toBe(10)
    clearReadingLines()
    expect(data.size).toBe(0)
  })
  it('ignores malformed, oversized, truncated and unavailable storage', () => {
    for (const raw of ['{', JSON.stringify([null, 0, [], {}]), JSON.stringify({}), 'x'.repeat(810000)]) {
      data.set('xxpang.md.reading-positions.v1', raw)
      expect(readingLine('/a.md', stamp)).toBeNull()
    }
    vi.stubGlobal('localStorage', undefined)
    expect(readingLine('/n.md', stamp)).toBeNull()
    expect(() => rememberReadingLine('/n.md', stamp, 9)).not.toThrow()
    expect(() => clearReadingLines()).not.toThrow()
  })
})
