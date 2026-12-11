/**
 * Live preview: Markdown syntax is hidden everywhere except where the cursor
 * is, the same "trigger range" idea Moeka uses. Inline marks reveal when the
 * selection touches their element; block marks (#, >, fences) reveal when the
 * selection is on their line or block.
 *
 * `buildDecorations` is a pure function of state + syntax tree so it can be
 * tested without a DOM. Every replacement stays within one line, which lets
 * the decorations come from a view plugin.
 */
import { syntaxTree } from '@codemirror/language'
import { StateEffect, type EditorState, type Extension, type Range } from '@codemirror/state'
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view'
import type { SyntaxNode, Tree } from '@lezer/common'
import { BulletWidget, CodeLabelWidget, RuleWidget, TaskWidget } from './widgets'
import { refreshWikiLinks, resolveWikiTarget, currentDocumentPath } from './wikilinks'
import { IMAGE_FILE, ImageWidget, imageSource, imageTheme, localImageUrl, parseImageAlt } from './images'
import { equationIndexOf, MathWidget, RefWidget } from './math'
import { matchReference, referenceText, resolveReferences } from '../lib/equation-refs'
import { isDisplayOpen } from '../lib/math-syntax'
import { findHighlights, findUnderlines, highlightAround, isBlockMarkClose, isBlockMarkLine, isBlockMarkOpen } from '../lib/highlight-mark'
import { HTML_ANCHOR_LINE, HTML_COMMENT_LINE } from '../lib/outline'
import { parseWikiLink } from '../../../shared/link-resolve'

const hideDecoration = Decoration.replace({ lp: 'hide' })
const ruleWidget = new RuleWidget()
/** Unstyled mark; see shieldLines in buildDecorations. */
const metricShield = Decoration.mark({ class: 'cm-lp-shield', lp: 'shield' })
const lineCache = new Map<string, Decoration>()
const markCache = new Map<string, Decoration>()

function lineDecoration(cls: string): Decoration {
  let deco = lineCache.get(cls)
  if (!deco) lineCache.set(cls, (deco = Decoration.line({ class: cls, lp: 'line' })))
  return deco
}

function markDecoration(cls: string): Decoration {
  let deco = markCache.get(cls)
  if (!deco) markCache.set(cls, (deco = Decoration.mark({ class: cls, lp: 'mark' })))
  return deco
}

function children(node: SyntaxNode, name: string): SyntaxNode[] {
  const out: SyntaxNode[] = []
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (child.name === name) out.push(child)
  }
  return out
}

function listDepth(list: SyntaxNode): number {
  let depth = 0
  for (let p = list.parent; p; p = p.parent) {
    if (p.name === 'BulletList' || p.name === 'OrderedList') depth++
  }
  return depth
}

const LINK_PARENTS = new Set(['Link', 'Image', 'Autolink', 'LinkReference'])

export interface BuildOptions {
  /** Edit mode reveals syntax under the cursor; reading mode never does. */
  reveal: boolean
  /**
   * The document has a caret (edit mode, also strict WYSIWYG that reveals
   * nothing): the blank line it sits on keeps full height. Defaults to `reveal`.
   */
  caret?: boolean
  /** Hides empty `<a id="…"></a>` anchors and `<!-- … -->` comments unless the cursor touches them. */
  hideHtmlMarks?: boolean
}

export function buildDecorations(
  state: EditorState,
  tree: Tree,
  from: number,
  to: number,
  { reveal, caret = reveal, hideHtmlMarks = true }: BuildOptions = { reveal: true }
): Range<Decoration>[] {
  const out: Range<Decoration>[] = []
  const doc = state.doc
  const ranges = state.selection.ranges
  const firstVisible = doc.lineAt(from).number
  const lastVisible = doc.lineAt(to).number

  const touches = (a: number, b: number) => reveal && ranges.some((r) => r.from <= b && r.to >= a)
  /** Lines the selection covers: the caret's lines in edit mode, revealed ones only when revealing. */
  const caretLines = new Set<number>()
  if (caret) {
    for (const r of ranges) {
      const first = Math.max(doc.lineAt(r.from).number, firstVisible)
      const last = Math.min(doc.lineAt(r.to).number, lastVisible)
      for (let n = first; n <= last; n++) caretLines.add(n)
    }
  }
  const activeLines = reveal ? caretLines : new Set<number>()
  /** Blocks whose lines are not prose: no blank-line compaction or bold fallback. */
  const literalBlocks: [number, number][] = []
  const lineActive = (pos: number) => activeLines.has(doc.lineAt(pos).number)
  const hide = (a: number, b: number) => {
    if (b > a) out.push(hideDecoration.range(a, b))
  }
  const mark = (a: number, b: number, cls: string) => {
    if (b > a) out.push(markDecoration(cls).range(a, b))
  }
  const decorateLines = (a: number, b: number, cls: (line: number, first: number, last: number) => string) => {
    const first = doc.lineAt(a).number
    const last = doc.lineAt(b).number
    for (let n = Math.max(first, firstVisible); n <= Math.min(last, lastVisible); n++) {
      out.push(lineDecoration(cls(n, first, last)).range(doc.line(n).from))
    }
  }
  /**
   * CodeMirror estimates the height of undrawn lines from one sample line:
   * the first short line of bare text on screen. Code and table-source lines
   * use another font, and sampling them makes the estimate flip as you
   * scroll, which re-estimates the whole document and makes it jump. An
   * unstyled mark over their text keeps them out of the sample.
   */
  const shieldLines = (a: number, b: number) => {
    const first = doc.lineAt(a).number
    const last = doc.lineAt(b).number
    for (let n = Math.max(first, firstVisible); n <= Math.min(last, lastVisible); n++) {
      const line = doc.line(n)
      if (line.length) out.push(metricShield.range(line.from, line.to))
    }
  }
  /** Hides a mark plus one following space (`# `, `> `). */
  const hideWithSpace = (a: number, b: number) => hide(a, doc.sliceString(b, b + 1) === ' ' ? b + 1 : b)

  tree.iterate({
    from,
    to,
    enter: (ref) => {
      const name = ref.name
      const heading = /^ATXHeading([1-6])$/.exec(name)
      if (heading) {
        out.push(lineDecoration(`cm-lp-heading cm-lp-h${heading[1]}`).range(doc.lineAt(ref.from).from))
        if (!lineActive(ref.from)) {
          children(ref.node, 'HeaderMark').forEach((m, index) => {
            if (index === 0) hideWithSpace(m.from, m.to)
            else hide(doc.sliceString(m.from - 1, m.from) === ' ' ? m.from - 1 : m.from, m.to)
          })
        }
        return
      }

      switch (name) {
        case 'SetextHeading1':
        case 'SetextHeading2': {
          const underline = ref.node.getChild('HeaderMark')
          const level = name.endsWith('1') ? 1 : 2
          const textEnd = underline ? Math.max(ref.from, underline.from - 1) : ref.to
          decorateLines(ref.from, textEnd, () => `cm-lp-heading cm-lp-h${level}`)
          if (underline) decorateLines(underline.from, underline.to, () => 'cm-lp-setext-mark')
          return
        }

        case 'Emphasis':
        case 'StrongEmphasis':
        case 'Strikethrough':
          if (!touches(ref.from, ref.to)) {
            for (let c = ref.node.firstChild; c; c = c.nextSibling) {
              if (c.name === 'EmphasisMark' || c.name === 'StrikethroughMark') hide(c.from, c.to)
            }
          }
          return

        case 'InlineCode': {
          const marks = children(ref.node, 'CodeMark')
          if (marks.length >= 2) {
            const open = marks[0]
            const close = marks[marks.length - 1]
            if (touches(ref.from, ref.to)) {
              mark(ref.from, ref.to, 'cm-lp-inline-code')
            } else {
              hide(open.from, open.to)
              hide(close.from, close.to)
              mark(open.to, close.from, 'cm-lp-inline-code')
            }
          }
          return false
        }

        case 'Link': {
          if (!isRealLink(state, tree, ref.node)) {
            // `[text]` without a URL or reference definition is plain text.
            mark(ref.from, ref.to, 'cm-lp-plain')
            return false
          }
          const marks = children(ref.node, 'LinkMark')
          if (marks.length >= 2 && !touches(ref.from, ref.to)) {
            const [open, close] = marks
            hide(open.from, open.to)
            hide(close.from, ref.to)
            mark(open.to, close.from, 'cm-lp-link')
          }
          return
        }

        case 'WikiLink': {
          // [[note]], [[note|alias]], ![[file]]: brackets (and `note|`) hide
          // unless the cursor is inside; links to notes that do not exist
          // yet are drawn fainter, as in Obsidian.
          const marks = children(ref.node, 'WikiLinkMark')
          if (marks.length < 2) return false
          const [open, close] = marks
          const body = state.sliceDoc(open.to, close.from)
          // ![[picture.png|300]]: the picture itself.
          const parts = parseWikiLink(body)
          if (open.to - open.from === 3 && IMAGE_FILE.test(parts.target)) {
            const found = resolveWikiTarget(body)
            const width = /^\d{1,4}$/.test(parts.alias) ? Number(parts.alias) : null
            // Not found anywhere in the folder: say so (not "save the note first").
            if (!found?.exists) {
              const broken = new ImageWidget('xxpang-img://local/missing', parts.target, width, parts.target)
              if (touches(ref.from, ref.to)) out.push(Decoration.widget({ widget: broken, side: 1, lp: 'image' }).range(ref.to))
              else out.push(Decoration.replace({ widget: broken, lp: 'image' }).range(ref.from, ref.to))
              return false
            }
            const widget = new ImageWidget(localImageUrl(found.path), parts.target, width, parts.target)
            if (touches(ref.from, ref.to)) out.push(Decoration.widget({ widget, side: 1, lp: 'image' }).range(ref.to))
            else out.push(Decoration.replace({ widget, lp: 'image' }).range(ref.from, ref.to))
            return false
          }
          const missing = resolveWikiTarget(body)?.exists === false
          const cls = missing ? 'cm-lp-link cm-lp-wikilink cm-lp-wikilink-missing' : 'cm-lp-link cm-lp-wikilink'
          if (touches(ref.from, ref.to)) {
            mark(open.to, close.from, cls)
            return false
          }
          hide(open.from, open.to)
          hide(close.from, close.to)
          const bar = body.indexOf('|')
          if (bar >= 0 && bar < body.length - 1) {
            hide(open.to, open.to + bar + 1)
            mark(open.to + bar + 1, close.from, cls)
          } else {
            mark(open.to, close.from, cls)
          }
          return false
        }

        case 'Image': {
          // ![alt](path): the picture; its source shows above it while edited.
          const url = ref.node.getChild('URL')
          const marks = children(ref.node, 'LinkMark')
          if (!url || marks.length < 2) return
          const raw = state.sliceDoc(url.from, url.to)
          const { alt, width } = parseImageAlt(state.sliceDoc(marks[0].to, marks[1].from))
          const widget = new ImageWidget(imageSource(raw, currentDocumentPath()), alt, width, raw)
          if (touches(ref.from, ref.to)) out.push(Decoration.widget({ widget, side: 1, lp: 'image' }).range(ref.to))
          else out.push(Decoration.replace({ widget, lp: 'image' }).range(ref.from, ref.to))
          return false
        }

        case 'InlineMath': {
          const marks = children(ref.node, 'MathMark')
          if (marks.length < 2) return false
          const tex = state.sliceDoc(marks[0].to, marks[1].from)
          // $$…$$ and \[…\] are display formulas; $…$ and \(…\) inline.
          const display = isDisplayOpen(state.sliceDoc(marks[0].from, marks[0].to))
          const render = resolveReferences(tex, equationIndexOf(state).labels)
          // A highlight cannot color a replaced widget, so the formula draws it.
          const line = state.doc.lineAt(ref.from)
          const hl = highlightAround(line.text, ref.from - line.from, ref.to - line.from)
          if (touches(ref.from, ref.to)) {
            mark(ref.from, ref.to, 'cm-lp-math-source')
            out.push(Decoration.widget({ widget: new MathWidget(tex, display, true, 0, render, hl), side: 1, lp: 'math' }).range(ref.to))
          } else {
            out.push(Decoration.replace({ widget: new MathWidget(tex, display, false, 0, render, hl), lp: 'math' }).range(ref.from, ref.to))
          }
          return false
        }

        case 'MathRef': {
          // \eqref{key} in prose: its number, e.g. "(3)".
          const found = matchReference(state.sliceDoc(ref.from, ref.to))
          if (!found) return false
          const target = equationIndexOf(state).labels.get(found.key)
          if (touches(ref.from, ref.to)) mark(ref.from, ref.to, 'cm-lp-math-source')
          else {
            const widget = new RefWidget(referenceText(found.kind, target), found.key, Boolean(target?.number))
            out.push(Decoration.replace({ widget, lp: 'math' }).range(ref.from, ref.to))
          }
          return false
        }

        case 'Autolink': {
          const marks = children(ref.node, 'LinkMark')
          if (marks.length >= 2 && !touches(ref.from, ref.to)) {
            hide(marks[0].from, marks[0].to)
            hide(marks[marks.length - 1].from, marks[marks.length - 1].to)
          }
          const url = ref.node.getChild('URL')
          if (url) mark(url.from, url.to, 'cm-lp-link')
          return false
        }

        case 'URL': {
          const parent = ref.node.parent?.name
          if (!parent || !LINK_PARENTS.has(parent)) mark(ref.from, ref.to, 'cm-lp-link')
          return
        }

        case 'Escape':
          if (!touches(ref.from, ref.to)) hide(ref.from, ref.from + 1)
          return

        case 'Blockquote':
          // First and last lines round the note card's corners.
          decorateLines(ref.from, ref.to, (n, first, last) => {
            let cls = 'cm-lp-quote'
            if (n === first) cls += ' cm-lp-quote-first'
            if (n === last) cls += ' cm-lp-quote-last'
            return cls
          })
          return

        case 'QuoteMark':
          if (!lineActive(ref.from)) hideWithSpace(ref.from, ref.to)
          return

        case 'ListMark': {
          const item = ref.node.parent
          const list = item?.parent
          if (!item || !list) return
          const marker = item.getChild('Task')?.getChild('TaskMarker') ?? null
          const checked = marker ? /[xX]/.test(doc.sliceString(marker.from + 1, marker.from + 2)) : false
          if (list.name === 'BulletList') {
            if (marker) {
              if (!touches(ref.from, marker.to)) {
                out.push(Decoration.replace({ widget: new TaskWidget(checked), lp: 'task' }).range(ref.from, marker.to))
              }
            } else if (!touches(ref.from, ref.to)) {
              out.push(Decoration.replace({ widget: new BulletWidget(listDepth(list)), lp: 'bullet' }).range(ref.from, ref.to))
            }
          } else {
            mark(ref.from, ref.to, 'cm-lp-ordered-mark')
            if (marker && !touches(marker.from, marker.to)) {
              out.push(Decoration.replace({ widget: new TaskWidget(checked), lp: 'task' }).range(marker.from, marker.to))
            }
          }
          return
        }

        case 'Task': {
          const marker = ref.node.getChild('TaskMarker')
          if (marker && /[xX]/.test(doc.sliceString(marker.from + 1, marker.from + 2))) {
            const start = Math.min(marker.to + 1, ref.to)
            mark(start, ref.to, 'cm-lp-task-done')
          }
          return
        }

        case 'HorizontalRule':
          out.push(lineDecoration('cm-lp-rule-line').range(doc.lineAt(ref.from).from))
          if (!lineActive(ref.from)) {
            out.push(Decoration.replace({ widget: ruleWidget, lp: 'rule' }).range(ref.from, ref.to))
          }
          return

        case 'FencedCode': {
          literalBlocks.push([ref.from, ref.to])
          decorateLines(ref.from, ref.to, (n, first, last) => {
            let cls = 'cm-lp-code'
            if (n === first) cls += ' cm-lp-code-first'
            if (n === last) cls += ' cm-lp-code-last'
            return cls
          })
          shieldLines(ref.from, ref.to)
          if (!touches(ref.from, ref.to)) {
            const marks = children(ref.node, 'CodeMark')
            const firstLine = doc.lineAt(ref.from)
            const open = marks[0]
            const close = marks.length > 1 ? marks[marks.length - 1] : null
            if (open && doc.lineAt(open.from).number === firstLine.number) {
              const info = ref.node.getChild('CodeInfo')
              const language = info ? doc.sliceString(info.from, info.to) : ''
              // The code between the fences, for the copy button.
              const closeLine = close ? doc.lineAt(close.from) : null
              const codeEnd = closeLine && closeLine.number > firstLine.number ? closeLine.from - 1 : ref.to
              const code = codeEnd > firstLine.to ? doc.sliceString(firstLine.to + 1, codeEnd) : ''
              out.push(lineDecoration('cm-lp-code-head').range(firstLine.from))
              out.push(
                Decoration.replace({ widget: new CodeLabelWidget(language, code), lp: 'code-label' }).range(
                  open.from,
                  firstLine.to
                )
              )
            }
            if (close && doc.lineAt(close.from).number !== firstLine.number) {
              hide(close.from, close.to)
              out.push(lineDecoration('cm-lp-code-tail').range(doc.lineAt(close.from).from))
            }
          }
          return false
        }

        case 'CodeBlock':
          literalBlocks.push([ref.from, ref.to])
          decorateLines(ref.from, ref.to, (n, first, last) => {
            let cls = 'cm-lp-code cm-lp-code-indented'
            if (n === first) cls += ' cm-lp-code-first'
            if (n === last) cls += ' cm-lp-code-last'
            return cls
          })
          shieldLines(ref.from, ref.to)
          return false

        case 'Table':
          literalBlocks.push([ref.from, ref.to])
          decorateLines(ref.from, ref.to, () => 'cm-lp-table')
          shieldLines(ref.from, ref.to)
          if (hideHtmlMarks) {
            for (let n = Math.max(doc.lineAt(ref.from).number, firstVisible); n <= Math.min(doc.lineAt(ref.to).number, lastVisible); n++) {
              htmlMarkFallback(doc.line(n).text, doc.line(n).from)
              highlightMarks(doc.line(n).text, doc.line(n).from)
            }
          }
          return false

        case 'HTMLBlock': {
          const html = doc.sliceString(ref.from, ref.to).trim()
          if (hideHtmlMarks && (HTML_ANCHOR_LINE.test(html) || isBlockMarkLine(html))) return false
          literalBlocks.push([ref.from, ref.to])
          shieldLines(ref.from, ref.to)
          return false
        }

        case 'Comment': {
          // A comment running across lines inside a paragraph; one-line
          // comments are handled per line by htmlMarkFallback.
          if (!hideHtmlMarks || ref.node.parent?.name === 'CommentBlock') return false
          const startLine = doc.lineAt(ref.from)
          const endLine = doc.lineAt(ref.to)
          if (startLine.number === endLine.number || touches(ref.from, ref.to)) return false
          hide(ref.from, startLine.to)
          for (let n = startLine.number + 1; n < endLine.number; n++) {
            out.push(lineDecoration('cm-lp-collapsed').range(doc.line(n).from))
            hide(doc.line(n).from, doc.line(n).to)
          }
          const after = /^[ \t]*/.exec(doc.sliceString(ref.to, endLine.to))![0].length
          hide(endLine.from, ref.to + after)
          return false
        }

        case 'CommentBlock': {
          literalBlocks.push([ref.from, ref.to])
          if (hideHtmlMarks && !touches(ref.from, ref.to)) {
            const first = Math.max(doc.lineAt(ref.from).number, firstVisible)
            const last = Math.min(doc.lineAt(ref.to).number, lastVisible)
            const opening = doc.lineAt(ref.from).number
            for (let n = first; n <= last; n++) {
              const line = doc.line(n)
              // One short gap for the whole comment, however many lines it has.
              out.push(lineDecoration(n === opening ? 'cm-lp-blank' : 'cm-lp-collapsed').range(line.from))
              hide(line.from, line.to)
            }
          } else {
            shieldLines(ref.from, ref.to)
          }
          return false
        }
      }
      return
    }
  })

  const isLiteral = (pos: number) => literalBlocks.some(([a, b]) => pos >= a && pos <= b)
  for (let n = firstVisible; n <= lastVisible; n++) {
    const line = doc.line(n)
    if (isLiteral(line.from)) continue
    // Blank lines just inside a highlighted formula's <mark> lines take no room.
    const blank = !line.text.replace(/^\s*(?:>\s?)*/, '').trim()
    if (blank && hideHtmlMarks && !activeLines.has(n) && ((n > 1 && isBlockMarkOpen(doc.line(n - 1).text)) || (n < doc.lines && isBlockMarkClose(doc.line(n + 1).text)))) {
      out.push(lineDecoration('cm-lp-collapsed').range(line.from))
      continue
    }
    if (!line.text.trim()) {
      // Blank lines only separate blocks; draw them shorter, like paragraph
      // spacing, unless the cursor is on one (also in strict WYSIWYG).
      if (!caretLines.has(n)) out.push(lineDecoration('cm-lp-blank').range(line.from))
      continue
    }
    if (hideHtmlMarks && isBlockMarkLine(line.text)) {
      if (!activeLines.has(n)) {
        out.push(lineDecoration('cm-lp-collapsed').range(line.from))
        hide(line.from, line.to)
      }
      continue
    }
    if (hideHtmlMarks && (HTML_ANCHOR_LINE.test(line.text) || HTML_COMMENT_LINE.test(line.text))) {
      if (!activeLines.has(n)) {
        out.push(lineDecoration('cm-lp-blank').range(line.from))
        hide(line.from, line.to)
      }
      continue
    }
    if (hideHtmlMarks) htmlMarkFallback(line.text, line.from)
    boldFallback(line.text, line.from)
    highlightMarks(line.text, line.from)
  }
  return out

  function htmlMarkFallback(text: string, offset: number) {
    for (const pattern of [INLINE_HTML_ANCHOR, INLINE_HTML_COMMENT]) {
      for (const match of text.matchAll(pattern)) {
        const a = offset + match.index
        const b = a + match[0].length
        if (insideCodeOrMath(tree, a)) continue
        if (!touches(a, b)) hide(a, b)
      }
    }
  }

  /**
   * `==text==` and `<mark class="…">` get a colored background, `<u>` an
   * underline; their markers are hidden off the cursor.
   */
  function highlightMarks(text: string, offset: number) {
    if (!text.includes('==') && !/<(?:mark|u>)/i.test(text)) return
    for (const h of [...findHighlights(text), ...findUnderlines(text)]) {
      const a = offset + h.from
      const b = offset + h.to
      if (insideCodeOrMath(tree, a) || insideCodeOrMath(tree, b - 1)) continue
      mark(offset + h.innerFrom, offset + h.innerTo, h.style === 'underline' ? 'cm-lp-u' : `cm-lp-hl cm-lp-hl-${h.style}`)
      if (!touches(a, b)) {
        hide(a, offset + h.innerFrom)
        hide(offset + h.innerTo, b)
      }
    }
  }

  /**
   * CommonMark rejects `**粗体。**后文` (a closing run after punctuation and
   * before a letter), which is everywhere in Chinese text. Treat such pairs
   * as bold when the parser left them as plain text.
   */
  function boldFallback(text: string, offset: number) {
    for (const match of text.matchAll(STRONG_FALLBACK)) {
      const a = offset + match.index
      const b = a + match[0].length
      if (insideInlineSyntax(tree, a) || insideInlineSyntax(tree, b - 1)) continue
      if (!touches(a, b)) {
        hide(a, a + 2)
        hide(b - 2, b)
      }
      mark(a + 2, b - 2, 'cm-lp-strong')
    }
  }
}

const STRONG_FALLBACK = /\*\*(?=[^\s*])(.+?)(?<=[^\s*])\*\*/g
const INLINE_HTML_ANCHOR = /<a\s+[^>]*?(?:id|name)\s*=\s*["'][^"']+["'][^>]*?(?:>\s*<\/a>|\/>)[ \t]*/gi
const INLINE_HTML_COMMENT = /<!--[\s\S]*?-->[ \t]*/g
const CODE_OR_MATH_SYNTAX = new Set(['InlineCode', 'CodeText', 'InlineMath', 'MathRef'])

function insideCodeOrMath(tree: Tree, pos: number): boolean {
  for (let node: SyntaxNode | null = tree.resolveInner(pos, 1); node; node = node.parent) {
    if (CODE_OR_MATH_SYNTAX.has(node.name)) return true
  }
  return false
}
const INLINE_SYNTAX = new Set([
  'StrongEmphasis',
  'Emphasis',
  'InlineCode',
  'CodeText',
  'URL',
  'Autolink',
  'Link',
  'Image',
  'WikiLink',
  'InlineMath',
  'MathRef',
  'HTMLTag',
  'Comment'
])

function insideInlineSyntax(tree: Tree, pos: number): boolean {
  for (let node: SyntaxNode | null = tree.resolveInner(pos, 1); node; node = node.parent) {
    if (INLINE_SYNTAX.has(node.name)) return true
  }
  return false
}

const CONTAINERS = new Set(['Blockquote', 'BulletList', 'OrderedList', 'ListItem'])
const referenceCache = new WeakMap<Tree, Set<string>>()

function normalizeLabel(label: string): string {
  return label.trim().replace(/\s+/g, ' ').toLowerCase()
}

/** Labels of `[label]: url` definitions, cached per syntax tree. */
function referenceLabels(state: EditorState, tree: Tree): Set<string> {
  const cached = referenceCache.get(tree)
  if (cached) return cached
  const labels = new Set<string>()
  const visit = (node: SyntaxNode) => {
    for (let child = node.firstChild; child; child = child.nextSibling) {
      if (child.name === 'LinkReference') {
        const label = child.getChild('LinkLabel')
        if (label) labels.add(normalizeLabel(state.sliceDoc(label.from + 1, label.to - 1)))
      } else if (CONTAINERS.has(child.name)) {
        visit(child)
      }
    }
  }
  visit(tree.topNode)
  referenceCache.set(tree, labels)
  return labels
}

/** A Link node is a real link when it has a URL or names a defined reference. */
export function isRealLink(state: EditorState, tree: Tree, link: SyntaxNode): boolean {
  if (link.getChild('URL')) return true
  const marks = children(link, 'LinkMark')
  if (marks.length < 2) return false
  const label = link.getChild('LinkLabel')
  const text =
    label && label.to - label.from > 2
      ? state.sliceDoc(label.from + 1, label.to - 1)
      : state.sliceDoc(marks[0].to, marks[1].from)
  return referenceLabels(state, tree).has(normalizeLabel(text))
}

/** The link target under `pos`, if any: inline links, autolinks and bare URLs. */
export function linkTargetAt(state: EditorState, pos: number): string | null {
  const tree = syntaxTree(state)
  for (const side of [1, -1] as const) {
    for (let node: SyntaxNode | null = tree.resolveInner(pos, side); node; node = node.parent) {
      // Wikilinks come back as `[[body]]`; openLink resolves them by name.
      if (node.name === 'WikiLink') {
        const marks = children(node, 'WikiLinkMark')
        return marks.length >= 2 ? `[[${state.sliceDoc(marks[0].to, marks[1].from)}]]` : null
      }
      if (node.name === 'URL') return state.sliceDoc(node.from, node.to)
      if (node.name === 'Link' || node.name === 'Image' || node.name === 'Autolink') {
        const url = node.getChild('URL')
        return url ? state.sliceDoc(url.from, url.to) : null
      }
    }
  }
  return null
}

export interface LivePreviewOptions {
  /** Show syntax under the cursor; a function when it follows a setting. */
  reveal: boolean | (() => boolean)
  /** Hides empty `<a id="…"></a>` anchors and `<!-- … -->` comments; follows the anchor plugin setting. */
  hideHtmlMarks?: boolean | (() => boolean)
  /** Edit mode (also when nothing is revealed): links then need Ctrl+click. */
  editable?: boolean
  /** `external`: Shift was held, asking for the system browser. */
  onOpenLink?: (target: string, external: boolean) => void
}

/** Documents up to this size are decorated whole; larger ones around the viewport. */
const WHOLE_DOC_LIMIT = 300_000
/** Margin decorated around the viewport for very large documents. */
const LARGE_DOC_MARGIN = 60_000

/**
 * The range to decorate. Many decorations change line heights (headings,
 * half-height blank lines, quote and code padding). If they existed only in
 * the viewport, lines leaving it would fall back to CodeMirror's default
 * height and grow again on return, shifting everything below: the page
 * would jump while scrolling. So the whole document is decorated.
 */
function decorationRange(view: EditorView): { from: number; to: number } {
  const length = view.state.doc.length
  if (length <= WHOLE_DOC_LIMIT) return { from: 0, to: length }
  const { from, to } = view.viewport
  return { from: Math.max(0, from - LARGE_DOC_MARGIN), to: Math.min(length, to + LARGE_DOC_MARGIN) }
}

function compute(view: EditorView, reveal: boolean, hideHtmlMarks: boolean, caret: boolean): DecorationSet {
  const { from, to } = decorationRange(view)
  return Decoration.set(buildDecorations(view.state, syntaxTree(view.state), from, to, { reveal, caret, hideHtmlMarks }), true)
}

/** Redraws live preview when its reveal setting changes. */
export const refreshPreview = StateEffect.define<null>()

/** Hidden marks and replaced elements: the cursor steps over them whole. */
function atomicOf(set: DecorationSet): DecorationSet {
  const ranges: Range<Decoration>[] = []
  const cursor = set.iter()
  for (; cursor.value; cursor.next()) {
    const kind = cursor.value.spec.lp
    if (cursor.to > cursor.from && (kind === 'hide' || kind === 'image' || kind === 'math' || kind === 'task' || kind === 'bullet' || kind === 'rule')) {
      ranges.push(cursor.value.range(cursor.from, cursor.to))
    }
  }
  return Decoration.set(ranges, true)
}

const previewTheme = EditorView.baseTheme({
  /*
   * xxpang's own Markdown look (mirrored in lib/export-html.ts): headings
   * carry accent marks by level, quotes are tinted note cards, code blocks
   * are cards with a header strip, rules are ornaments, bullets are shapes.
   */
  '.cm-lp-heading': {
    position: 'relative',
    fontWeight: '700',
    color: 'var(--heading)',
    lineHeight: '1.3',
    '--lp-text': 'var(--heading)'
  },
  // H1: an accent bar that fades out to the right.
  '.cm-lp-h1': {
    fontSize: '1.8em',
    letterSpacing: '-0.01em',
    paddingTop: '0.35em !important',
    paddingBottom: '0.42em !important',
    backgroundImage: 'linear-gradient(90deg, var(--accent), color-mix(in srgb, var(--accent) 0%, transparent))',
    backgroundSize: '84px 3px',
    backgroundPosition: '6px calc(100% - 0.12em)',
    backgroundRepeat: 'no-repeat',
    marginBottom: '0.2em'
  },
  // H2: an accent pill in the margin.
  '.cm-lp-h2': { fontSize: '1.45em', paddingTop: '0.3em !important', paddingBottom: '0.05em !important' },
  '.cm-lp-h2::before': {
    content: '""',
    position: 'absolute',
    left: '-12px',
    top: 'calc(0.3em + 0.2em)',
    width: '4px',
    height: '0.9em',
    borderRadius: '2px',
    background: 'linear-gradient(var(--accent), color-mix(in srgb, var(--accent) 45%, transparent))'
  },
  // H3: an accent dot in the margin.
  '.cm-lp-h3': { fontSize: '1.22em', paddingTop: '0.25em !important' },
  '.cm-lp-h3::before': {
    content: '""',
    position: 'absolute',
    left: '-11px',
    top: 'calc(0.25em + 0.65em - 3px)',
    width: '6px',
    height: '6px',
    borderRadius: '50%',
    backgroundColor: 'color-mix(in srgb, var(--accent) 75%, transparent)'
  },
  '.cm-lp-h4': { fontSize: '1.08em', paddingTop: '0.2em !important' },
  '.cm-lp-blank': { fontSize: '0.5em' },
  '.cm-lp-hl': { borderRadius: '3px', padding: '1px 0', boxDecorationBreak: 'clone', WebkitBoxDecorationBreak: 'clone' },
  '.cm-lp-hl-yellow': { backgroundColor: 'var(--hl-yellow)' },
  '.cm-lp-hl-green': { backgroundColor: 'var(--hl-green)' },
  '.cm-lp-hl-blue': { backgroundColor: 'var(--hl-blue)' },
  '.cm-lp-hl-red': { backgroundColor: 'var(--hl-red)' },
  '.cm-lp-u': { textDecoration: 'underline', textDecorationColor: 'var(--accent)', textDecorationThickness: '1.5px', textUnderlineOffset: '3px' },
  /** Lines of a hidden multi-line comment after its first: no height at all. */
  '.cm-lp-collapsed': { fontSize: '0', lineHeight: '0', padding: '0' },
  '.cm-lp-strong': { fontWeight: '700', color: 'var(--md-bold)' },
  '.cm-lp-plain, .cm-lp-plain *': { color: 'var(--lp-text, var(--text-primary)) !important' },
  '.cm-lp-h5': { fontSize: '1em' },
  '.cm-lp-h6': { fontSize: '0.95em' },
  // Themes may color each heading level differently (--heading-1..6). Own
  // selectors, so these never replace the size rules above.
  ...Object.fromEntries(
    [1, 2, 3, 4, 5, 6].map((n) => [
      `.cm-lp-heading.cm-lp-h${n}`,
      { color: `var(--heading-${n}, var(--heading))`, '--lp-text': `var(--heading-${n}, var(--heading))` }
    ])
  ),
  '.cm-lp-setext-mark': { color: 'var(--marker)' },
  // Quote: a tinted note card with an accent bar and a faint “ in the corner.
  '.cm-lp-quote': {
    position: 'relative',
    borderLeft: '3px solid color-mix(in srgb, var(--accent) 60%, transparent)',
    paddingLeft: '18px !important',
    paddingRight: '48px !important',
    backgroundColor: 'color-mix(in srgb, var(--accent) 6%, transparent)',
    color: 'var(--text-primary)',
    '--lp-text': 'var(--text-primary)'
  },
  '.cm-lp-quote-first': { paddingTop: '8px !important', borderTopRightRadius: '10px' },
  '.cm-lp-quote-last': { paddingBottom: '8px !important', borderBottomRightRadius: '10px' },
  '.cm-lp-quote-first::after': {
    content: '"“"',
    position: 'absolute',
    top: '-0.08em',
    right: '14px',
    fontFamily: 'Georgia, "Times New Roman", serif',
    fontSize: '3.2em',
    lineHeight: '1',
    color: 'color-mix(in srgb, var(--accent) 22%, transparent)',
    pointerEvents: 'none'
  },
  // Bullets: a dot, a ring, then a small diamond, by depth.
  '.cm-lp-bullet': {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: '0.8em',
    height: '1em',
    // Centers the shape on CJK and Latin text alike.
    verticalAlign: 'middle',
    position: 'relative',
    top: '-0.1em'
  },
  '.cm-lp-bullet::before': { content: '""', display: 'block', boxSizing: 'border-box' },
  '.cm-lp-bullet-0::before': { width: '0.36em', height: '0.36em', borderRadius: '50%', backgroundColor: 'var(--list-marker)' },
  '.cm-lp-bullet-1::before': {
    width: '0.38em',
    height: '0.38em',
    borderRadius: '50%',
    border: '0.09em solid var(--list-marker)'
  },
  '.cm-lp-bullet-2::before': {
    width: '0.3em',
    height: '0.3em',
    borderRadius: '1px',
    transform: 'rotate(45deg)',
    backgroundColor: 'color-mix(in srgb, var(--list-marker) 70%, transparent)'
  },
  '.cm-lp-ordered-mark': { color: 'var(--list-marker)', fontWeight: '700', fontVariantNumeric: 'tabular-nums' },
  '.cm-lp-task': {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    boxSizing: 'border-box',
    width: '1.05em',
    height: '1.05em',
    marginRight: '0.05em',
    verticalAlign: '-0.17em',
    border: '1.5px solid var(--border-strong)',
    borderRadius: '5px',
    backgroundColor: 'var(--bg-primary)',
    cursor: 'pointer',
    transition: 'background-color 140ms ease, border-color 140ms ease'
  },
  '.cm-lp-task:hover': { borderColor: 'var(--accent)' },
  '.cm-lp-task.is-checked': { backgroundColor: 'var(--checkbox)', borderColor: 'var(--checkbox)' },
  '.cm-lp-task.is-checked::after': {
    content: '""',
    width: '0.26em',
    height: '0.5em',
    border: 'solid var(--text-on-accent)',
    borderWidth: '0 0.12em 0.12em 0',
    transform: 'translateY(-0.07em) rotate(45deg)'
  },
  '.cm-lp-task-done': { color: 'var(--text-tertiary)', textDecoration: 'line-through' },
  // Rule: a line fading in from both sides, an accent diamond at its center.
  '.cm-lp-hr': {
    position: 'relative',
    display: 'inline-block',
    width: '100%',
    height: '1em',
    verticalAlign: 'middle',
    background:
      'linear-gradient(90deg, transparent, var(--hr) 22%, var(--hr) 78%, transparent) center / 100% 1px no-repeat'
  },
  '.cm-lp-hr::after': {
    content: '""',
    position: 'absolute',
    top: '50%',
    left: '50%',
    width: '7px',
    height: '7px',
    borderRadius: '1.5px',
    backgroundColor: 'var(--accent)',
    boxShadow: '0 0 0 5px var(--bg-primary)',
    transform: 'translate(-50%, -50%) rotate(45deg)'
  },
  // Code block: a hairline card; its first line is a header strip.
  '.cm-lp-code': {
    '--code-edge': 'color-mix(in srgb, var(--accent) 14%, var(--border-primary))',
    fontFamily: 'var(--font-code)',
    fontSize: '0.88em',
    lineHeight: '1.6',
    backgroundColor: 'var(--bg-code)',
    padding: '0 18px !important',
    boxShadow: 'inset 1px 0 0 var(--code-edge), inset -1px 0 0 var(--code-edge)'
  },
  '.cm-lp-code-first': {
    borderTopLeftRadius: '10px',
    borderTopRightRadius: '10px',
    paddingTop: '6px !important',
    boxShadow: 'inset 1px 0 0 var(--code-edge), inset -1px 0 0 var(--code-edge), inset 0 1px 0 var(--code-edge)'
  },
  '.cm-lp-code-last': {
    borderBottomLeftRadius: '10px',
    borderBottomRightRadius: '10px',
    paddingBottom: '8px !important',
    boxShadow: 'inset 1px 0 0 var(--code-edge), inset -1px 0 0 var(--code-edge), inset 0 -1px 0 var(--code-edge)'
  },
  '.cm-lp-code-first.cm-lp-code-last': { boxShadow: 'inset 0 0 0 1px var(--code-edge)' },
  // The hidden closing fence: just the card's bottom edge, not a blank line.
  '.cm-lp-code-tail': { fontSize: '0', lineHeight: '0', paddingBottom: '8px !important' },
  '.cm-lp-code-head': {
    paddingTop: '5px !important',
    paddingBottom: '5px !important',
    // A neutral shade of the block, so no accent tints a block of another hue.
    background: 'linear-gradient(color-mix(in srgb, var(--text-primary) 4%, var(--bg-code)), color-mix(in srgb, var(--text-primary) 4%, var(--bg-code)))',
    boxShadow:
      'inset 1px 0 0 var(--code-edge), inset -1px 0 0 var(--code-edge), inset 0 1px 0 var(--code-edge), inset 0 -1px 0 var(--code-edge)'
  },
  '.cm-lp-code-label': {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    width: '100%',
    fontFamily: 'var(--font-ui)',
    fontSize: '0.86em',
    lineHeight: '1.6'
  },
  '.cm-lp-code-lang': {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '6px',
    fontWeight: '600',
    letterSpacing: '0.03em',
    color: 'var(--text-secondary)'
  },
  '.cm-lp-code-lang::before': {
    content: '""',
    width: '7px',
    height: '7px',
    borderRadius: '50%',
    backgroundColor: 'var(--accent)'
  },
  '.cm-lp-code-copy': {
    padding: '0 8px',
    border: 'none',
    borderRadius: '5px',
    fontFamily: 'var(--font-ui)',
    fontSize: '1em',
    lineHeight: '1.6',
    color: 'var(--text-tertiary)',
    background: 'transparent',
    cursor: 'pointer',
    opacity: '0',
    transition: 'opacity 120ms ease, color 120ms ease, background-color 120ms ease'
  },
  '.cm-content:hover .cm-lp-code-copy, .cm-lp-code-copy.done': { opacity: '1' },
  '.cm-lp-code-copy:hover': { color: 'var(--text-primary)', backgroundColor: 'var(--bg-hover)' },
  '.cm-lp-code-copy.done': { color: 'var(--success, var(--accent))' },
  '.cm-lp-inline-code': {
    fontFamily: 'var(--font-code)',
    fontSize: '0.88em',
    padding: '0.1em 0.32em',
    borderRadius: '4px',
    color: 'var(--md-code)',
    backgroundColor: 'var(--bg-inline-code)',
    boxShadow: 'inset 0 0 0 1px var(--inline-code-border, transparent)'
  },
  '.cm-lp-link': {
    color: 'var(--link)',
    textDecoration: 'underline',
    textDecorationColor: 'color-mix(in srgb, var(--link) 40%, transparent)',
    textUnderlineOffset: '0.2em'
  },
  '.cm-lp-wikilink': { cursor: 'pointer' },
  '.cm-lp-wikilink-missing': {
    color: 'color-mix(in srgb, var(--link) 55%, var(--text-tertiary))',
    textDecorationStyle: 'dashed'
  },
  '.cm-lp-table': { fontFamily: 'var(--font-code)', fontSize: '0.88em' }
})

export function livePreview(options: LivePreviewOptions): Extension {
  const reveal = typeof options.reveal === 'function' ? options.reveal : () => options.reveal as boolean
  const hideHtmlMarks =
    options.hideHtmlMarks === undefined
      ? () => true
      : typeof options.hideHtmlMarks === 'function'
        ? options.hideHtmlMarks
        : () => options.hideHtmlMarks as boolean
  const editable = options.editable ?? reveal()
  const plugin = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet
      atomic: DecorationSet
      revealing: boolean

      constructor(view: EditorView) {
        this.revealing = reveal()
        this.decorations = compute(view, this.revealing, hideHtmlMarks(), editable || this.revealing)
        this.atomic = this.revealing ? Decoration.none : atomicOf(this.decorations)
      }

      update(update: ViewUpdate) {
        // Small documents are decorated whole, so scrolling alone changes nothing.
        const large = update.state.doc.length > WHOLE_DOC_LIMIT
        if (
          update.docChanged ||
          update.selectionSet ||
          (large && update.viewportChanged) ||
          update.transactions.some((tr) => tr.effects.some((e) => e.is(refreshWikiLinks) || e.is(refreshPreview))) ||
          syntaxTree(update.startState) !== syntaxTree(update.state)
        ) {
          this.revealing = reveal()
          this.decorations = compute(update.view, this.revealing, hideHtmlMarks(), editable || this.revealing)
          this.atomic = this.revealing ? Decoration.none : atomicOf(this.decorations)
        }
      }
    },
    {
      decorations: (plugin) => plugin.decorations,
      eventHandlers: {
        mousedown(event, view) {
          // Editing needs Ctrl/Cmd so clicks can still place the cursor;
          // reading mode follows links on a plain click.
          const wantsLink = !editable || event.ctrlKey || event.metaKey
          // An equation reference: scroll to its equation.
          const eqref = (event.target as HTMLElement | null)?.closest?.<HTMLElement>('.cm-lp-eqref')
          if (eqref && event.button === 0 && wantsLink) {
            const at = equationIndexOf(view.state).labelPos.get(eqref.dataset.key ?? '')
            if (at === undefined) return false
            event.preventDefault()
            view.dispatch({ effects: EditorView.scrollIntoView(at, { y: 'center' }) })
            return true
          }
          if (event.button !== 0 || !wantsLink || !options.onOpenLink) return false
          const pos = view.posAtCoords({ x: event.clientX, y: event.clientY })
          if (pos === null) return false
          const target = linkTargetAt(view.state, pos)
          if (!target) return false
          event.preventDefault()
          options.onOpenLink(target, event.shiftKey)
          return true
        }
      },
      provide: (p) => EditorView.atomicRanges.of((view) => view.plugin(p)?.atomic ?? Decoration.none)
    }
  )
  return [plugin, previewTheme, imageTheme]
}
