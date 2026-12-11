/**
 * Renders GFM tables as real tables. A table spans several lines, so its
 * replacement must come from a state field (view plugins cannot replace line
 * breaks). In edit mode the table stays rendered and its cells are edited in
 * place (only the cell's own characters change in the source); rows,
 * columns and alignment come from a small bar, and "源码" shows the source.
 */
import { markdownLanguage } from '@codemirror/lang-markdown'
import { HIGHLIGHT_COLORS, toggleMarkInText, type HighlightColor, type MarkStyle } from '../lib/highlight-mark'
import { nowrapCells, textEm } from '../lib/table-cells'
import { syntaxTree } from '@codemirror/language'
import { type EditorState, type Extension, type Range, StateEffect, StateField } from '@codemirror/state'
import { Decoration, type DecorationSet, EditorView, WidgetType } from '@codemirror/view'
import type { SyntaxNode } from '@lezer/common'
import type { MarkdownConfig, MarkdownParser } from '@lezer/markdown'
import { isDisplayOpen, matchInlineMathIn } from '../lib/math-syntax'
import { equationIndexOf, fillFormula, mathSyntax } from './math'
import { matchReference, referenceText, resolveReferences, type LabelTarget } from '../lib/equation-refs'
import { parseWikiLink } from '../../../shared/link-resolve'
import { wikiLinkSyntax } from './wikilinks'
import { commandForKey } from '../lib/shortcut-hints'
import { MARK_COMMANDS } from './mark-bar'

/** The highlight or underline a key press asks for, by the app's shortcuts. */
function cellMarkStyle(event: KeyboardEvent): MarkStyle | null {
  const id = commandForKey(event)
  const found = (Object.entries(MARK_COMMANDS) as [MarkStyle, string][]).find(([, command]) => command === id)
  return found ? found[0] : null
}

export type Align = 'left' | 'center' | 'right' | null

export interface TableCell {
  text: string
  /** Offsets of the trimmed cell text, relative to the table source. */
  from: number
  to: number
}

export interface ParsedTable {
  header: TableCell[]
  rows: TableCell[][]
  align: Align[]
  columns: number
}

function makeCell(line: string, a: number, b: number, offset: number): TableCell {
  const raw = line.slice(a, b)
  const lead = raw.length - raw.trimStart().length
  const text = raw.trim()
  const from = offset + a + lead
  return { text, from, to: from + text.length }
}

/** Splits a row on pipes that are neither escaped nor inside code spans. */
export function splitRow(line: string, offset = 0): TableCell[] {
  let start = line.length - line.trimStart().length
  let end = line.trimEnd().length
  if (line[start] === '|') start++
  if (end > start && line[end - 1] === '|' && line[end - 2] !== '\\') end--
  const cells: TableCell[] = []
  let cellStart = start
  let openTicks = 0
  for (let i = start; i < end; i++) {
    const ch = line[i]
    // A "|" inside a formula ($|x|$, \(\|v\|\)) belongs to the formula.
    if (openTicks === 0 && (ch === '$' || (ch === '\\' && (line[i + 1] === '(' || line[i + 1] === '[')))) {
      const math = matchInlineMathIn(line.slice(0, end), i)
      if (math) {
        i = math.end - 1
        continue
      }
    }
    if (ch === '\\') {
      i++
      continue
    }
    if (ch === '`') {
      let run = 1
      while (line[i + run] === '`') run++
      if (openTicks === 0) openTicks = run
      else if (openTicks === run) openTicks = 0
      i += run - 1
      continue
    }
    if (ch === '|' && openTicks === 0) {
      cells.push(makeCell(line, cellStart, i, offset))
      cellStart = i + 1
    }
  }
  cells.push(makeCell(line, cellStart, end, offset))
  return cells
}

const DELIMITER = /^:?-+:?$/

/** `> ` quote markers (possibly nested) or list indentation before a table row. */
const CONTAINER_PREFIX = /^(?:[ \t]*>[ \t]?)+|^[ \t]+/

/** True when the table sits inside a blockquote. */
export function isQuotedTable(source: string): boolean {
  return /^[ \t]*>/.test(source)
}

export function parseTable(source: string): ParsedTable | null {
  const lines: string[] = []
  const offsets: number[] = []
  let pos = 0
  // Rows inside quotes or lists keep their container prefix; cells are parsed
  // after it, with offsets still pointing into the original source.
  for (const raw of source.split('\n')) {
    const prefix = CONTAINER_PREFIX.exec(raw)?.[0].length ?? 0
    lines.push(raw.slice(prefix))
    offsets.push(pos + prefix)
    pos += raw.length + 1
  }
  if (lines.length < 2) return null
  const delimiter = splitRow(lines[1]).map((c) => c.text.replace(/\s+/g, ''))
  if (!delimiter.every((c) => DELIMITER.test(c))) return null
  const align: Align[] = delimiter.map((c) =>
    c.startsWith(':') && c.endsWith(':') ? 'center' : c.endsWith(':') ? 'right' : c.startsWith(':') ? 'left' : null
  )
  const header = splitRow(lines[0], offsets[0])
  const rows = lines
    .slice(2)
    .map((line, i) => ({ line, offset: offsets[i + 2] }))
    .filter(({ line }) => line.trim())
    .map(({ line, offset }) => splitRow(line, offset))
  const columns = Math.max(header.length, align.length)
  return { header, rows, align, columns }
}

/** A table as plain cell strings, for structural edits. */
export interface TableModel {
  header: string[]
  rows: string[][]
  align: Align[]
}

export function tableModel(table: ParsedTable): TableModel {
  const pad = (cells: TableCell[]) => Array.from({ length: table.columns }, (_, c) => cells[c]?.text ?? '')
  return {
    header: pad(table.header),
    rows: table.rows.map(pad),
    align: Array.from({ length: table.columns }, (_, c) => table.align[c] ?? null)
  }
}

/** Text typed into a cell, made safe for a table row: pipes escaped, one line. */
export function escapeCell(text: string): string {
  return text
    .replace(/\r?\n/g, ' ')
    .replace(/(^|[^\\])\|/g, '$1\\|')
    .replace(/(^|[^\\])\|/g, '$1\\|')
    .trim()
}

/** A cell's source shown for editing: escaped pipes back to plain ones. */
export function unescapeCell(text: string): string {
  return text.replace(/\\\|/g, '|')
}

const DELIM: Record<string, string> = { left: ':---', center: ':---:', right: '---:' }

/** Markdown for a model; `prefix` keeps quote markers or list indentation. */
export function serializeTable(model: TableModel, prefix = ''): string {
  const row = (cells: string[]) => `${prefix}| ${cells.map((c) => c || ' ').join(' | ')} |`
  const delimiter = `${prefix}| ${model.align.map((a) => (a ? DELIM[a] : '---')).join(' | ')} |`
  return [row(model.header), delimiter, ...model.rows.map(row)].join('\n')
}

export function insertRow(model: TableModel, at: number): TableModel {
  const rows = model.rows.slice()
  rows.splice(Math.max(0, Math.min(at, rows.length)), 0, model.header.map(() => ''))
  return { ...model, rows }
}

export function deleteRow(model: TableModel, at: number): TableModel {
  if (model.rows.length === 0) return model
  return { ...model, rows: model.rows.filter((_, i) => i !== at) }
}

export function insertColumn(model: TableModel, at: number): TableModel {
  const put = <T,>(cells: T[], value: T) => {
    const next = cells.slice()
    next.splice(Math.max(0, Math.min(at, next.length)), 0, value)
    return next
  }
  return { header: put(model.header, ''), rows: model.rows.map((r) => put(r, '')), align: put(model.align, null) }
}

export function deleteColumn(model: TableModel, at: number): TableModel {
  if (model.header.length <= 1) return model
  const drop = <T,>(cells: T[]) => cells.filter((_, i) => i !== at)
  return { header: drop(model.header), rows: model.rows.map(drop), align: drop(model.align) }
}

/** Left → center → right → none. */
export function cycleAlign(model: TableModel, column: number): TableModel {
  const order: Align[] = ['left', 'center', 'right', null]
  const align = model.align.slice()
  align[column] = order[(order.indexOf(align[column] ?? null) + 1) % order.length]
  return { ...model, align }
}

/** Quote markers or list indentation in front of a table's first row. */
export function tablePrefix(source: string): string {
  return CONTAINER_PREFIX.exec(source.split('\n')[0])?.[0] ?? ''
}

/** A new 3 × 2 table to insert at the cursor. */
export const NEW_TABLE = '| 列 1 | 列 2 | 列 3 |\n| --- | --- | --- |\n|   |   |   |\n|   |   |   |'

const INLINE_TAGS: Record<string, string> = {
  StrongEmphasis: 'strong',
  Emphasis: 'em',
  Strikethrough: 's',
  InlineCode: 'code',
  Link: 'a',
  URL: 'a',
  Autolink: 'a'
}
const MARKS = new Set(['EmphasisMark', 'StrikethroughMark', 'CodeMark', 'LinkMark', 'LinkTitle', 'LinkLabel', 'HighlightMark'])

/** `==text==` highlights in cells, delimited like ~~strike~~ (not next to a space on the inside). */
const HighlightDelim = { resolve: 'Highlight', mark: 'HighlightMark' }
const EQUALS = 61
const highlightSyntax: MarkdownConfig = {
  defineNodes: ['Highlight', 'HighlightMark'],
  parseInline: [
    {
      name: 'Highlight',
      parse(cx, next, pos) {
        if (next !== EQUALS || cx.char(pos + 1) !== EQUALS || cx.char(pos + 2) === EQUALS || cx.char(pos - 1) === EQUALS) return -1
        const after = cx.slice(pos + 2, pos + 3)
        const before = cx.slice(pos - 1, pos)
        return cx.addDelimiter(HighlightDelim, pos, pos + 2, !/^\s?$/.test(after), !/^\s?$/.test(before))
      },
      after: 'Emphasis'
    }
  ]
}

/** Inline Markdown in cells, formulas and highlights included. */
const cellParser = (markdownLanguage.parser as MarkdownParser).configure([mathSyntax, wikiLinkSyntax, highlightSyntax])

/** Highlights or underlines the selection in a table cell's edit box (the same rules as in the editor). */
export function markCellInput(input: HTMLTextAreaElement, style: MarkStyle | 'clear'): boolean {
  const result = toggleMarkInText(input.value, input.selectionStart, input.selectionEnd, style)
  if (!result) return false
  input.value = result.text
  input.setSelectionRange(result.start, result.end)
  input.dispatchEvent(new Event('input'))
  return true
}

/** Where each text node of a rendered cell starts in the cell's source text. */
const textSource = new WeakMap<object, number>()

/** Appends text[from, to) as a text node that remembers where it came from. */
function addText(into: HTMLElement, text: string, from: number, to: number): void {
  const node = document.createTextNode(text.slice(from, to))
  textSource.set(node, from)
  into.append(node)
}

/** Marks a piece drawn as a whole (a formula, a link alias) with its source range. */
function setSource(element: HTMLElement, from: number, to: number): void {
  element.dataset.sf = String(from)
  element.dataset.st = String(to)
}

/**
 * Where one end of a selection inside a rendered cell is in the cell's
 * source text. A formula (or another piece drawn from different text)
 * counts as a whole: an end inside it moves to its edge.
 */
function sourceOffset(cell: HTMLElement, range: ReturnType<Selection['getRangeAt']>, start: boolean): number | null {
  const container = start ? range.startContainer : range.endContainer
  const offset = start ? range.startOffset : range.endOffset
  const atom = (container instanceof Element ? container : container.parentElement)?.closest<HTMLElement>('[data-sf]')
  if (atom && cell.contains(atom)) return Number(start ? atom.dataset.sf : atom.dataset.st)
  const known = textSource.get(container)
  if (known !== undefined) return known + offset
  // Between nodes: the first (or last) piece the selection covers.
  const pieces: Node[] = []
  const walker = document.createTreeWalker(cell, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      node instanceof HTMLElement && node.dataset.sf !== undefined
        ? NodeFilter.FILTER_ACCEPT
        : node.parentElement?.closest('[data-sf]')
          ? NodeFilter.FILTER_REJECT
          : textSource.has(node)
            ? NodeFilter.FILTER_ACCEPT
            : NodeFilter.FILTER_SKIP
  })
  for (let node = walker.nextNode(); node; node = walker.nextNode()) if (range.intersectsNode(node)) pieces.push(node)
  const piece = start ? pieces[0] : pieces[pieces.length - 1]
  if (!piece) return null
  if (piece instanceof HTMLElement) return Number(start ? piece.dataset.sf : piece.dataset.st)
  return textSource.get(piece)! + (start ? 0 : (piece.textContent ?? '').length)
}

/**
 * The document range of text selected inside one rendered table cell. The
 * table is a widget, so selecting in it does not move the editor's
 * selection; the selection's ends are mapped back to the cell's source
 * (formulas inside it included).
 */
export function selectedCellRange(view: EditorView) {
  const selection = view.dom.ownerDocument.getSelection()
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null
  const range = selection.getRangeAt(0)
  const cellOf = (node: Node | null) =>
    (node instanceof Element ? node : node?.parentElement)?.closest<HTMLElement>('.cm-lp-table-wrap td[data-from], .cm-lp-table-wrap th[data-from]') ?? null
  const cell = cellOf(range.startContainer)
  if (!cell || cell !== cellOf(range.endContainer) || !view.dom.contains(cell)) return null
  if (!range.toString().trim()) return null
  const start = sourceOffset(cell, range, true)
  const end = sourceOffset(cell, range, false)
  if (start === null || end === null || end <= start) return null
  // Cell offsets count from the table's start; the widget's position makes them absolute.
  const from = view.posAtDOM(cell) + Number(cell.dataset.from)
  return { from: from + start, to: from + end, domRange: range }
}

/** `<mark class="green">` → green; a missing or unknown class is yellow (as in the editor). */
function markColor(attributes: string): string {
  const color = /class\s*=\s*["']?([\w-]+)/i.exec(attributes)?.[1]?.toLowerCase()
  return HIGHLIGHT_COLORS.includes(color as HighlightColor) ? color! : 'yellow'
}

/** Builds DOM for inline Markdown. Text is only ever set via text nodes (formulas via KaTeX). */
export function renderInline(text: string, parent: HTMLElement, labels: Map<string, LabelTarget> = new Map()): void {
  const tree = cellParser.parse(text)
  const paragraph = tree.topNode.firstChild
  const walk = (node: SyntaxNode, root: HTMLElement, from: number, to: number) => {
    let pos = from
    // <mark> / <u> tags are separate nodes: content between them goes into their element.
    const open: HTMLElement[] = []
    const out = () => open[open.length - 1] ?? root
    for (let child = node.firstChild; child; child = child.nextSibling) {
      const into = out()
      if (child.from > pos) addText(into, text, pos, child.from)
      pos = child.to
      if (MARKS.has(child.name)) continue
      if (child.name === 'HTMLTag') {
        const source = text.slice(child.from, child.to)
        const start = /^<(mark|u)(\s[^>]*)?>$/i.exec(source)
        const name = start?.[1].toLowerCase()
        if (start && new RegExp(`</${name}\\s*>`, 'i').test(text.slice(child.to, to))) {
          const span = document.createElement('span')
          span.className = name === 'u' ? 'cm-lp-u' : `cm-lp-hl cm-lp-hl-${markColor(start[2] ?? '')}`
          into.append(span)
          open.push(span)
          continue
        }
        if (/^<\/(mark|u)\s*>$/i.test(source) && open.length) {
          open.pop()
          continue
        }
        addText(into, text, child.from, child.to)
        continue
      }
      if (child.name === 'Highlight') {
        const span = document.createElement('span')
        span.className = 'cm-lp-hl cm-lp-hl-yellow'
        walk(child, span, child.from, child.to)
        into.append(span)
        continue
      }
      if (child.name === 'URL' && child.parent?.name === 'Link') continue
      if (child.name === 'InlineMath') {
        const marks = child.getChildren('MathMark')
        const tex = marks.length === 2 ? text.slice(marks[0].to, marks[1].from) : ''
        if (!tex.trim()) {
          addText(into, text, child.from, child.to)
          continue
        }
        const span = document.createElement('span')
        span.className = 'cm-lp-math'
        setSource(span, child.from, child.to)
        fillFormula(span, tex, isDisplayOpen(text.slice(marks[0].from, marks[0].to)), resolveReferences(tex, labels))
        into.append(span)
        continue
      }
      if (child.name === 'MathRef') {
        // \eqref{key}: its number, as in the text around the table.
        const ref = matchReference(text.slice(child.from, child.to))
        const span = document.createElement('span')
        span.className = 'cm-lp-eqref'
        setSource(span, child.from, child.to)
        span.textContent = ref ? referenceText(ref.kind, labels.get(ref.key)) : text.slice(child.from, child.to)
        into.append(span)
        continue
      }
      if (child.name === 'WikiLink') {
        // [[note|alias]]: shown by its alias, else its text, like live preview.
        const body = text.slice(child.from, child.to).replace(/^!?\[\[|\]\]$/g, '')
        const a = document.createElement('a')
        a.title = body
        setSource(a, child.from, child.to)
        a.append(parseWikiLink(body).alias || body)
        into.append(a)
        continue
      }
      if (child.name === 'Link' && !child.getChild('URL') && !child.getChild('LinkLabel')) {
        // `[text]` with no target is not a link (CommonMark), just bracketed text.
        addText(into, text, child.from, child.from + 1)
        walk(child, into, child.from, child.to)
        addText(into, text, child.to - 1, child.to)
        continue
      }
      if (child.name === 'Escape') {
        addText(into, text, child.from + 1, child.to)
        continue
      }
      const tag = INLINE_TAGS[child.name]
      if (!tag) {
        walk(child, into, child.from, child.to)
        continue
      }
      const element = document.createElement(tag)
      if (tag === 'a') element.title = text.slice(child.from, child.to)
      walk(child, element, child.from, child.to)
      if (!element.firstChild) addText(element, text, child.from, child.to)
      into.append(element)
    }
    if (to > pos) addText(out(), text, pos, to)
  }
  if (paragraph) walk(paragraph, parent, 0, text.length)
  else addText(parent, text, 0, text.length)
}

class TableWidget extends WidgetType {
  constructor(
    readonly source: string,
    readonly interactive: boolean
  ) {
    super()
  }

  eq(other: TableWidget): boolean {
    return other.source === this.source && other.interactive === this.interactive
  }

  /**
   * Height reserved before the table is drawn; a bad guess makes the page
   * jump when it scrolls into view. Uses the last measured height, else an
   * estimate that accounts for cells wrapping onto several lines.
   */
  get estimatedHeight(): number {
    return tableHeights.get(this.source) ?? estimateTableHeight(this.source)
  }

  toDOM(view: EditorView): HTMLElement {
    const table = parseTable(this.source)
    const labels = equationIndexOf(view.state).labels
    const wrap = document.createElement('div')
    wrap.className = 'cm-lp-table-wrap'
    // Spacing lives on this outer block as padding: CodeMirror measures a
    // block widget by its box, so margins would throw its heights off.
    const root = document.createElement('div')
    root.className = isQuotedTable(this.source) ? 'cm-lp-table-block cm-lp-table-quote' : 'cm-lp-table-block'
    root.append(wrap)
    requestAnimationFrame(() => {
      if (!root.isConnected) return
      tableHeights.set(this.source, root.offsetHeight)
      tableMetrics.width = wrap.clientWidth || tableMetrics.width
      tableMetrics.fontSize = parseFloat(getComputedStyle(wrap).fontSize) || tableMetrics.fontSize
    })
    if (!table) {
      wrap.textContent = this.source
      return root
    }
    const element = document.createElement('table')
    // Labels (编号, I（Insightful）) stay on one line instead of stacking vertically.
    const nowrap = nowrapCells([table.header, ...table.rows].map((cells) => cells.map((cell) => cell?.text ?? '')))
    const cell = (tag: 'th' | 'td', data: TableCell | undefined, row: number, column: number) => {
      const el = document.createElement(tag)
      const align = table.align[column]
      if (align) el.style.textAlign = align
      el.dataset.row = String(row)
      el.dataset.col = String(column)
      if (data) {
        if (nowrap[row + 1]?.[column]) el.classList.add('cm-lp-cell-short')
        renderInline(data.text, el, labels)
        el.dataset.from = String(data.from)
        el.dataset.to = String(data.to)
        el.dataset.offset = String(data.to)
      }
      return el
    }
    const head = element.createTHead().insertRow()
    for (let c = 0; c < table.columns; c++) head.append(cell('th', table.header[c], -1, c))
    const body = element.createTBody()
    table.rows.forEach((row, r) => {
      const tr = body.insertRow()
      for (let c = 0; c < table.columns; c++) tr.append(cell('td', row[c], r, c))
    })
    wrap.append(element)
    if (this.interactive) new TableEditor(view, root, this.source, table).attach()
    return root
  }

  ignoreEvent(): boolean {
    return true
  }
}

/** Shows a table's Markdown source in place of the rendered table. */
export const showTableSource = StateEffect.define<number>()

/** After a commit re-renders a table, this cell is opened for editing next. */
let pendingEdit: { base: number; row: number; col: number } | null = null

/** In-place editing of one rendered table. */
class TableEditor {
  private editing: { cell: HTMLElement; input: HTMLTextAreaElement; original: string } | null = null
  /** Last cell used, for the bar's row / column actions. */
  private current = { row: -1, col: 0 }

  constructor(
    private readonly view: EditorView,
    private readonly root: HTMLElement,
    private readonly source: string,
    private readonly table: ParsedTable
  ) {}

  private base(): number {
    return this.view.posAtDOM(this.root)
  }

  attach(): void {
    this.root.classList.add('cm-lp-table-editable')
    this.root.addEventListener('mousedown', (event) => {
      if (event.button !== 0) return
      const target = event.target as HTMLElement
      if (target.closest('.cm-lp-table-bar') || target.closest('textarea')) return
      const cell = target.closest<HTMLElement>('th, td')
      if (!cell) return
      event.preventDefault()
      this.edit(cell)
    })
    this.root.append(this.bar())
    // Continue in the cell asked for before the table was re-rendered.
    requestAnimationFrame(() => {
      const wanted = pendingEdit
      if (!wanted || !this.root.isConnected || this.base() !== wanted.base) return
      pendingEdit = null
      const cell = this.cellAt(wanted.row, wanted.col)
      if (cell) this.edit(cell)
    })
  }

  private cellAt(row: number, col: number): HTMLElement | null {
    return this.root.querySelector<HTMLElement>(`[data-row="${row}"][data-col="${col}"]`)
  }

  private bar(): HTMLElement {
    const bar = document.createElement('div')
    bar.className = 'cm-lp-table-bar'
    const button = (label: string, title: string, run: () => void) => {
      const b = document.createElement('button')
      b.type = 'button'
      b.textContent = label
      b.title = title
      b.addEventListener('mousedown', (event) => {
        event.preventDefault()
        event.stopPropagation()
        this.commit(false)
        run()
      })
      bar.append(b)
    }
    const rowAt = () => (this.current.row < 0 ? this.table.rows.length : this.current.row + 1)
    const lastRow = () => (this.current.row >= 0 ? this.current.row : this.table.rows.length - 1)
    button('＋行', '在下方插入一行', () => this.restructure((m) => insertRow(m, rowAt()), { row: rowAt(), col: this.current.col }))
    button('＋列', '在右侧插入一列', () =>
      this.restructure((m) => insertColumn(m, this.current.col + 1), { row: this.current.row, col: this.current.col + 1 })
    )
    button('−行', '删除当前行', () => this.restructure((m) => deleteRow(m, lastRow()), null))
    button('−列', '删除当前列', () => this.restructure((m) => deleteColumn(m, this.current.col), null))
    button('对齐', '切换当前列的对齐：左 → 中 → 右 → 默认', () => this.restructure((m) => cycleAlign(m, this.current.col), null))
    button('源码', '以 Markdown 源码编辑这个表格', () => {
      const base = this.base()
      this.view.dispatch({ effects: showTableSource.of(base), selection: { anchor: base }, scrollIntoView: true })
      this.view.focus()
    })
    return bar
  }

  /** Opens a cell for editing: a text box with the cell's Markdown. */
  private edit(cell: HTMLElement): void {
    if (this.editing?.cell === cell) return
    this.commit(false)
    this.current = { row: Number(cell.dataset.row), col: Number(cell.dataset.col) }
    const from = cell.dataset.from
    const original = from === undefined ? '' : unescapeCell(this.source.slice(Number(from), Number(cell.dataset.to)))
    const input = document.createElement('textarea')
    input.className = 'cm-lp-table-input'
    input.value = original
    input.rows = 1
    input.spellcheck = false
    const fit = () => {
      input.style.height = '0'
      input.style.height = `${input.scrollHeight}px`
    }
    input.addEventListener('input', fit)
    input.addEventListener('keydown', (event) => this.onKey(event))
    input.addEventListener('blur', () => {
      if (this.editing?.input === input) this.commit(false)
    })
    cell.replaceChildren(input)
    cell.classList.add('cm-lp-cell-editing')
    this.editing = { cell, input, original }
    fit()
    input.focus()
    input.setSelectionRange(input.value.length, input.value.length)
  }

  private onKey(event: KeyboardEvent): void {
    if (!this.editing || event.isComposing) return
    const { row, col } = this.current
    const columns = this.table.columns
    const rows = this.table.rows.length
    const next = (r: number, c: number) => {
      event.preventDefault()
      event.stopPropagation()
      if (r >= rows) {
        // Past the last row: a new row.
        this.commit(false, { row: r, col: c }, (m) => insertRow(m, m.rows.length))
        return
      }
      this.commit(true, { row: r, col: c })
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      this.cancel()
    } else if (event.key === 'Tab' && !event.shiftKey) {
      next(col + 1 < columns ? row : row + 1, col + 1 < columns ? col + 1 : 0)
    } else if (event.key === 'Tab' && event.shiftKey) {
      event.preventDefault()
      event.stopPropagation()
      const r = col > 0 ? row : row - 1
      if (r < -1) return
      this.commit(true, { row: r, col: col > 0 ? col - 1 : columns - 1 })
    } else if (event.key === 'Enter' && !event.shiftKey) {
      next(row + 1, col)
    } else {
      const style = cellMarkStyle(event)
      if (!style) return // App shortcuts such as Save can still reach the window.
      // The app's highlight / underline shortcuts (as set in Settings), applied to the cell's text.
      event.preventDefault()
      event.stopPropagation()
      markCellInput(this.editing.input, style)
    }
  }

  private cancel(): void {
    const editing = this.editing
    if (!editing) return
    this.editing = null
    editing.cell.classList.remove('cm-lp-cell-editing')
    editing.cell.replaceChildren()
    renderInline(editing.original, editing.cell)
    this.view.focus()
  }

  /**
   * Writes the cell back: only its own characters change, so the rest of
   * the table keeps its formatting. `then` names the cell to open next;
   * `reshape` adds a structural change in the same step.
   */
  private commit(move: boolean, then: { row: number; col: number } | null = null, reshape?: (m: TableModel) => TableModel): void {
    const editing = this.editing
    if (!editing && !reshape) {
      if (move && then) this.openOrQueue(then)
      return
    }
    this.editing = null
    const base = this.base()
    const value = editing ? escapeCell(editing.input.value) : ''
    const changed = editing ? value !== escapeCell(editing.original) : false
    if (then) pendingEdit = { base, ...then }
    if (reshape || (editing && changed && editing.cell.dataset.from === undefined)) {
      // Cells that do not exist yet in a short row, or a new row: rewrite the table.
      const model = tableModel(this.table)
      if (editing && changed) {
        const r = Number(editing.cell.dataset.row)
        const c = Number(editing.cell.dataset.col)
        if (r < 0) model.header[c] = value
        else model.rows[r][c] = value
      }
      const next = reshape ? reshape(model) : model
      this.view.dispatch({ changes: { from: base, to: base + this.source.length, insert: serializeTable(next, tablePrefix(this.source)) } })
      return
    }
    if (editing && changed) {
      const from = base + Number(editing.cell.dataset.from)
      const to = base + Number(editing.cell.dataset.to)
      this.view.dispatch({ changes: { from, to, insert: value } })
      return
    }
    // Nothing changed: no re-render; move on directly.
    if (editing) {
      editing.cell.classList.remove('cm-lp-cell-editing')
      editing.cell.replaceChildren()
      renderInline(editing.original, editing.cell)
    }
    if (then) {
      pendingEdit = null
      this.openOrQueue(then)
    } else if (!move) this.view.focus()
  }

  private openOrQueue(target: { row: number; col: number }): void {
    const cell = this.cellAt(target.row, target.col)
    if (cell) this.edit(cell)
  }

  /** Structural change (rows, columns, alignment): rewrites the table. */
  private restructure(change: (m: TableModel) => TableModel, then: { row: number; col: number } | null): void {
    const base = this.base()
    if (then) pendingEdit = { base, ...then }
    const next = change(tableModel(this.table))
    this.view.dispatch({ changes: { from: base, to: base + this.source.length, insert: serializeTable(next, tablePrefix(this.source)) } })
  }
}

/** Measured height of each table source, once drawn. */
const tableHeights = new Map<string, number>()
/** Last seen table width and font size, for estimates. */
const tableMetrics = { width: 900, fontSize: 15 }


/** Estimated table height: rows grow by the lines their longest cell wraps to. */
export function estimateTableHeight(
  source: string,
  metrics: { width: number; fontSize: number } = tableMetrics
): number {
  const table = parseTable(source)
  if (!table) return source.split('\n').length * 26 + 18
  const line = metrics.fontSize * 1.55
  const column = Math.max(60, metrics.width / Math.max(1, table.columns) - 32)
  const rowHeight = (cells: TableCell[], scale: number) => {
    const lines = Math.max(1, ...cells.map((c) => Math.ceil((textEm(c.text) * metrics.fontSize * scale) / column)))
    return lines * line * scale + 16 + 1
  }
  let height = rowHeight(table.header, 0.88) + 1
  for (const row of table.rows) height += rowHeight(row, 1)
  // Outer padding (16) and the card's border (2).
  return Math.round(height + 18)
}

const CONTAINERS = new Set(['Document', 'Blockquote', 'BulletList', 'OrderedList', 'ListItem'])

/** Table ranges expanded to whole lines, as block replacements require. */
export function tableRanges(state: EditorState): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = []
  syntaxTree(state).iterate({
    enter: (node) => {
      if (node.name === 'Table') {
        const doc = state.doc
        const end = doc.sliceString(node.to - 1, node.to) === '\n' ? node.to - 1 : node.to
        out.push({ from: doc.lineAt(node.from).from, to: doc.lineAt(end).to })
        return false
      }
      return CONTAINERS.has(node.name)
    }
  })
  return out
}

function buildTables(state: EditorState, reveal: boolean, sources: ReadonlySet<number>): DecorationSet {
  const ranges: Range<Decoration>[] = []
  for (const { from, to } of tableRanges(state)) {
    if (reveal && sources.has(from)) continue
    const widget = new TableWidget(state.sliceDoc(from, to), reveal)
    ranges.push(Decoration.replace({ widget, block: true }).range(from, to))
  }
  return Decoration.set(ranges)
}

const tableTheme = EditorView.baseTheme({
  /*
   * xxpang's own table: a soft card tinted with the theme accent, an accent
   * header with a rule beneath it, open rows (no grid, no stripes) and a key
   * first column. Mirrored in lib/export-html.ts so exports match.
   */
  '.cm-lp-table-block': { padding: '8px 0', contain: 'inline-size' },
  '.cm-lp-table-wrap': {
    overflowX: 'auto',
    // Wide tables scroll inside the card instead of widening the column.
    contain: 'inline-size',
    border: '1px solid color-mix(in srgb, var(--accent) 16%, var(--border-primary))',
    borderRadius: '12px',
    backgroundColor: 'color-mix(in srgb, var(--bg-elevated) 55%, transparent)',
    boxShadow:
      '0 1px 2px rgba(0, 0, 0, 0.04), 0 6px 18px -10px color-mix(in srgb, var(--accent) 45%, transparent)',
    fontFamily: 'var(--font-editor)',
    fontSize: '0.94em',
    lineHeight: '1.55',
    fontVariantNumeric: 'tabular-nums'
  },
  '.cm-lp-table-wrap table': {
    width: '100%',
    borderCollapse: 'separate',
    borderSpacing: '0',
    // The editor's line wrapping (overflow-wrap: anywhere) would let every
    // word break between letters, so short columns ("Ver", "T1") collapse to
    // one character wide. Wrap at word boundaries; break a word only if it
    // cannot fit at all.
    whiteSpace: 'normal',
    wordBreak: 'normal',
    overflowWrap: 'break-word'
  },
  // Matches .cm-lp-quote lines (bar + 16px indent) so the quote reads as one block.
  '.cm-lp-table-quote': {
    borderLeft: '3px solid color-mix(in srgb, var(--accent) 60%, transparent)',
    padding: '6px 18px 6px 18px',
    backgroundColor: 'color-mix(in srgb, var(--accent) 6%, transparent)'
  },
  '.cm-lp-table-quote .cm-lp-table-wrap': { margin: '0' },
  '.cm-lp-table-wrap .cm-lp-cell-short': { whiteSpace: 'nowrap' },
  '.cm-lp-table-wrap th, .cm-lp-table-wrap td': {
    padding: '8px 16px',
    textAlign: 'left',
    verticalAlign: 'top'
  },
  '.cm-lp-table-wrap th': {
    fontSize: '0.88em',
    fontWeight: '700',
    letterSpacing: '0.03em',
    color: 'var(--heading)',
    background:
      'linear-gradient(color-mix(in srgb, var(--accent) 13%, transparent), color-mix(in srgb, var(--accent) 7%, transparent))',
    borderBottom: '2px solid color-mix(in srgb, var(--accent) 50%, transparent)'
  },
  // Column dividers only in the header; the body stays open.
  '.cm-lp-table-wrap th + th': { boxShadow: 'inset 1px 0 0 color-mix(in srgb, var(--accent) 18%, transparent)' },
  '.cm-lp-table-wrap td': {
    borderBottom: '1px solid color-mix(in srgb, var(--border-primary) 65%, transparent)',
    transition: 'background-color 120ms ease'
  },
  '.cm-lp-table-wrap tbody tr:last-child td': { borderBottom: 'none' },
  // The first column usually names the row.
  '.cm-lp-table-wrap td:first-child': { fontWeight: '500', color: 'var(--text-bright)' },
  '.cm-lp-table-wrap tbody tr:hover td': { backgroundColor: 'color-mix(in srgb, var(--accent) 6%, transparent)' },
  '.cm-lp-table-wrap code': {
    fontFamily: 'var(--font-code)',
    fontSize: '0.9em',
    padding: '0.1em 0.3em',
    borderRadius: '4px',
    color: 'var(--md-code)',
    backgroundColor: 'var(--bg-inline-code)',
    boxShadow: 'inset 0 0 0 1px var(--inline-code-border, transparent)'
  },
  '.cm-lp-table-wrap a': { color: 'var(--link)', textDecoration: 'none' },
  '.cm-lp-table-wrap strong': { color: 'var(--md-bold)' },
  '.cm-lp-table-wrap em': { color: 'var(--md-italic)' },
  '.cm-lp-table-wrap s': { color: 'var(--md-strike)' },
  // In-place editing.
  '.cm-lp-table-editable': { position: 'relative' },
  '.cm-lp-table-editable td, .cm-lp-table-editable th': { cursor: 'text' },
  '.cm-lp-cell-editing': { boxShadow: 'inset 0 0 0 2px var(--accent) !important', backgroundColor: 'var(--bg-primary) !important' },
  '.cm-lp-table-input': {
    display: 'block',
    width: '100%',
    minWidth: '4em',
    margin: '0',
    padding: '0',
    border: 'none',
    outline: 'none',
    resize: 'none',
    overflow: 'hidden',
    font: 'inherit',
    color: 'inherit',
    background: 'transparent'
  },
  '.cm-lp-table-bar': {
    position: 'absolute',
    top: '-6px',
    right: '6px',
    display: 'flex',
    gap: '2px',
    padding: '2px',
    borderRadius: '8px',
    backgroundColor: 'var(--bg-popover)',
    boxShadow: 'var(--shadow-popover)',
    opacity: '0',
    pointerEvents: 'none',
    transition: 'opacity 120ms ease',
    zIndex: '2'
  },
  '.cm-lp-table-editable:hover .cm-lp-table-bar, .cm-lp-table-editable:focus-within .cm-lp-table-bar': {
    opacity: '1',
    pointerEvents: 'auto'
  },
  '.cm-lp-table-bar button': {
    height: '22px',
    padding: '0 7px',
    border: 'none',
    borderRadius: '6px',
    font: 'inherit',
    fontSize: '11.5px',
    color: 'var(--text-secondary)',
    background: 'transparent',
    cursor: 'default'
  },
  '.cm-lp-table-bar button:hover': { color: 'var(--text-primary)', backgroundColor: 'var(--bg-hover)' }
})

export function tablePreview(reveal: boolean): Extension {
  /** Tables shown as source ("源码"), until the cursor leaves them. */
  const sources = StateField.define<ReadonlySet<number>>({
    create: () => new Set(),
    update(value, tr) {
      let next = value
      for (const e of tr.effects) if (e.is(showTableSource)) next = new Set([...next, e.value])
      if (!next.size) return next
      const kept = new Set<number>()
      const ranges = tableRanges(tr.state)
      for (const start of next) {
        const mapped = tr.changes.mapPos(start)
        const range = ranges.find((t) => t.from === mapped)
        if (range && tr.state.selection.ranges.some((r) => r.from <= range.to && r.to >= range.from)) kept.add(mapped)
      }
      return kept
    }
  })
  const field = StateField.define<DecorationSet>({
    create: (state) => buildTables(state, reveal, state.field(sources)),
    update(value, tr) {
      // `false`: right after a mode switch the previous state has no such
      // field yet (reading it plainly threw and broke the switch).
      if (tr.docChanged || tr.selection || tr.startState.field(sources, false) !== tr.state.field(sources) || syntaxTree(tr.state) !== syntaxTree(tr.startState)) {
        return buildTables(tr.state, reveal, tr.state.field(sources))
      }
      return value
    },
    provide: (f) => EditorView.decorations.from(f)
  })
  return [sources, field, tableTheme]
}
