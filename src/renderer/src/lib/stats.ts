import type { Text } from '@codemirror/state'

const CJK = /[぀-ヿ㐀-䶿一-鿿가-힯豈-﫿]/g
const WORD = /[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu

/**
 * Counts words the way writers expect: each CJK character is one word, and
 * runs of letters or digits elsewhere are one word each. Markdown punctuation
 * is ignored naturally.
 */
export function countWords(text: string): number {
  const cjk = text.match(CJK)?.length ?? 0
  const rest = cjk > 0 ? text.replace(CJK, ' ') : text
  const words = rest.match(WORD)?.length ?? 0
  return cjk + words
}

// CodeMirror stores immutable subtrees of complete lines, separated by newlines.
// A word never crosses such a boundary. Shared branches therefore retain exact
// totals across typing, selection, undo and tab switches; closed docs can be GC'd.
const totals = new WeakMap<Text, number>()

/** Count exactly the selected UTF-16 range, reusing totals for covered branches. */
export function documentWords(doc: Text, from = 0, to = doc.length): number {
  if (from >= to) return 0
  const full = from === 0 && to === doc.length
  if (full) {
    const known = totals.get(doc)
    if (known !== undefined) return known
  }

  let count = 0
  if (doc.children) {
    let offset = 0
    for (const child of doc.children) {
      if (offset >= to) break
      if (offset + child.length > from) {
        count += documentWords(child, Math.max(0, from - offset), Math.min(child.length, to - offset))
      }
      offset += child.length + 1
    }
  } else {
    count = countWords(doc.sliceString(from, to))
  }
  if (full) totals.set(doc, count)
  return count
}
