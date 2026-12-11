/**
 * Reading marks written into the Markdown itself. Highlights: `==text==` is
 * yellow (the Obsidian / Typora convention), other colors use
 * `<mark class="green">`, which other editors still show as a highlight.
 * Underline: `<u>text</u>`. A highlight and an underline can nest.
 */
import { EditorSelection, EditorState, type SelectionRange, type TransactionSpec } from '@codemirror/state'
import { blockCloser, mathBlockOpen } from './math-syntax'

export const HIGHLIGHT_COLORS = ['yellow', 'green', 'blue', 'red'] as const
export type HighlightColor = (typeof HIGHLIGHT_COLORS)[number]
export type MarkStyle = HighlightColor | 'underline'
export const HIGHLIGHT_LABELS: Record<HighlightColor, string> = { yellow: '黄色', green: '绿色', blue: '蓝色', red: '红色' }

export interface MarkSpan {
  /** Offsets within the searched text (or the document, from `marksAt`). */
  from: number
  to: number
  innerFrom: number
  innerTo: number
  style: MarkStyle
}

const EQUALS = /==(?=[^\s=])(.*?[^\s=])==|==([^\s=])==/g
const MARK = /<mark(?:\s+class\s*=\s*["']([\w-]+)["'])?\s*>(.*?)<\/mark>/gi
const UNDERLINE = /<u>(.*?)<\/u>/gi

const asColor = (name: string | undefined): HighlightColor =>
  HIGHLIGHT_COLORS.includes(name?.toLowerCase() as HighlightColor) ? (name!.toLowerCase() as HighlightColor) : 'yellow'

/** Keeps only the outermost of spans that wrap each other (`<mark>==x==</mark>`). */
function outermost(spans: MarkSpan[]): MarkSpan[] {
  spans.sort((a, b) => a.from - b.from)
  return spans.filter((h, i) => !spans.some((o, j) => j !== i && o.from <= h.from && h.to <= o.to && (o.from < h.from || o.to > h.to)))
}

/** Highlights on one line of text, in order. */
export function findHighlights(text: string): MarkSpan[] {
  const out: MarkSpan[] = []
  for (const m of text.matchAll(EQUALS)) {
    out.push({ from: m.index, to: m.index + m[0].length, innerFrom: m.index + 2, innerTo: m.index + m[0].length - 2, style: 'yellow' })
  }
  for (const m of text.matchAll(MARK)) {
    const innerFrom = m.index + m[0].length - m[2].length - '</mark>'.length
    out.push({ from: m.index, to: m.index + m[0].length, innerFrom, innerTo: innerFrom + m[2].length, style: asColor(m[1]) })
  }
  return outermost(out)
}

/** `<u>` underlines on one line of text, in order. */
export function findUnderlines(text: string): MarkSpan[] {
  return outermost(
    [...text.matchAll(UNDERLINE)].map((m) => ({
      from: m.index,
      to: m.index + m[0].length,
      innerFrom: m.index + 3,
      innerTo: m.index + 3 + m[1].length,
      style: 'underline' as const
    }))
  )
}

const finderOf = (style: MarkStyle) => (style === 'underline' ? findUnderlines : findHighlights)

export function wrapMark(text: string, style: MarkStyle): string {
  if (style === 'underline') return `<u>${text}</u>`
  return style === 'yellow' ? `==${text}==` : `<mark class="${style}">${text}</mark>`
}

/** Length of the opening marker: `==`, `<u>` or `<mark class="…">`. */
const openingLength = (style: MarkStyle) => wrapMark('', style).length - (style === 'yellow' ? 2 : style === 'underline' ? 4 : '</mark>'.length)

/** Text with every marker of one kind removed, keeping what was inside. */
function stripMarks(text: string, find: (text: string) => MarkSpan[]): string {
  let out = text
  for (let guard = 0; guard < 8; guard++) {
    const spans = find(out)
    if (!spans.length) break
    for (const h of spans.reverse()) out = out.slice(0, h.from) + out.slice(h.innerFrom, h.innerTo) + out.slice(h.to)
  }
  return out
}

/** Spans of one kind on the line around `pos`, as document offsets. */
function lineSpans(state: EditorState, pos: number, find: (text: string) => MarkSpan[]): MarkSpan[] {
  const line = state.doc.lineAt(pos)
  return find(line.text).map((h) => ({
    ...h,
    from: h.from + line.from,
    to: h.to + line.from,
    innerFrom: h.innerFrom + line.from,
    innerTo: h.innerTo + line.from
  }))
}

/** Quote markers and indentation at the start of a line (`> `, `  `). */
const linePrefix = (text: string) => /^\s*(?:>\s?)*/.exec(text)![0]

/** A display formula block (`$$ … $$`, `\[ … \]`, a LaTeX environment, also in quotes), by line numbers. */
interface MathBlock {
  first: number
  last: number
}

/** Every display formula block in the document, in order. */
function displayBlocks(state: EditorState): MathBlock[] {
  const out: MathBlock[] = []
  for (let n = 1; n <= state.doc.lines; n++) {
    const body = state.doc.line(n).text.slice(linePrefix(state.doc.line(n).text).length)
    const open = mathBlockOpen(body)
    if (!open) continue
    const first = n
    if (!open.closed) {
      const closes = blockCloser(open, body)
      while (n < state.doc.lines && !closes(state.doc.line(n + 1).text.slice(linePrefix(state.doc.line(n + 1).text).length))) n++
      if (n < state.doc.lines) n++
    }
    out.push({ first, last: n })
  }
  return out
}

/**
 * A highlighted formula block is wrapped in lines of its own, with blank
 * lines between, so Markdown apps still parse the formula and browsers
 * draw the <mark> around it:
 *
 *     <mark class="green">
 *
 *     $$ … $$
 *
 *     </mark>
 */
const BLOCK_MARK_OPEN = /^<mark(?:\s+class\s*=\s*["']([\w-]+)["'])?\s*>$/i
const BLOCK_MARK_CLOSE = /^<\/mark\s*>$/i
const blockTag = (color: HighlightColor) => (color === 'yellow' ? '<mark>' : `<mark class="${color}">`)

/** A line's text without quote markers and surrounding spaces. */
const bodyOf = (text: string) => text.slice(linePrefix(text).length).trim()
const lineBody = (state: EditorState, n: number) => bodyOf(state.doc.line(n).text)

/** The `<mark>` lines around a block, if it has them. */
function blockWrapper(state: EditorState, block: MathBlock): { open: number; close: number; color: HighlightColor } | null {
  const open = block.first - 2
  const close = block.last + 2
  if (open < 1 || close > state.doc.lines) return null
  if (lineBody(state, block.first - 1) || lineBody(state, block.last + 1)) return null
  const start = BLOCK_MARK_OPEN.exec(lineBody(state, open))
  if (!start || !BLOCK_MARK_CLOSE.test(lineBody(state, close))) return null
  return { open, close, color: asColor(start[1]) }
}

/** Highlight color of the formula block spanning lines first…last (live preview draws it). */
export function blockMarkAround(state: EditorState, first: number, last: number): HighlightColor | null {
  return blockWrapper(state, { first, last })?.color ?? null
}

/** A `<mark>` line of its own, opening a highlighted formula block. */
export const isBlockMarkOpen = (text: string): boolean => BLOCK_MARK_OPEN.test(bodyOf(text))
/** A `</mark>` line of its own, closing a highlighted formula block. */
export const isBlockMarkClose = (text: string): boolean => BLOCK_MARK_CLOSE.test(bodyOf(text))
/** Either of them (hidden off the cursor, like other markers). */
export const isBlockMarkLine = (text: string): boolean => isBlockMarkOpen(text) || isBlockMarkClose(text)

/** The wrapped block as a mark span: outer = the <mark> lines, inner = the formula. */
function blockSpan(state: EditorState, block: MathBlock): MarkSpan | null {
  const wrapper = blockWrapper(state, block)
  if (!wrapper) return null
  return {
    from: state.doc.line(wrapper.open).from,
    to: state.doc.line(wrapper.close).to,
    innerFrom: state.doc.line(block.first).from,
    innerTo: state.doc.line(block.last).to,
    style: wrapper.color
  }
}

/** Changes that highlight, recolor or unhighlight one formula block. */
function toggleBlock(state: EditorState, block: MathBlock, color: HighlightColor): { from: number; to: number; insert: string }[] {
  const first = state.doc.line(block.first)
  const last = state.doc.line(block.last)
  const span = blockSpan(state, block)
  if (span) {
    if (span.style === color) {
      return [
        { from: span.from, to: span.innerFrom, insert: '' },
        { from: span.innerTo, to: span.to, insert: '' }
      ]
    }
    const open = state.doc.line(blockWrapper(state, block)!.open)
    const prefix = linePrefix(open.text)
    return [{ from: open.from + prefix.length, to: open.to, insert: blockTag(color) }]
  }
  const prefix = linePrefix(first.text)
  const blank = prefix.trimEnd()
  const tag = blockTag(color)
  // A <mark> line right after a paragraph would join it: keep blank lines outside too.
  const before = block.first > 1 && lineBody(state, block.first - 1) ? `${blank}\n` : ''
  const after = block.last < state.doc.lines && lineBody(state, block.last + 1) ? `\n${blank}` : ''
  return [
    { from: first.from, to: first.from, insert: `${before}${prefix}${tag}\n${blank}\n` },
    { from: last.to, to: last.to, insert: `\n${blank}\n${prefix}</mark>${after}` }
  ]
}

/** Lines that are never marked as text: formula blocks and their <mark> lines. */
function blockLines(state: EditorState, blocks: MathBlock[]): Set<number> {
  const out = new Set<number>()
  for (const block of blocks) {
    for (let n = block.first; n <= block.last; n++) out.add(n)
    const wrapper = blockWrapper(state, block)
    if (wrapper) out.add(wrapper.open).add(wrapper.close)
  }
  return out
}

/** The formula block holding both ends of the selection, if any. */
function blockAtSelection(state: EditorState, blocks: MathBlock[]): MathBlock | null {
  const { from, to } = state.selection.main
  const a = state.doc.lineAt(from).number
  const b = state.doc.lineAt(to).number
  return blocks.find((block) => block.first <= a && b <= block.last) ?? null
}

/** Every highlight and underline around the main selection (or cursor). */
export function marksAt(state: EditorState): MarkSpan[] {
  const { from, to } = state.selection.main
  const block = blockAtSelection(state, displayBlocks(state))
  if (block) {
    const span = blockSpan(state, block)
    return span ? [span] : []
  }
  if (state.doc.lineAt(from).number !== state.doc.lineAt(to).number) return []
  return [findHighlights, findUnderlines].flatMap((find) => lineSpans(state, from, find).filter((h) => h.from <= from && to <= h.to))
}

/** Removes every mark around the selection, keeping the text selected; null when there is none. */
export function removeMarks(state: EditorState): TransactionSpec | null {
  const spans = marksAt(state)
  if (!spans.length) return null
  const deletions = spans.flatMap((h) => [
    { from: h.from, to: h.innerFrom },
    { from: h.innerTo, to: h.to }
  ])
  deletions.sort((a, b) => a.from - b.from)
  const changes = state.changes(deletions)
  const inner = spans.reduce((a, h) => (h.innerTo - h.innerFrom < a.innerTo - a.innerFrom ? h : a))
  return {
    changes,
    selection: EditorSelection.range(changes.mapPos(inner.innerFrom, 1), changes.mapPos(inner.innerTo, -1)),
    userEvent: 'input.format',
    scrollIntoView: true
  }
}

/** One line's part of a selection: [from, to) in document offsets; lines in `skip` are left out. */
function lineSegments(state: EditorState, range: SelectionRange, skip: Set<number>): [number, number][] {
  const out: [number, number][] = []
  const lastLine = state.doc.lineAt(range.to).number
  for (let n = state.doc.lineAt(range.from).number; n <= lastLine; n++) {
    if (skip.has(n)) continue
    const line = state.doc.line(n)
    const a = Math.max(range.from, line.from)
    const b = Math.min(range.to, line.to)
    if (b > a) out.push([a, b])
  }
  return out
}

/** A change to the text, and where its marked text sits in the new document. */
interface MarkEdit {
  changes: { from: number; to: number; insert: string }[]
  /** Selection after the edit, from positions in the old document. */
  select: (map: (pos: number, assoc: -1 | 1) => number) => [number, number]
}

/** Marks (or unmarks) one line's part of the selection. */
function markSegment(state: EditorState, a: number, b: number, style: MarkStyle): MarkEdit | null {
  const find = finderOf(style)
  const spans = lineSpans(state, a, find)
  const enclosing = spans.find((h) => h.from <= a && b <= h.to)
  if (enclosing) {
    const inner = state.sliceDoc(enclosing.innerFrom, enclosing.innerTo)
    const insert = enclosing.style === style ? inner : wrapMark(inner, style)
    const offset = insert === inner ? 0 : openingLength(style)
    return {
      changes: [{ from: enclosing.from, to: enclosing.to, insert }],
      select: (map) => [map(enclosing.from, -1) + offset, map(enclosing.from, -1) + offset + inner.length]
    }
  }
  // Trim spaces: `== x ==` is not a highlight.
  const text = state.sliceDoc(a, b)
  a += text.length - text.trimStart().length
  b -= text.length - text.trimEnd().length
  if (b <= a) return null
  for (const h of spans) {
    if (h.from < b && h.to > a) {
      a = Math.min(a, h.from)
      b = Math.max(b, h.to)
    }
  }
  const inner = stripMarks(state.sliceDoc(a, b), find)
  const from = a
  return {
    changes: [{ from: a, to: b, insert: wrapMark(inner, style) }],
    select: (map) => [map(from, -1) + openingLength(style), map(from, -1) + openingLength(style) + inner.length]
  }
}

/**
 * Applies `style` to the selection. Selecting (or sitting inside) a mark of
 * the same style removes it; a highlight of another color is recolored; a
 * selection overlapping marks of the same kind merges them. Highlights and
 * underlines are independent and nest. Multi-line selections are marked line
 * by line; a display formula block touched by the selection (or holding the
 * cursor) is highlighted as a whole, with <mark> lines around it, and never
 * underlined. Null when nothing is selected.
 */
export function toggleMark(state: EditorState, style: MarkStyle): TransactionSpec | null {
  const main = state.selection.main
  const blocks = displayBlocks(state)
  const edits: MarkEdit[] = []
  const blockEdit = (block: MathBlock, color: HighlightColor): MarkEdit => ({
    changes: toggleBlock(state, block, color),
    select: (map) => [map(state.doc.line(block.first).from, 1), map(state.doc.line(block.last).to, -1)]
  })
  if (main.empty) {
    const block = blockAtSelection(state, blocks)
    if (block) {
      if (style === 'underline') return null
      edits.push(blockEdit(block, style))
    } else if (lineSpans(state, main.from, finderOf(style)).some((h) => h.from <= main.from && main.from <= h.to)) {
      const edit = markSegment(state, main.from, main.to, style)
      if (edit) edits.push(edit)
    } else return null
  } else {
    for (const [a, b] of lineSegments(state, main, blockLines(state, blocks))) {
      const edit = markSegment(state, a, b, style)
      if (edit) edits.push(edit)
    }
    if (style !== 'underline') {
      for (const block of blocks) {
        if (state.doc.line(block.first).from < main.to && main.from < state.doc.line(block.last).to) edits.push(blockEdit(block, style))
      }
    }
  }
  if (!edits.length) return null
  const changes = state.changes(edits.flatMap((e) => e.changes).sort((x, y) => x.from - y.from))
  const map = (pos: number, assoc: -1 | 1) => changes.mapPos(pos, assoc)
  const ends = edits.map((e) => e.select(map))
  return {
    changes,
    selection: EditorSelection.range(Math.min(...ends.map((e) => e[0])), Math.max(...ends.map((e) => e[1]))),
    userEvent: 'input.format',
    scrollIntoView: true
  }
}

/** The highlight color whose inner text contains [from, to) on a line, if any (formulas inside highlights). */
export function highlightAround(text: string, from: number, to: number): HighlightColor | null {
  const h = findHighlights(text).find((span) => span.innerFrom <= from && to <= span.innerTo)
  return h ? (h.style as HighlightColor) : null
}

/**
 * toggleMark for plain text with a selection (a table cell's edit box): the
 * same rules as in the editor. Null without a selection or a change.
 */
export function toggleMarkInText(text: string, start: number, end: number, style: MarkStyle | 'clear'): { text: string; start: number; end: number } | null {
  if (start === end) return null
  const state = EditorState.create({ doc: text, selection: EditorSelection.range(start, end) })
  const spec = style === 'clear' ? removeMarks(state) : toggleMark(state, style)
  if (!spec) return null
  const next = state.update(spec).state
  return { text: next.doc.toString(), start: next.selection.main.from, end: next.selection.main.to }
}

