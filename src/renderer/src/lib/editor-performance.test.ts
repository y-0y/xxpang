import { Text } from '@codemirror/state'
import { describe, expect, it, vi } from 'vitest'
import { noteTitleFromLines, UNTITLED_NOTE } from '../../../shared/notes'
import { activeHeadingIndex, type Heading } from './outline'
import { countWords, documentWords } from './stats'

describe('editing a long note', () => {
  const rows = Array.from({ length: 2010 }, (_, i) =>
    ["", "don't split 한글/中文", '𝒯x Zéro 12', 'あア一', "l’été ' hello", 'some/words'][i % 6])
  const doc = Text.of(rows)
  it('matches whole and partial Unicode word counts, including line and leaf boundaries', () => {
    expect(documentWords(doc)).toBe(countWords(rows.join('\n')))
    let seed = 17
    const pos = () => (seed = seed * 16807 % 2147483647) % (doc.length + 1)
    for (let i = 0; i < 180; i++) {
      const [from, to] = [pos(), pos()].sort((a, b) => a - b)
      expect(documentWords(doc, from, to)).toBe(countWords(doc.sliceString(from, to)))
    }
    expect(documentWords(Text.empty)).toBe(0)
    expect(documentWords(doc, 43, 43)).toBe(0)
  })
  it('skips unchanged text across cursor moves, edits, and undo', () => {
    const firstLeaf = (node: Text): Text => node.children ? firstLeaf(node.children[0]) : node
    const fresh = Text.of(rows)
    const reads = vi.spyOn(firstLeaf(fresh), 'sliceString')
    try {
      documentWords(fresh)
      expect(reads).toHaveBeenCalledTimes(1)
      documentWords(fresh)
      const changed = fresh.replace(fresh.length, fresh.length, Text.of(['', "18 é一"]))
      expect(documentWords(changed)).toBe(countWords([...rows, '18 é一'].join('\n')))
      expect(documentWords(fresh)).toBe(countWords(rows.join('\n')))
      expect(reads).toHaveBeenCalledTimes(1)
    } finally { reads.mockRestore() }
  })
  it('reads only through the first non-picture, nonempty title line', () => {
    function* rows() {
      yield ''
      yield '![](photo.png)'
      yield '# **一条笔记**'
      throw Error('should never visit the body')
    }
    expect(noteTitleFromLines(rows())).toBe('一条笔记')
    expect(noteTitleFromLines(['', '![a](a.png)'])).toBe(UNTITLED_NOTE)
    expect(noteTitleFromLines(['x'.repeat(88)])).toBe('x'.repeat(79) + '…')
  })
  it('locates the last heading at or above the viewport, including first/last gaps', () => {
    const headings: Heading[] = [4, 13, 28, 28, 40].map(line => ({level: 1, line, from: line * 50, text: 'x'}))
    for (let line = 0; line < 50; line++) {
      expect(activeHeadingIndex(headings, line)).toBe(headings.filter(h => h.line <= line).length - 1)
    }
  })
})
