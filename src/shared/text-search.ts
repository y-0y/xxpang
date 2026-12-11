/**
 * Plain-text search inside one file's text, shared by the main process
 * (files on disk) and the renderer (open documents with unsaved edits).
 *
 * Smart case: case-insensitive unless the query has an upper-case letter.
 */

export interface TextMatch {
  /** 1-based line number. */
  line: number
  /** 0-based column of the match in its line (UTF-16 units). */
  column: number
  length: number
  /** Offset of the match in the whole text. */
  offset: number
  /** The line around the match, trimmed to a readable length. */
  preview: string
  /** The match's position inside `preview`. */
  previewFrom: number
  previewTo: number
}

const PREVIEW_BEFORE = 40
const PREVIEW_MAX = 140
export const MAX_SEARCH_RESULTS = 1000
export const MAX_RESULTS_PER_FILE = 200

export function isCaseSensitive(query: string): boolean {
  return query !== query.toLowerCase()
}

/** Offsets of `query` in `text`; case-insensitive unless the query has capitals. */
function* occurrences(text: string, query: string): Generator<number> {
  if (isCaseSensitive(query)) {
    for (let at = text.indexOf(query); at >= 0; at = text.indexOf(query, at + query.length)) yield at
    return
  }

  // V8 limits the size of case-insensitive regexes. Match long queries in
  // code-point-safe chunks to retain Unicode matching and original offsets.
  const chunks = query.match(/[\s\S]{1,4096}/gu)!
  const patterns = chunks.map((chunk, i) =>
    new RegExp(chunk.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), i === 0 ? 'giu' : 'iyu')
  )
  const [first, ...rest] = patterns
  for (let match = first.exec(text); match; match = first.exec(text)) {
    let end = first.lastIndex
    const complete = rest.every((pattern, i) => {
      pattern.lastIndex = end
      if (!pattern.test(text)) return false
      end += chunks[i + 1].length
      return true
    })
    if (complete) {
      first.lastIndex = end
      yield match.index
    } else {
      first.lastIndex = match.index + (text.codePointAt(match.index)! > 0xffff ? 2 : 1)
    }
  }
}

/** Every occurrence of `query` in `text`, at most `limit`. */
export function searchText(text: string, query: string, limit = 500): TextMatch[] {
  if (!query || query.length > text.length) return []
  const out: TextMatch[] = []
  let line = 1
  let lineStart = 0
  let scanned = 0
  for (const at of occurrences(text, query)) {
    if (out.length >= limit) break
    // Advance the line counter to the match.
    for (let i = text.indexOf('\n', scanned); i >= 0 && i < at; i = text.indexOf('\n', i + 1)) {
      line++
      lineStart = i + 1
    }
    scanned = at
    let lineEnd = text.indexOf('\n', at)
    if (lineEnd < 0) lineEnd = text.length
    const lineText = text.slice(lineStart, lineEnd).replace(/\r$/, '')
    const column = at - lineStart
    const from = Math.max(0, column - PREVIEW_BEFORE)
    const cut = lineText.slice(from, from + PREVIEW_MAX)
    const lead = cut.length - cut.trimStart().length
    const preview = (from > 0 ? '…' : '') + cut.trim() + (from + PREVIEW_MAX < lineText.length ? '…' : '')
    const shift = (from > 0 ? 1 : 0) - lead
    out.push({
      line,
      column,
      length: query.length,
      offset: at,
      preview,
      previewFrom: column - from + shift,
      previewTo: Math.min(preview.length, column - from + shift + query.length)
    })
  }
  return out
}

/** Files worth searching as text. */
export const SEARCHABLE_EXTENSIONS = new Set(['.md', '.markdown', '.mdx', '.mdown', '.mkd', '.txt', '.tex', '.bib', '.rst', '.org'])

export function isSearchablePath(path: string): boolean {
  const dot = path.lastIndexOf('.')
  return dot > 0 && SEARCHABLE_EXTENSIONS.has(path.slice(dot).toLowerCase())
}
