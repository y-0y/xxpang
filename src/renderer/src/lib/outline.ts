import { blockCloser, findInlineMath, mathBlockOpen } from './math-syntax'

export interface Heading {
  level: number
  text: string
  /** 1-based line number. */
  line: number
  /** Offset of the line start. */
  from: number
  /** Explicit HTML `<a id="…">` / `<a name="…">` anchors attached to this heading. */
  anchors?: string[]
}

const ATX = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/
/**
 * Opening or closing code fence. Indentation and `>` quote markers are allowed
 * so fences nested in lists and block quotes count too; a backtick fence's
 * info string may not contain backticks (`` ``` a ``` `` is inline code).
 */
export const FENCE = /^[ \t>]*(`{3,}(?![^`]*`)|~{3,})/
const SETEXT_1 = /^ {0,3}=+[ \t]*$/
const SETEXT_2 = /^ {0,3}-+[ \t]*$/
const THEMATIC_BREAK = /^ {0,3}(?:[-*_][ \t]*){3,}$/
const NOT_PARAGRAPH = /^(?: {4,}|\t)|^ {0,3}(?:[-*+>]|\d+[.)]|#|`{3}|~{3}|\|)/
const QUOTE_PREFIX = /^[ \t>]*/
const MATH_PREFIX = /^[ \t>]*(?:(?:[-*+]|\d+[.)])[ \t]+)?/
const FRONTMATTER_OPEN = /^---[ \t]*$/
const FRONTMATTER_CLOSE = /^(?:---|\.\.\.)[ \t]*$/
const YAML_KEY = /^[A-Za-z0-9_.-]+[ \t]*:/

/** Matches empty `<a id="…"></a>`, `<a name="…"></a>`, or self-closing `<a id="…" />`. */
export const HTML_ANCHOR_TAG = /<a\s+[^>]*?(?:id|name)\s*=\s*["']([^"']+)["'][^>]*?(?:>\s*<\/a>|\/>)/gi
export const HTML_ANCHOR_LINE = /^[ \t]*(?:<a\s+[^>]*?(?:id|name)\s*=\s*["'][^"']+["'][^>]*?(?:>\s*<\/a>|\/>)[ \t]*)+$/i
/** Matches a single-line `<!-- … -->` comment line. */
export const HTML_COMMENT_LINE = /^[ \t]*(?:<!--[\s\S]*?-->[ \t]*)+$/

/** Extracts all `<a id/name="…">` IDs from a string. */
export function extractAnchorIds(line: string): string[] {
  const ids: string[] = []
  for (const match of line.matchAll(HTML_ANCHOR_TAG)) {
    const id = match[1]?.trim()
    if (id) ids.push(id)
  }
  return ids
}

/** Plain heading text: inline markup removed, formulas ($x_i$, \(y\)) kept as written. */
export function plainHeadingText(text: string): string {
  // Formulas and code are set aside first: their "_", "*" and "\" are not markup.
  const formulas: string[] = []
  let out = ''
  let pos = 0
  for (const f of findInlineMath(text)) {
    out += text.slice(pos, f.from) + `\u0000${formulas.length}\u0000`
    formulas.push(text.slice(f.from, f.to))
    pos = f.to
  }
  out += text.slice(pos)
  out = out.replace(/(`+)([\s\S]*?[^`])\1(?!`)/g, (_all, _ticks: string, code: string) => {
    formulas.push(code.trim())
    return `\u0000${formulas.length - 1}\u0000`
  })
  return out
    .replace(HTML_ANCHOR_TAG, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<\/?(?:mark(?:\s[^>]*)?|u)>/gi, '')
    .replace(/==(?=[^\s=])(.*?[^\s=])==/g, '$1')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\*\*|__|~~|`/g, '')
    .replace(/(^|[^\w])[*_](\S(?:.*?\S)?)[*_](?=[^\w]|$)/g, '$1$2')
    // Markdown escapes (\[, \*, \#): the page shows the character alone.
    .replace(/\\([!-/:-@[-`{-~])/g, '$1')
    .replace(/\u0000(\d+)\u0000/g, (_all, n: string) => formulas[Number(n)])
    .trim()
}

/** Headings of a Markdown document, ignoring code fences, math blocks and frontmatter. */
export function extractHeadings(text: string): Heading[] {
  const lines = text.split('\n')
  const out: Heading[] = []
  let fence: string | null = null
  let mathClose: ((line: string) => boolean) | null = null
  let offset = 0
  let pendingAnchors: string[] = []
  let startIndex = 0
  // Skip YAML frontmatter (`---\nkey: value\n---`) at the very top of the file.
  if (lines.length >= 3 && FRONTMATTER_OPEN.test(lines[0])) {
    let hasKey = false
    for (let j = 1; j < lines.length && j <= 200; j++) {
      if (FRONTMATTER_CLOSE.test(lines[j])) {
        if (hasKey) {
          for (let k = 0; k <= j; k++) offset += lines[k].length + 1
          startIndex = j + 1
        }
        break
      }
      if (YAML_KEY.test(lines[j])) hasKey = true
    }
  }
  for (let i = startIndex; i < lines.length; i++) {
    const line = lines[i]
    const from = offset
    offset += line.length + 1
    const fenceMatch = FENCE.exec(line)
    if (fence) {
      if (fenceMatch && fenceMatch[1][0] === fence[0] && fenceMatch[1].length >= fence.length) fence = null
      continue
    }
    if (mathClose) {
      if (mathClose(line.replace(QUOTE_PREFIX, ''))) mathClose = null
      continue
    }
    if (fenceMatch) {
      fence = fenceMatch[1]
      pendingAnchors = []
      continue
    }
    const mathLine = line.replace(MATH_PREFIX, '')
    const mathOpen = mathBlockOpen(mathLine)
    if (mathOpen) {
      if (!mathOpen.closed) mathClose = blockCloser(mathOpen, mathLine)
      pendingAnchors = []
      continue
    }
    if (HTML_ANCHOR_LINE.test(line)) {
      pendingAnchors.push(...extractAnchorIds(line).map((id) => id.toLowerCase()))
      continue
    }
    if (!line.trim() || THEMATIC_BREAK.test(line) || HTML_COMMENT_LINE.test(line)) {
      continue
    }
    const atx = ATX.exec(line)
    if (atx) {
      const rawBody = atx[2] ?? ''
      const content = plainHeadingText(rawBody)
      if (content) {
        const inlineIds = extractAnchorIds(rawBody).map((id) => id.toLowerCase())
        const nextLine = lines[i + 1]
        const belowIds =
          nextLine !== undefined && HTML_ANCHOR_LINE.test(nextLine)
            ? extractAnchorIds(nextLine).map((id) => id.toLowerCase())
            : []
        const anchors = [...new Set([...pendingAnchors, ...inlineIds, ...belowIds])]
        const heading: Heading = { level: atx[1].length, text: content, line: i + 1, from }
        if (anchors.length) heading.anchors = anchors
        out.push(heading)
        if (belowIds.length) {
          i++
          offset += nextLine!.length + 1
        }
      }
      pendingAnchors = []
      continue
    }
    const next = lines[i + 1]
    if (next !== undefined && line.trim() && !NOT_PARAGRAPH.test(line)) {
      const level = SETEXT_1.test(next) ? 1 : SETEXT_2.test(next) ? 2 : 0
      if (level) {
        const inlineIds = extractAnchorIds(line).map((id) => id.toLowerCase())
        const anchors = [...new Set([...pendingAnchors, ...inlineIds])]
        const heading: Heading = { level, text: plainHeadingText(line), line: i + 1, from }
        if (anchors.length) heading.anchors = anchors
        out.push(heading)
        pendingAnchors = []
        i++
        offset += next.length + 1
        continue
      }
    }
    pendingAnchors = []
  }
  return out
}

/** Index of the heading that contains `line` (the last one at or above it). */
export function activeHeadingIndex(headings: Heading[], line: number): number {
  // Headings are in document order. Scrolling near the end of a long outline
  // should not revisit every preceding heading for each visible line.
  let lo = 0, hi = headings.length
  while (lo < hi) {
    const mid = lo + Math.floor((hi - lo) / 2)
    if (headings[mid].line <= line) lo = mid + 1
    else hi = mid
  }
  return lo - 1
}

/**
 * GitHub-style anchor for a heading, as generated tables of contents use:
 * lower case, punctuation dropped (letters of any script kept), spaces to
 * hyphens. `4. 请求体、请求头与 Cookie` -> `4-请求体请求头与-cookie`.
 */
export function headingSlug(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-')
}

/** Letters and digits only, for a forgiving second comparison. */
function looseKey(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
}

function normalizeFragment(fragment: string): string {
  let wanted = fragment.replace(/^#/, '')
  try {
    wanted = decodeURIComponent(wanted)
  } catch {
    // Keep the raw fragment.
  }
  return wanted.trim().toLowerCase()
}

/**
 * The heading a `#fragment` link points to. Repeated headings get `-1`,
 * `-2`… like GitHub; explicit `<a id="…">` anchors attached to a heading
 * match too; when no anchor matches exactly, headings are compared on their
 * letters and digits alone.
 */
export function findHeading(headings: Heading[], fragment: string): Heading | null {
  const wanted = normalizeFragment(fragment)
  if (!wanted) return null
  const seen = new Map<string, number>()
  for (const heading of headings) {
    const base = headingSlug(heading.text)
    const count = seen.get(base) ?? 0
    seen.set(base, count + 1)
    if ((count === 0 ? base : `${base}-${count}`) === wanted) return heading
    if (heading.anchors?.includes(wanted)) return heading
  }
  const loose = looseKey(wanted)
  return (loose && headings.find((heading) => looseKey(heading.text) === loose || heading.anchors?.some((a) => looseKey(a) === loose))) || null
}

/**
 * Fallback offset of an `<a id="…">` / `<a name="…">` tag anywhere in the
 * document (outside code fences), when it is not attached to a heading.
 */
export function findHtmlAnchorOffset(text: string, fragment: string): number | null {
  const wanted = normalizeFragment(fragment)
  if (!wanted) return null
  const lines = text.split('\n')
  let fence: string | null = null
  let offset = 0
  for (const line of lines) {
    const from = offset
    offset += line.length + 1
    const fenceMatch = FENCE.exec(line)
    if (fence) {
      if (fenceMatch && fenceMatch[1][0] === fence[0] && fenceMatch[1].length >= fence.length) fence = null
      continue
    }
    if (fenceMatch) {
      fence = fenceMatch[1]
      continue
    }
    if (extractAnchorIds(line).some((id) => id.toLowerCase() === wanted)) return from
  }
  return null
}
