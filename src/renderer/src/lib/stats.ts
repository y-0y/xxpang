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
