/**
 * Math: `$inline$`, `\(inline\)`, and display `$$ … $$`, `\[ … \]` or
 * `\begin{equation} … \end{equation}` (also over several lines), drawn with
 * KaTeX; see lib/math-syntax for the exact rules. Inline formulas are handled by live preview; display blocks span
 * lines, so their widgets come from a state field. While the cursor is in a
 * formula its source shows, with the rendered formula below it.
 */
import { syntaxTree } from '@codemirror/language'
import { type EditorState, type Extension, type Range, StateField } from '@codemirror/state'
import { Decoration, type DecorationSet, EditorView, WidgetType } from '@codemirror/view'
import { tags } from '@lezer/highlight'
import { blockMarkAround, HIGHLIGHT_COLORS } from '../lib/highlight-mark'
import type { BlockContext, InlineContext, Line, MarkdownConfig } from '@lezer/markdown'
import katex from 'katex'
import { indexEquations, matchReference, resolveReferences, type LabelTarget } from '../lib/equation-refs'
import { checkTex } from '../lib/math-lint'
import { blockCloser, blockTex, findInlineMath, isDisplayOpen, matchInlineMath, mathBlockOpen } from '../lib/math-syntax'
import 'katex/dist/katex.min.css'

/**
 * Inline formulas ($…$, $$…$$, \(…\), \[…\]); the rules live in
 * lib/math-syntax so table cells and export agree with the editor.
 */
function parseInlineMath(cx: InlineContext, next: number, pos: number): number {
  if (next !== 36 /* $ */ && next !== 92 /* \ */) return -1
  const match = matchInlineMath((i) => cx.char(i), pos, cx.end)
  if (!match) return -1
  return cx.addElement(
    cx.elt('InlineMath', pos, match.end, [cx.elt('MathMark', pos, pos + match.open), cx.elt('MathMark', match.end - match.close, match.end)])
  )
}

/** `\eqref{key}` / `\ref{key}` in prose: a reference to a numbered equation. */
function parseMathRef(cx: InlineContext, next: number, pos: number): number {
  if (next !== 92 /* \ */ || (cx.char(pos + 1) !== 101 /* e */ && cx.char(pos + 1) !== 114) /* r */) return -1
  const ref = matchReference(cx.slice(pos, Math.min(cx.end, pos + 200)))
  return ref ? cx.addElement(cx.elt('MathRef', pos, pos + ref.length)) : -1
}

/** Opens a display block when the line (after quote / list markers) starts one. */
function blockOpenAt(line: Line): ReturnType<typeof mathBlockOpen> {
  const open = mathBlockOpen(line.text.slice(line.pos))
  // Indented four or more spaces past its container, the line is code.
  return open && line.indent - line.baseIndent < 4 ? open : null
}

/**
 * Whether the current line still belongs to the quote / list the block
 * started in. lezer-markdown's own fenced-code parser makes this check with
 * fields its typings leave out; tests cover blocks inside quotes and lists.
 */
function stillInContainer(cx: BlockContext, line: Line): boolean {
  const depth = (line as unknown as { depth?: number }).depth
  const stack = (cx as unknown as { stack?: unknown[] }).stack
  return depth === undefined || stack === undefined || depth >= stack.length
}

/** `$$`, `\[` or `\begin{env}` on its own line opens a display block. */
function parseMathBlock(cx: BlockContext, line: Line): boolean {
  const open = blockOpenAt(line)
  if (!open) return false
  const start = cx.lineStart + line.pos
  let end = cx.lineStart + line.text.length
  const marks: ReturnType<BlockContext['elt']>[] = []
  if (!open.closed) {
    const closes = blockCloser(open, line.text.slice(line.pos))
    // Inside a quote or list the block ends where its container does.
    while (cx.nextLine() && stillInContainer(cx, line)) {
      for (const m of line.markers) marks.push(m)
      end = cx.lineStart + line.text.length
      if (closes(line.text.slice(line.pos))) break
    }
  }
  if (open.closed || cx.lineStart <= end) cx.nextLine()
  cx.addElement(cx.elt('MathBlock', start, end, marks))
  return true
}

export const mathSyntax: MarkdownConfig = {
  defineNodes: [
    { name: 'InlineMath', style: tags.special(tags.content) },
    { name: 'MathMark', style: tags.processingInstruction },
    { name: 'MathBlock', block: true, style: tags.special(tags.content) },
    { name: 'MathRef', style: tags.link }
  ],
  parseInline: [
    { name: 'InlineMath', parse: parseInlineMath, before: 'Escape' },
    { name: 'MathRef', parse: parseMathRef, before: 'Escape' }
  ],
  parseBlock: [
    {
      name: 'MathBlock',
      parse: parseMathBlock,
      before: 'FencedCode',
      // A formula right under a line of text (no blank line) still starts a block.
      endLeaf: (_cx, line) => blockOpenAt(line) !== null
    }
  ]
}

/** Display formula from a block's source lines, without quote markers or indentation. */
export function blockSourceTex(source: string, quoted: boolean): string {
  const strip = quoted ? /^[ \t]*(?:>[ \t]?)*/ : /^[ \t]*/
  const lines = source.split('\n').map((text, i) => (i === 0 ? text : text.replace(strip, '')))
  return blockTex(lines.join('\n'))
}

export { blockTex }

const rendered = new Map<string, string>()

/** KaTeX HTML for a formula (cached); errors show in place, never throw. */
export function renderMath(tex: string, display: boolean): string {
  const key = (display ? 'D' : 'I') + tex
  let html = rendered.get(key)
  if (html === undefined) {
    html = katex.renderToString(tex, { displayMode: display, throwOnError: false, strict: 'ignore', trust: false, output: 'htmlAndMathml' })
    if (rendered.size > 2000) rendered.clear()
    rendered.set(key, html)
  }
  return html
}

/** Puts a rendered formula into `el`, tagged for the copy menu and marked if it has problems. */
export function fillFormula(el: HTMLElement, tex: string, display: boolean, renderTex = tex): void {
  // KaTeX output (trust: false: no links, classes or styles from the source).
  el.innerHTML = renderMath(renderTex, display)
  // Read by the copy menu (right-click, or a click in reading mode): the
  // source as written, and what was drawn (labels and references resolved).
  el.dataset.tex = tex
  if (renderTex !== tex) el.dataset.render = renderTex
  el.dataset.display = display ? '1' : '0'
  const issues = checkTex(tex)
  if (!issues.length) return
  // Hovering shows what is wrong; the formula's menu offers the fix.
  const summary = issues.map((issue) => `${issue.severity === 'error' ? '错误' : '提示'}：${issue.message}`).join('\n')
  el.title = `${summary}\n（右键公式可自动修复）`
  el.querySelector<HTMLElement>('.katex-error')?.setAttribute('title', el.title)
  if (issues.every((issue) => issue.severity === 'warning')) el.classList.add('cm-lp-math-warn')
}

/** Equation numbers and labels of a document (see lib/equation-refs). */
export interface DocEquationIndex {
  labels: Map<string, LabelTarget>
  /** Automatic numbers used before each display block, by the block's start. */
  numbersBefore: Map<number, number>
  /** Start of the display block each label is in. */
  labelPos: Map<string, number>
}

const indexCache = new WeakMap<object, DocEquationIndex>()

/** The equation index of the document as parsed so far (cached per syntax tree). */
export function equationIndexOf(state: EditorState): DocEquationIndex {
  const tree = syntaxTree(state)
  const cached = indexCache.get(tree)
  if (cached) return cached
  const blocks = documentFormulas(state).filter((f) => f.kind === 'block')
  const { labels, numbersBefore } = indexEquations(blocks.map((b) => b.tex))
  const index: DocEquationIndex = {
    labels,
    numbersBefore: new Map(blocks.map((b, i) => [b.from, numbersBefore[i]])),
    labelPos: new Map([...labels].map(([key, target]) => [key, blocks[target.formula].from]))
  }
  indexCache.set(tree, index)
  return index
}

export class MathWidget extends WidgetType {
  constructor(
    readonly tex: string,
    readonly display: boolean,
    /** Shown under the source while it is edited (not clickable). */
    readonly preview = false,
    /**
     * Equation numbers used by earlier formulas in the document. KaTeX
     * numbers with a page-wide CSS counter, but the editor only draws the
     * lines on screen, so each block starts its counter where it belongs.
     */
    readonly numbersBefore = 0,
    /** What KaTeX draws: \label removed, \eqref replaced by its number. */
    readonly renderTex = tex,
    /** Color of a highlight around the formula (`==$x$==`), drawn by the widget itself. */
    readonly highlight: string | null = null
  ) {
    super()
  }

  eq(other: MathWidget): boolean {
    return (
      other.tex === this.tex &&
      other.display === this.display &&
      other.preview === this.preview &&
      other.numbersBefore === this.numbersBefore &&
      other.renderTex === this.renderTex &&
      other.highlight === this.highlight
    )
  }

  toDOM(): HTMLElement {
    const el = document.createElement(this.display ? 'div' : 'span')
    el.className = this.display ? 'cm-lp-math-block' : 'cm-lp-math'
    if (this.preview) el.classList.add('cm-lp-math-preview')
    if (this.highlight) el.classList.add('cm-lp-hl', `cm-lp-hl-${this.highlight}`)
    if (!this.tex.trim()) {
      el.classList.add('cm-lp-math-empty')
      el.textContent = this.display ? '公式块（在 $$ 之间输入 LaTeX）' : '公式'
      return el
    }
    fillFormula(el, this.tex, this.display, this.renderTex)
    if (this.display) el.style.counterReset = `katexEqnNo ${this.numbersBefore}`
    return el
  }

  /** Clicks reach the editor, which puts the cursor in the formula's source. */
  ignoreEvent(): boolean {
    return false
  }
}

/** `\eqref{key}` in prose, drawn as its number; reading mode click (or Ctrl+click) jumps to the equation. */
export class RefWidget extends WidgetType {
  constructor(
    readonly text: string,
    readonly key: string,
    readonly found: boolean
  ) {
    super()
  }

  eq(other: RefWidget): boolean {
    return other.text === this.text && other.key === this.key && other.found === this.found
  }

  toDOM(): HTMLElement {
    const el = document.createElement('span')
    el.className = this.found ? 'cm-lp-eqref' : 'cm-lp-eqref cm-lp-eqref-missing'
    el.textContent = this.text
    el.dataset.key = this.key
    el.title = this.found ? `跳转到公式 ${this.text}（阅读模式单击，编辑模式 Ctrl+单击）` : `找不到标签“${this.key}”：请在公式中写 \\label{${this.key}}`
    return el
  }

  ignoreEvent(): boolean {
    return false
  }
}

/** A formula in the document: where its whole source and its TeX (between the delimiters) are. */
export interface DocFormula {
  /** Whole formula, delimiters included. */
  from: number
  to: number
  /** The TeX between the delimiters (for blocks inside quotes: with the markers). */
  texFrom: number
  texTo: number
  /** The TeX as rendered (block markers removed). */
  tex: string
  display: boolean
  kind: 'inline' | 'block' | 'table'
  /** Opening delimiter as written: $, $$, \(, \[ or '' for a bare \begin{…} block. */
  open: string
}

/** The TeX range of a display block's source, without its fences. */
function blockTexRange(source: string): { start: number; end: number; open: string } {
  let start = 0
  let end = source.replace(/\s+$/, '').length
  let open = ''
  if (source.startsWith('$$') || source.startsWith('\\[')) {
    open = source.slice(0, 2)
    start = 2
    const close = open === '$$' ? '$$' : '\\]'
    if (end - start >= 2 && source.slice(end - 2, end) === close) end -= 2
  }
  return { start, end, open }
}

/** Every formula in the document, in order: inline, blocks, and inside table cells. */
export function documentFormulas(state: EditorState): DocFormula[] {
  const out: DocFormula[] = []
  const doc = state.doc
  syntaxTree(state).iterate({
    enter: (node) => {
      if (node.name === 'InlineMath') {
        const marks = node.node.getChildren('MathMark')
        if (marks.length !== 2) return false
        const open = doc.sliceString(marks[0].from, marks[0].to)
        const tex = doc.sliceString(marks[0].to, marks[1].from)
        out.push({ from: node.from, to: node.to, texFrom: marks[0].to, texTo: marks[1].from, tex, display: isDisplayOpen(open), kind: 'inline', open })
        return false
      }
      if (node.name === 'MathBlock') {
        const source = doc.sliceString(node.from, node.to)
        const { start, end, open } = blockTexRange(source)
        const lineStart = doc.lineAt(node.from).from
        const tex = blockSourceTex(source, doc.sliceString(lineStart, node.from).includes('>'))
        const to = node.from + source.replace(/\s+$/, '').length
        out.push({ from: node.from, to, texFrom: node.from + start, texTo: node.from + end, tex, display: true, kind: 'block', open })
        return false
      }
      if (node.name === 'Table') {
        // Cells are parsed by the table widget, not the editor: find formulas line by line.
        for (let pos = node.from; pos < node.to; ) {
          const line = doc.lineAt(pos)
          for (const f of findInlineMath(line.text)) {
            // Opening and closing delimiters have the same length.
            const open = line.text.slice(f.from, f.from + (f.to - f.from - f.tex.length) / 2)
            const texFrom = line.from + f.from + open.length
            out.push({ from: line.from + f.from, to: line.from + f.to, texFrom, texTo: texFrom + f.tex.length, tex: f.tex, display: f.display, kind: 'table', open })
          }
          pos = line.to + 1
        }
        return false
      }
      return undefined
    }
  })
  return out
}

/** Environments that are complete display formulas on their own (LaTeX forbids them inside \[ \]). */
const STANDALONE_ENV = /^\\begin\{(equation|align|alignat|flalign|gather|multline|eqnarray)\*?\}[\s\S]*\\end\{\1\*?\}$/

/**
 * Edits that rewrite formula delimiters, for portability:
 * - 'dollar': \(…\) → $…$, \[…\] → $$…$$ (and bare \begin{equation} blocks
 *   get $$ around them, which Typora and Obsidian need);
 * - 'latex': $…$ → \(…\), $$…$$ → \[…\] (a $$ block holding just one
 *   numbered environment is unwrapped: LaTeX does not allow it inside \[ \]).
 * Only formulas touching [rangeFrom, rangeTo] change, when a range is given.
 */
export function delimiterChanges(
  state: EditorState,
  target: 'dollar' | 'latex',
  rangeFrom = 0,
  rangeTo = state.doc.length
): { from: number; to: number; insert: string }[] {
  const changes: { from: number; to: number; insert: string }[] = []
  const doc = state.doc
  for (const f of documentFormulas(state)) {
    if (f.to < rangeFrom || f.from > rangeTo) continue
    const closeFrom = f.texTo
    const closeTo = f.to
    const swap = (open: string, close: string) => {
      changes.push({ from: f.from, to: f.texFrom, insert: open })
      changes.push({ from: closeFrom, to: closeTo, insert: close })
    }
    if (f.kind !== 'block') {
      if (target === 'dollar' && f.open === '\\(') swap('$', '$')
      else if (target === 'dollar' && f.open === '\\[') swap('$$', '$$')
      else if (target === 'latex' && f.open === '$') {
        // `$a$` → `\(a\)`; a table cell keeps working: \( \) has no "|" issue.
        swap('\\(', '\\)')
      } else if (target === 'latex' && f.open === '$$') swap('\\[', '\\]')
      continue
    }
    // Blocks: the prefix of their first line (quote markers, list indentation) repeats on new lines.
    const prefix = doc.sliceString(doc.lineAt(f.from).from, f.from)
    const closed = f.open !== '' && closeTo - closeFrom === 2
    if (target === 'dollar') {
      if (f.open === '\\[' && closed) swap('$$', '$$')
      else if (f.open === '') {
        changes.push({ from: f.from, to: f.from, insert: `$$\n${prefix}` })
        changes.push({ from: f.to, to: f.to, insert: `\n${prefix}$$` })
      }
      continue
    }
    if (f.open !== '$$' || !closed) continue
    const body = doc.sliceString(f.texFrom, f.texTo)
    const lead = new RegExp(`^[ \\t]*\\n${escapeRegExp(prefix)}`)
    const tail = new RegExp(`\\n${escapeRegExp(prefix)}[ \\t]*$`)
    const inner = body.replace(lead, '').replace(tail, '').trim()
    if (STANDALONE_ENV.test(inner)) changes.push({ from: f.from, to: f.to, insert: inner })
    else swap('\\[', '\\]')
  }
  return changes
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** The formula whose rendering sits at `pos` (from posAtDOM) and draws `tex`. */
export function formulaAt(state: EditorState, pos: number, tex: string): DocFormula | null {
  const candidates = documentFormulas(state).filter((f) => f.tex === tex)
  if (!candidates.length) return null
  // Closest to where the widget is (a table cell maps to the table's start).
  return candidates.reduce((best, f) => (distanceTo(f, pos) < distanceTo(best, pos) ? f : best))
}

function distanceTo(f: DocFormula, pos: number): number {
  return pos < f.from ? f.from - pos : pos > f.to ? pos - f.to : 0
}

/** Display blocks: whole lines, so the replacement comes from a state field. */
function buildBlocks(state: EditorState, reveal: () => boolean): DecorationSet {
  const ranges: Range<Decoration>[] = []
  const doc = state.doc
  // Equation numbers and labels run through the whole document, in order.
  const index = equationIndexOf(state)
  syntaxTree(state).iterate({
    enter: (node) => {
      if (node.name !== 'MathBlock') return
      const from = doc.lineAt(node.from).from
      const to = doc.lineAt(Math.max(node.from, node.to - (doc.sliceString(node.to - 1, node.to) === '\n' ? 1 : 0))).to
      const quoted = doc.sliceString(from, node.from).includes('>')
      const tex = blockSourceTex(doc.sliceString(node.from, node.to), quoted)
      const before = index.numbersBefore.get(node.from) ?? 0
      const render = resolveReferences(tex, index.labels)
      const editing = reveal() && state.selection.ranges.some((r) => r.from <= to && r.to >= from)
      // <mark> lines around the block: the formula draws the highlight.
      const hl = blockMarkAround(state, doc.lineAt(from).number, doc.lineAt(to).number)
      if (editing) {
        ranges.push(Decoration.widget({ widget: new MathWidget(tex, true, true, before, render, hl), block: true, side: 1 }).range(to))
      } else {
        ranges.push(Decoration.replace({ widget: new MathWidget(tex, true, false, before, render, hl), block: true }).range(from, to))
      }
      return false
    }
  })
  return Decoration.set(ranges, true)
}

export const mathTheme = EditorView.baseTheme({
  '.cm-lp-math': { cursor: 'text', padding: '0 1px' },
  '.cm-lp-math .katex': { fontSize: '1.05em' },
  '.cm-lp-math-block': {
    // Side padding: an equation number's glyph pokes ~2px past the right
    // edge, which would otherwise show a scrollbar under numbered formulas.
    // Contain inline size so wide display formulas scroll locally instead of
    // widening the editor column during resize.
    padding: '10px 6px',
    overflowX: 'auto',
    overflowY: 'hidden',
    contain: 'inline-size',
    textAlign: 'center',
    cursor: 'text'
  },
  '.cm-lp-math-block .katex-display': { margin: '0' },
  '.cm-lp-math-preview': {
    margin: '2px 0 6px',
    padding: '10px 12px',
    borderRadius: '8px',
    border: '1px dashed color-mix(in srgb, var(--accent) 35%, transparent)',
    backgroundColor: 'color-mix(in srgb, var(--accent) 4%, transparent)'
  },
  'span.cm-lp-math-preview': { margin: '0 0 0 6px', padding: '0 6px', display: 'inline-block' },
  '.cm-lp-math-empty': { color: 'var(--text-tertiary)', fontSize: '0.88em' },
  '.cm-lp-eqref': { color: 'var(--text-accent)', cursor: 'pointer', fontVariantNumeric: 'tabular-nums' },
  '.cm-lp-eqref:hover': { textDecoration: 'underline' },
  '.cm-lp-eqref-missing': { color: 'var(--danger, #d33)', cursor: 'help' },
  // A formula KaTeX draws, but probably not as meant (e.g. "mathrm{" without "\").
  '.cm-lp-math-warn': {
    borderBottom: '2px dotted color-mix(in srgb, var(--warning, #c90) 80%, transparent)'
  },
  '.cm-lp-math-block.cm-lp-math-warn': {
    borderBottom: 'none',
    boxShadow: 'inset 3px 0 0 color-mix(in srgb, var(--warning, #c90) 70%, transparent)'
  },
  '.cm-lp-math .katex-error, .cm-lp-math-block .katex-error': { color: 'var(--danger, #d33)' },
  '&.mode-reading .cm-lp-math, &.mode-reading .cm-lp-math-block': { cursor: 'pointer' },
  '&.mode-reading .cm-lp-math:hover, &.mode-reading .cm-lp-math-block:hover': {
    borderRadius: '4px',
    backgroundColor: 'color-mix(in srgb, var(--accent) 8%, transparent)'
  },
  // A highlighted formula block: the highlight fills the block, rounded like a card.
  '.cm-lp-math-block.cm-lp-hl': { padding: '10px 6px', borderRadius: '6px' },
  // Hovering a highlighted formula keeps its color.
  ...Object.fromEntries(
    HIGHLIGHT_COLORS.map((color) => [
      `&.mode-reading .cm-lp-math.cm-lp-hl-${color}:hover, &.mode-reading .cm-lp-math-block.cm-lp-hl-${color}:hover`,
      { backgroundColor: `var(--hl-${color})` }
    ])
  )
})

/** Display math blocks; `reveal` tells whether the cursor shows their source. */
export function mathBlocks(reveal: () => boolean): Extension {
  const field = StateField.define<DecorationSet>({
    create: (state) => buildBlocks(state, reveal),
    update(value, tr) {
      if (tr.docChanged || tr.selection || syntaxTree(tr.state) !== syntaxTree(tr.startState)) return buildBlocks(tr.state, reveal)
      return value
    },
    provide: (f) => EditorView.decorations.from(f)
  })
  return [field, mathTheme]
}
