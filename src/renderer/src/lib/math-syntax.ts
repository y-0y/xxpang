/**
 * Where formulas start and end. One set of rules, shared by the editor's
 * parser, table cells and export, so they always agree.
 *
 * Inline (inside a line of text):
 *   $…$      Pandoc rules: no space just inside the dollars, closing $ not
 *            followed by a digit, so "$5 and $6" stays text.
 *   $$…$$    a display formula written inside the text.
 *   \(…\)    LaTeX inline math, as ChatGPT and many converters write it.
 *   \[…\]    LaTeX display math inside the text. Pandoc also writes "\[1\]"
 *            for a literal "[1]", so this needs something that looks like
 *            math inside (a command, ^, _, =, …).
 *
 * Blocks (starting a line, may span lines, may interrupt a paragraph):
 *   $$ … $$, \[ … \], and \begin{equation|align|gather|…} … \end{…}.
 */

const DOLLAR = 36
const BACKSLASH = 92
const NEWLINE = 10

export interface InlineMatch {
  /** End of the whole formula, delimiters included. */
  end: number
  /** Length of the opening and closing delimiters. */
  open: number
  close: number
  display: boolean
}

function isSpace(code: number): boolean {
  return code === 32 || code === 9 || code === NEWLINE || code === 13 || code === -1
}

/** Text that is plausibly math, for the ambiguous `\[…\]` inline form. */
const LOOKS_LIKE_MATH = /\\[a-zA-Z]|[\^_=<>+{}]/

/**
 * The inline formula starting at `pos`, or null. `charAt` returns -1 past
 * the end; formulas never span lines.
 */
export function matchInlineMath(charAt: (i: number) => number, pos: number, end: number): InlineMatch | null {
  const first = charAt(pos)
  if (first === BACKSLASH) return matchBackslash(charAt, pos, end)
  if (first !== DOLLAR || charAt(pos - 1) === BACKSLASH) return null
  const double = charAt(pos + 1) === DOLLAR
  const open = double ? 2 : 1
  if (isSpace(charAt(pos + open))) return null
  for (let i = pos + open; i < end; i++) {
    const c = charAt(i)
    if (c === BACKSLASH) {
      i++
      continue
    }
    if (c === NEWLINE || crossesCode(charAt, i, end)) return null
    if (c !== DOLLAR) continue
    if (double) {
      if (charAt(i + 1) !== DOLLAR || i === pos + open) return null
      return { end: i + 2, open: 2, close: 2, display: true }
    }
    if (i === pos + 1 || isSpace(charAt(i - 1))) return null
    const after = charAt(i + 1)
    if (after >= 48 && after <= 57) return null
    if (looksLikePrice(charAt, pos + 1, i)) return null
    return { end: i + 1, open: 1, close: 1, display: false }
  }
  return null
}

/**
 * A code span starting at `i` (a run of backticks with a matching run later
 * on the line). Code wins over formulas, so a formula may not cross one.
 */
function crossesCode(charAt: (i: number) => number, i: number, end: number): boolean {
  if (charAt(i) !== 96 /* ` */) return false
  let run = 1
  while (charAt(i + run) === 96) run++
  for (let j = i + run; j < end; j++) {
    const c = charAt(j)
    if (c === NEWLINE) return false
    if (c !== 96) continue
    let close = 1
    while (charAt(j + close) === 96) close++
    if (close === run) return true
    j += close - 1
  }
  return false
}

/** Chinese characters or full-width punctuation. */
const CJK = /[　-〿㐀-鿿＀-￯]/

/**
 * "花了$6，然后$x$": a "$" before a number whose span runs into Chinese text
 * is a price, not the start of a formula.
 */
function looksLikePrice(charAt: (i: number) => number, from: number, to: number): boolean {
  const first = charAt(from)
  if (first < 48 || first > 57) return false
  for (let j = from; j < to; j++) if (CJK.test(String.fromCharCode(charAt(j)))) return true
  return false
}

/** `\(…\)` or `\[…\]`. */
function matchBackslash(charAt: (i: number) => number, pos: number, end: number): InlineMatch | null {
  const kind = charAt(pos + 1)
  if (kind !== 40 /* ( */ && kind !== 91 /* [ */) return null
  const closer = kind === 40 ? 41 /* ) */ : 93 /* ] */
  for (let i = pos + 2; i < end; i++) {
    const c = charAt(i)
    if (c === NEWLINE || crossesCode(charAt, i, end)) return null
    if (c !== BACKSLASH) continue
    if (charAt(i + 1) === closer) {
      if (i === pos + 2) return null
      if (kind === 91) {
        let body = ''
        for (let j = pos + 2; j < i; j++) body += String.fromCharCode(charAt(j))
        if (!LOOKS_LIKE_MATH.test(body)) return null
      }
      return { end: i + 2, open: 2, close: 2, display: kind === 91 }
    }
    // A command or escaped character (\\, \{, \alpha): never a closer.
    i++
  }
  return null
}

/** `matchInlineMath` over a plain string. */
export function matchInlineMathIn(text: string, pos: number): InlineMatch | null {
  return matchInlineMath((i) => (i >= 0 && i < text.length ? text.charCodeAt(i) : -1), pos, text.length)
}

/** Whether an inline formula's opening delimiter makes it a display formula. */
export function isDisplayOpen(delimiter: string): boolean {
  return delimiter === '$$' || delimiter === '\\['
}

/** Environments KaTeX draws on their own, written without $$ around them. */
const ENVIRONMENTS =
  'equation|align|alignat|flalign|gather|multline|eqnarray|split|aligned|alignedat|gathered|cases|dcases|rcases|matrix|pmatrix|bmatrix|Bmatrix|vmatrix|Vmatrix|smallmatrix|array|subarray|CD'
const BEGIN = new RegExp(`^\\\\begin\\{((?:${ENVIRONMENTS})\\*?)\\}`)

export interface BlockOpen {
  kind: '$$' | '\\[' | 'env'
  /** Environment name for `\begin{…}` blocks. */
  env?: string
  /** True when the block opens and closes on this same line. */
  closed: boolean
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Depth change of `\begin{env}` / `\end{env}` in a line. */
function envDepth(line: string, env: string): number {
  const name = escapeRegExp(env)
  const begins = line.match(new RegExp(`\\\\begin\\{${name}\\}`, 'g'))?.length ?? 0
  const ends = line.match(new RegExp(`\\\\end\\{${name}\\}`, 'g'))?.length ?? 0
  return begins - ends
}

/**
 * Whether a line (after any quote or list markers) opens a display block.
 * A line like "$$x$$ and more text" is not a block: its formula is inline.
 */
export function mathBlockOpen(content: string): BlockOpen | null {
  const text = content.trimEnd()
  if (text.startsWith('$$')) {
    const close = text.indexOf('$$', 2)
    if (close < 0) return { kind: '$$', closed: false }
    if (close === 2 && text.length === 4) return null
    return close + 2 === text.length && close > 2 ? { kind: '$$', closed: true } : null
  }
  if (text.startsWith('\\[')) {
    const close = text.indexOf('\\]', 2)
    if (close < 0) return { kind: '\\[', closed: false }
    return close + 2 === text.length && close > 2 ? { kind: '\\[', closed: true } : null
  }
  const begin = BEGIN.exec(text)
  if (begin) {
    const env = begin[1]
    const depth = envDepth(text, env)
    if (depth > 0) return { kind: 'env', env, closed: false }
    // Opens and closes here: a block only if nothing follows the \end.
    return text.endsWith(`\\end{${env}}`) ? { kind: 'env', env, closed: true } : null
  }
  return null
}

/**
 * Tracks a multi-line block: `next(line)` returns true on the line that
 * closes it.
 */
export function blockCloser(open: BlockOpen, firstLine: string): (line: string) => boolean {
  if (open.kind === '$$') return (line) => /\$\$\s*$/.test(line)
  if (open.kind === '\\[') return (line) => /\\\]\s*$/.test(line)
  let depth = envDepth(firstLine, open.env!)
  return (line) => {
    depth += envDepth(line, open.env!)
    return depth <= 0
  }
}

/** The TeX of a display block: without `$$` / `\[ \]` fences (environments stay, KaTeX draws them). */
export function blockTex(source: string): string {
  let text = source.trim()
  if (text.startsWith('$$')) text = text.slice(2).replace(/\$\$\s*$/, '')
  else if (text.startsWith('\\[')) text = text.slice(2).replace(/\\\]\s*$/, '')
  return text.trim()
}

/** Every inline formula in a line of text, for places outside the editor. */
export function findInlineMath(text: string): { from: number; to: number; tex: string; display: boolean }[] {
  const found: { from: number; to: number; tex: string; display: boolean }[] = []
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    if (c === 96 /* ` */) {
      // Inline code: skip to the matching run of backticks.
      let run = 1
      while (text.charCodeAt(i + run) === 96) run++
      const close = text.indexOf('`'.repeat(run), i + run)
      if (close >= 0) i = close + run - 1
      else i += run - 1
      continue
    }
    if (c !== DOLLAR && c !== BACKSLASH) continue
    const match = matchInlineMathIn(text, i)
    if (match) {
      found.push({ from: i, to: match.end, tex: text.slice(i + match.open, match.end - match.close), display: match.display })
      i = match.end - 1
    } else if (c === BACKSLASH) i++
  }
  return found
}
