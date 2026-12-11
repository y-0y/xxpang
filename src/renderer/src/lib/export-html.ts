/**
 * Markdown -> a standalone, styled HTML document for export. The document
 * uses the same theme tokens and typography as the editor, so HTML, PDF and
 * PNG exports look like the reading view.
 */
import type { Language } from '@codemirror/language'
import { nowrapCells } from './table-cells'
import { codeStyleCss, draftingCss, headingStyleCss, sakuraCreamCss, tableStyleCss, type CodeStyle, type TableStyle } from '../theme/looks'
import { codeTokenCss, highlightHtml, resolveCodeLanguage } from '../editor/code-highlight'
import { parseImageAlt } from '../editor/images'
import { Marked, type Token, type Tokens, type TokenizerExtension, type TokenizerThis } from 'marked'
import { equationRows, fillMathmlNumbers, indexEquations, matchReference, referenceText, resolveReferences, type LabelTarget } from './equation-refs'
import { wordHtmlFormula } from './omml'
import type { ThemeSpec } from '../theme/themes'
import { DIAGRAM_LABEL, type DiagramKind, type DiagramResult, diagramKind, plantumlWidth, svgImageSrc } from './diagrams'
import { deriveTokens } from '../theme/tokens'
import { parseWikiLink } from '../../../shared/link-resolve'
import katex from 'katex'
import { blockCloser, blockTex, findInlineMath, mathBlockOpen, matchInlineMathIn } from './math-syntax'
import { resolveWikiTarget } from '../editor/wikilinks'

export interface ExportStyle {
  title: string
  theme: ThemeSpec
  /** Table look (theme/looks.ts); the card style when omitted. */
  tableStyle?: TableStyle
  codeStyle?: CodeStyle
  fontFamily: string
  codeFontFamily: string
  fontSize: number
  lineHeight: number
  /** Page background; off leaves the page white (useful for printing). */
  background: boolean
  /** Content width for screen formats (HTML, PNG); PDF uses the page width. */
  contentWidth: number | null
  /**
   * PDF pages painted edge to edge: the page margin (inches) becomes body
   * padding repeated on every page, because Chromium never paints margins.
   */
  pagePaddingInches?: number
  /** Resolves relative image paths (PDF/PNG render from a temp file). */
  baseHref?: string
  /** Draws Mermaid / PlantUML blocks; without it they stay code blocks. */
  renderDiagram?: DiagramRenderer
}

export type DiagramRenderer = (kind: DiagramKind, code: string) => Promise<DiagramResult>

function diagramHtml(kind: DiagramKind, result: DiagramResult, code: string): string {
  if (result.ok) {
    // Mermaid SVG is sanitized and id-scoped; PlantUML stays an isolated image.
    const width = plantumlWidth(result.svg)
    const size = width ? ` style="width: ${width}px"` : ''
    const content = kind === 'mermaid' ? result.svg : `<img alt="PlantUML"${size} src="${svgImageSrc(result.svg)}">`
    return `<figure class="diagram">${content}</figure>\n`
  }
  const reason = escapeHtml(result.error.split('\n')[0])
  return `<pre class="code"><span class="code-label">${DIAGRAM_LABEL[kind]}（无法渲染：${reason}）</span><code>${escapeHtml(code)}</code></pre>\n`
}

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
}

/** Bold that CommonMark rejects next to CJK punctuation (`**结论。**后文`). */
const cjkStrong: TokenizerExtension = {
  name: 'cjkStrong',
  level: 'inline',
  start(src: string) {
    const index = src.indexOf('**')
    return index < 0 ? undefined : index
  },
  tokenizer(this: TokenizerThis, src: string) {
    const match = /^\*\*(?=[^\s*])([\s\S]+?)(?<=[^\s*])\*\*/.exec(src)
    if (!match) return undefined
    return { type: 'strong', raw: match[0], text: match[1], tokens: this.lexer.inlineTokens(match[1]) }
  }
}

/** `==text==` highlights; `<mark class="…">` is raw HTML and passes through. */
const highlightMark: TokenizerExtension & { renderer: (token: Tokens.Generic) => string } = {
  name: 'highlightMark',
  level: 'inline',
  start(src: string) {
    const index = src.indexOf('==')
    return index < 0 ? undefined : index
  },
  tokenizer(this: TokenizerThis, src: string) {
    const match = /^==(?=[^\s=])([\s\S]*?[^\s=])==/.exec(src) ?? /^==([^\s=])==/.exec(src)
    if (!match) return undefined
    return { type: 'highlightMark', raw: match[0], text: match[1], tokens: this.lexer.inlineTokens(match[1]) }
  },
  renderer(this: { parser: { parseInline: (tokens: Token[]) => string } }, token) {
    return `<mark>${this.parser.parseInline(token.tokens ?? [])}</mark>`
  }
}

const FENCE_LANGUAGE = /^ {0,3}(?:`{3,}|~{3,})[ \t]*([\w+#.-]+)/gm

async function loadLanguages(markdown: string): Promise<Map<string, Language>> {
  const found = new Map<string, Language>()
  const names = new Set([...markdown.matchAll(FENCE_LANGUAGE)].map((m) => m[1].toLowerCase()))
  await Promise.all(
    [...names].map(async (name) => {
      const description = resolveCodeLanguage(name)
      if (!description) return
      try {
        found.set(name, (await description.load()).language)
      } catch {
        // Unhighlighted code is fine.
      }
    })
  )
  return found
}


/** [[note|alias]] exports as its visible text, styled like a link. */
const wikiLink: TokenizerExtension & { renderer: (token: Tokens.Generic) => string } = {
  name: 'wikiLink',
  level: 'inline',
  start: (src: string) => src.match(/!?\[\[/)?.index,
  tokenizer(src: string) {
    const match = /^!?\[\[([^\[\]\n]+)\]\]/.exec(src)
    if (!match) return undefined
    const { target, heading, alias } = parseWikiLink(match[1])
    // ![[picture.png|300]]: the picture.
    if (match[0].startsWith('!') && /\.(png|jpe?g|gif|webp|avif|bmp|svg)$/i.test(target)) {
      const found = resolveWikiTarget(match[1])
      const width = /^\d{1,4}$/.test(alias) ? Number(alias) : null
      if (found?.exists) return { type: 'wikiLink', raw: match[0], text: target, image: fileUrl(found.path), width }
    }
    const text = alias || (heading ? `${target} › ${heading}` : target)
    return { type: 'wikiLink', raw: match[0], text }
  },
  renderer: (token) =>
    token.image
      ? `<img src="${escapeHtml(String(token.image))}" alt="${escapeHtml(String(token.text))}"${token.width ? ` width="${Number(token.width)}"` : ''}>`
      : `<span class="wikilink">${escapeHtml(String(token.text))}</span>`
}

/**
 * State of one render: equation labels, the running equation number, and how
 * formulas are written: MathML (export: Chromium draws it without fonts) or
 * Word equations (the "copy for Word" clipboard).
 */
let refs: { labels: Map<string, LabelTarget>; counter: number; math: 'mathml' | 'word' } = { labels: new Map(), counter: 0, math: 'mathml' }

function mathml(tex: string, display: boolean): string {
  const resolved = resolveReferences(tex, refs.labels)
  return katex.renderToString(resolved, { displayMode: display, output: 'mathml', throwOnError: false, strict: 'ignore', trust: false })
}

/** A formula inside text. */
function inlineFormula(tex: string, display: boolean): string {
  return refs.math === 'word' ? wordHtmlFormula(resolveReferences(tex, refs.labels), display) : mathml(tex, display)
}

/** A display formula with its equation numbers written in (neither MathML nor the clipboard has counters). */
function displayFormula(tex: string): string {
  if (refs.math === 'word') {
    const numbers = equationRows(tex)
      .filter((row) => row.auto || row.tag !== null)
      .map((row) => `(${row.auto ? ++refs.counter : row.tag})`)
    const equation = wordHtmlFormula(resolveReferences(tex, refs.labels), true)
    return `<p class=MsoNormal align=center style='text-align:center'>${equation}${numbers.length ? `<span>&emsp;${escapeHtml(numbers.join(' '))}</span>` : ''}</p>\n`
  }
  const filled = fillMathmlNumbers(mathml(tex, true), tex, refs.counter)
  refs.counter += filled.used
  return `<div class="math-block">${filled.mathml}</div>\n`
}

/** Display formulas of a token tree, in document order. */
export function displayFormulas(tokens: readonly Token[], out: string[] = []): string[] {
  for (const token of tokens) {
    if (token.type === 'blockMath') out.push(String((token as Tokens.Generic).text))
    const nested = token as { tokens?: Token[]; items?: { tokens?: Token[] }[] }
    if (nested.tokens) displayFormulas(nested.tokens, out)
    for (const item of nested.items ?? []) if (item.tokens) displayFormulas(item.tokens, out)
  }
  return out
}

/** `\eqref{key}` / `\ref{key}` in prose. */
const mathRef: TokenizerExtension & { renderer: (token: Tokens.Generic) => string } = {
  name: 'mathRef',
  level: 'inline',
  start: (src: string) => {
    const at = src.search(/\\(?:eqref|ref)\{/)
    return at < 0 ? undefined : at
  },
  tokenizer(src: string) {
    const ref = matchReference(src)
    return ref ? { type: 'mathRef', raw: src.slice(0, ref.length), kind: ref.kind, key: ref.key } : undefined
  },
  renderer: (token) =>
    `<span class="eqref">${escapeHtml(referenceText(token.kind as 'eqref' | 'ref', refs.labels.get(String(token.key))))}</span>`
}

// Same rules as the editor (lib/math-syntax): $…$, $$…$$, \(…\), \[…\] inline;
// $$ / \[ / \begin{env} blocks, which may follow a line of text directly.
const inlineMath: TokenizerExtension & { renderer: (token: Tokens.Generic) => string } = {
  name: 'inlineMath',
  level: 'inline',
  start: (src: string) => src.match(/(?<!\\)\$|\\[([]/)?.index,
  tokenizer(src: string) {
    const match = matchInlineMathIn(src, 0)
    if (!match) return undefined
    const raw = src.slice(0, match.end)
    return { type: 'inlineMath', raw, text: raw.slice(match.open, match.end - match.close), display: match.display }
  },
  renderer: (token) => inlineFormula(String(token.text), Boolean(token.display))
}

const blockMath: TokenizerExtension & { renderer: (token: Tokens.Generic) => string } = {
  name: 'blockMath',
  level: 'block',
  start: (src: string) => src.match(/^ {0,3}(?:\$\$|\\\[|\\begin\{)/m)?.index,
  tokenizer(src: string) {
    const lines = src.split('\n')
    const first = /^ {0,3}/.exec(lines[0])![0].length
    const open = mathBlockOpen(lines[0].slice(first))
    if (!open) return undefined
    let count = 1
    if (!open.closed) {
      const closes = blockCloser(open, lines[0].slice(first))
      while (count < lines.length && !closes(lines[count])) count++
      count = Math.min(count + 1, lines.length)
    }
    let raw = lines.slice(0, count).join('\n')
    const rest = src.slice(raw.length)
    raw += /^\n*/.exec(rest)![0]
    return { type: 'blockMath', raw, text: blockTex(lines.slice(0, count).join('\n').trim()) }
  },
  renderer: (token) => displayFormula(String(token.text))
}

/**
 * GFM splits table cells at every "|", even inside `$|x|$`. Formulas on
 * table rows are swapped for placeholders before parsing and drawn back in
 * afterwards. Fenced code is left untouched.
 */
export function protectTableMath(markdown: string): { text: string; restore: (html: string) => string } {
  const { text, formulas } = maskTableFormulas(markdown)
  if (!formulas.length) return { text: markdown, restore: (html) => html }
  const saved = formulas.map((f) => inlineFormula(f.tex, f.display))
  return { text, restore: (html) => html.replace(TABLE_FORMULA, (all, n: string) => saved[Number(n)] ?? all) }
}

/** Placeholder for a formula on a table row (see maskTableFormulas). */
export const TABLE_FORMULA = /XXPANGMATH(\d+)X/g

/** Formulas on table rows replaced by `XXPANGMATH<n>X`, so GFM does not split cells inside them. */
export function maskTableFormulas(markdown: string): { text: string; formulas: { tex: string; display: boolean }[] } {
  const formulas: { tex: string; display: boolean }[] = []
  let fence: string | null = null
  const lines = markdown.split('\n').map((line) => {
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1]
    if (marker && (fence === null || (marker[0] === fence[0] && marker.length >= fence.length))) {
      fence = fence === null ? marker : null
      return line
    }
    if (fence !== null || !line.includes('|')) return line
    const found = findInlineMath(line)
    if (!found.length) return line
    let out = ''
    let pos = 0
    for (const f of found) {
      out += line.slice(pos, f.from) + `XXPANGMATH${formulas.length}X`
      formulas.push({ tex: f.tex, display: f.display })
      pos = f.to
    }
    return out + line.slice(pos)
  })
  return { text: formulas.length ? lines.join('\n') : markdown, formulas }
}

/** A Markdown lexer with the app's syntax (formulas, references, wiki links, CJK bold). */
export function createLexer(): Marked {
  const marked = new Marked({ gfm: true, breaks: false })
  marked.use({ extensions: [cjkStrong, highlightMark, wikiLink, inlineMath, mathRef, blockMath] })
  return marked
}

/** file:// URL of a local file (images in exports). */
function fileUrl(path: string): string {
  const url = folderUrl(path)
  return url.endsWith('/') ? url.slice(0, -1) : url
}

export interface MarkdownToHtmlOptions {
  /** 'word': formulas as Word equations (the "copy for Word" clipboard). Default: MathML. */
  math?: 'mathml' | 'word'
  /** Equation labels of the whole document, when converting only part of it. */
  labels?: Map<string, LabelTarget>
  /** Automatic equation numbers used before this part. */
  numbersBefore?: number
}

export async function markdownToHtml(markdown: string, renderDiagram?: DiagramRenderer, options: MarkdownToHtmlOptions = {}): Promise<string> {
  const parsers = await loadLanguages(markdown)
  const diagrams: { kind: DiagramKind; code: string }[] = []
  const marked = new Marked({ gfm: true, breaks: false })
  marked.use({
    extensions: [cjkStrong, highlightMark, wikiLink, inlineMath, mathRef, blockMath],
    renderer: {
      // ![alt|320](path): Obsidian's width, as the editor shows it.
      image({ href, title, text }: Tokens.Image) {
        const { alt, width } = parseImageAlt(text)
        return `<img src="${escapeHtml(href)}" alt="${escapeHtml(alt)}"${title ? ` title="${escapeHtml(title)}"` : ''}${width ? ` width="${width}"` : ''}>`
      },
      code({ text, lang }: Tokens.Code) {
        const name = (lang ?? '').trim().split(/\s+/)[0]?.toLowerCase() ?? ''
        const kind = renderDiagram ? diagramKind(name) : null
        if (kind) {
          diagrams.push({ kind, code: text })
          return `<!--xxpang-diagram-${diagrams.length - 1}-->`
        }
        const label = name ? `<span class="code-label">${escapeHtml(name)}</span>` : ''
        return `<pre class="code">${label}<code>${highlightHtml(text, parsers.get(name))}</code></pre>\n`
      }
    }
  })
  // Number the equations first: a reference may come before its equation.
  refs = {
    labels: options.labels ?? indexEquations(displayFormulas(marked.lexer(markdown))).labels,
    counter: options.numbersBefore ?? 0,
    math: options.math ?? 'mathml'
  }
  const table = protectTableMath(markdown)
  const html = markShortCells(table.restore(marked.parse(table.text, { async: false }) as string))
  if (!renderDiagram || diagrams.length === 0) return html
  const drawn = await Promise.all(
    diagrams.map(async ({ kind, code }) => diagramHtml(kind, await renderDiagram(kind, code), code))
  )
  return html.replace(/<!--xxpang-diagram-(\d+)-->/g, (_, index: string) => drawn[Number(index)] ?? '')
}

function stylesheet(style: ExportStyle): string {
  const tokens = deriveTokens(style.theme)
  const vars = Object.entries(tokens)
    .map(([name, value]) => `${name}: ${value};`)
    .join('\n    ')
  const page = style.background ? 'var(--bg-primary)' : '#ffffff'
  const width = style.contentWidth
    ? `max-width: ${style.contentWidth}px; margin: 0 auto; padding: 40px 48px 64px;`
    : style.pagePaddingInches
      ? `margin: 0; padding: ${style.pagePaddingInches}in; -webkit-box-decoration-break: clone; box-decoration-break: clone;`
      : 'margin: 0; padding: 0;'
  return `
  :root {
    ${vars}
    color-scheme: ${style.theme.dark && style.background ? 'dark' : 'light'};
  }
  * { box-sizing: border-box; }
  html { background: ${page}; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body {
    ${width}
    font-family: ${style.fontFamily};
    font-size: ${style.fontSize}px;
    line-height: ${style.lineHeight};
    color: var(--text-primary);
    background: ${page};
    overflow-wrap: anywhere;
  }
  h1, h2, h3, h4, h5, h6 { color: var(--heading); font-weight: 700; line-height: 1.3; margin: 1.2em 0 0.5em; break-after: avoid; }
  /* xxpang's Markdown look, as in the editor (editor/live-preview.ts). */
  h1 { font-size: 1.8em; letter-spacing: -0.01em; margin-top: 0.4em; padding-bottom: 0.4em; background: linear-gradient(90deg, var(--accent), transparent) left bottom / 84px 3px no-repeat; }
  h2, h3 { position: relative; }
  h2 { font-size: 1.45em; }
  h2::before { content: ''; position: absolute; left: -12px; top: 0.2em; width: 4px; height: 0.9em; border-radius: 2px; background: linear-gradient(var(--accent), color-mix(in srgb, var(--accent) 45%, transparent)); }
  h3 { font-size: 1.22em; }
  h3::before { content: ''; position: absolute; left: -11px; top: calc(0.65em - 3px); width: 6px; height: 6px; border-radius: 50%; background: color-mix(in srgb, var(--accent) 75%, transparent); }
  h4 { font-size: 1.08em; }
  h5 { font-size: 1em; }
  h6 { font-size: 0.95em; }
  h1 { color: var(--heading-1, var(--heading)); } h2 { color: var(--heading-2, var(--heading)); } h3 { color: var(--heading-3, var(--heading)); }
  h4 { color: var(--heading-4, var(--heading)); } h5 { color: var(--heading-5, var(--heading)); } h6 { color: var(--heading-6, var(--heading)); }
  p { margin: 0.6em 0; }
  strong { color: var(--md-bold); }
  em { color: var(--md-italic); }
  del, s { color: var(--md-strike); }
  a { color: var(--link); text-decoration: underline; text-decoration-color: color-mix(in srgb, var(--link) 40%, transparent); text-underline-offset: 0.2em; }
  .wikilink { color: var(--link); }
  .math-block { margin: 1em 0; overflow-x: auto; text-align: center; }
  math { font-size: 1.1em; }
  code { font-family: ${style.codeFontFamily}; font-size: 0.88em; }
  :not(pre) > code { color: var(--md-code); background: var(--bg-inline-code); padding: 0.1em 0.32em; border-radius: 4px; box-shadow: inset 0 0 0 1px var(--inline-code-border, transparent); }
  pre.code { --code-edge: color-mix(in srgb, var(--accent) 14%, var(--border-primary)); position: relative; margin: 0.9em 0; padding: 12px 18px 14px; border: 1px solid var(--code-edge); border-radius: 10px; background: var(--bg-code); overflow-x: auto; line-height: 1.6; break-inside: avoid; }
  pre.code code { white-space: pre-wrap; color: var(--text-primary); }
  .code-label { display: flex; align-items: center; gap: 6px; margin: -12px -18px 10px; padding: 5px 18px; font-family: ${style.fontFamily}; font-size: 0.75em; font-weight: 600; letter-spacing: 0.03em; color: var(--text-secondary); background: color-mix(in srgb, var(--text-primary) 4%, var(--bg-code)); border-bottom: 1px solid var(--code-edge); }
  .code-label::before { content: ''; width: 7px; height: 7px; border-radius: 50%; background: var(--accent); }
  blockquote { position: relative; margin: 0.9em 0; padding: 0.6em 48px 0.6em 18px; border-left: 3px solid color-mix(in srgb, var(--accent) 60%, transparent); border-radius: 0 10px 10px 0; background: color-mix(in srgb, var(--accent) 6%, transparent); break-inside: avoid; }
  blockquote::after { content: '“'; position: absolute; top: -0.08em; right: 14px; font-family: Georgia, 'Times New Roman', serif; font-size: 3.2em; line-height: 1; color: color-mix(in srgb, var(--accent) 22%, transparent); }
  blockquote > :first-child { margin-top: 0; }
  blockquote > :last-child { margin-bottom: 0; }
  ul, ol { padding-left: 1.6em; margin: 0.5em 0; }
  li { margin: 0.15em 0; }
  ol > li::marker { color: var(--list-marker); font-weight: 700; }
  /* Bullets: a dot, a ring, then a small diamond, by depth. */
  ul { list-style: none; }
  ul > li { position: relative; }
  ul > li::before { content: ''; position: absolute; left: -0.95em; top: 0.62em; width: 0.36em; height: 0.36em; border-radius: 50%; background: var(--list-marker); }
  ul ul > li::before { width: 0.38em; height: 0.38em; box-sizing: border-box; background: none; border: 0.09em solid var(--list-marker); }
  ul ul ul > li::before { width: 0.3em; height: 0.3em; border: none; border-radius: 1px; transform: rotate(45deg); background: color-mix(in srgb, var(--list-marker) 70%, transparent); }
  li:has(> input[type=checkbox]) { list-style: none; margin-left: -1.4em; }
  li:has(> input[type=checkbox])::before { display: none; }
  li > input[type=checkbox] { accent-color: var(--checkbox); width: 1em; height: 1em; margin: 0 0.4em 0 0; vertical-align: -0.12em; }
  /* Rule: fades in from both sides, with an accent diamond at the center. */
  hr { position: relative; height: 1em; margin: 1.4em 0; border: none; background: linear-gradient(90deg, transparent, var(--hr) 22%, var(--hr) 78%, transparent) center / 100% 1px no-repeat; overflow: visible; }
  hr::after { content: ''; position: absolute; top: 50%; left: 50%; width: 7px; height: 7px; border-radius: 1.5px; background: var(--accent); box-shadow: 0 0 0 5px var(--bg-primary); transform: translate(-50%, -50%) rotate(45deg); }
  /* xxpang's table style, as in the editor (editor/tables.ts). */
  table { width: 100%; border-collapse: separate; border-spacing: 0; overflow-wrap: break-word; word-break: normal; margin: 0.9em 0; border: 1px solid color-mix(in srgb, var(--accent) 16%, var(--border-primary)); border-radius: 12px; overflow: hidden; font-size: 0.94em; line-height: 1.55; font-variant-numeric: tabular-nums; box-shadow: 0 1px 2px rgba(0, 0, 0, 0.04), 0 6px 18px -10px color-mix(in srgb, var(--accent) 45%, transparent); break-inside: auto; }
  th, td { padding: 8px 16px; text-align: left; vertical-align: top; }
  th { font-size: 0.88em; font-weight: 700; letter-spacing: 0.03em; color: var(--heading); background: linear-gradient(color-mix(in srgb, var(--accent) 13%, var(--bg-primary)), color-mix(in srgb, var(--accent) 7%, var(--bg-primary))); border-bottom: 2px solid color-mix(in srgb, var(--accent) 50%, transparent); }
  th + th { box-shadow: inset 1px 0 0 color-mix(in srgb, var(--accent) 18%, transparent); }
  td { border-bottom: 1px solid color-mix(in srgb, var(--border-primary) 65%, transparent); }
  td:first-child { font-weight: 500; color: var(--text-bright); }
  tr:last-child td { border-bottom: none; }
  tr { break-inside: avoid; }
  .cell-short { white-space: nowrap; }
  img { max-width: 100%; border-radius: 6px; }
  figure.diagram { margin: 0.8em 0; padding: 18px 16px; text-align: center; border: 1px solid var(--border-primary); border-radius: 10px; background: var(--bg-code); break-inside: avoid; overflow: hidden; }
  figure.diagram svg, figure.diagram img { max-width: 100%; height: auto; border-radius: 0; }
  ${codeTokenCss()}
  mark { background: var(--hl-yellow); color: inherit; border-radius: 3px; padding: 1px 0; -webkit-box-decoration-break: clone; box-decoration-break: clone; }
  mark.green { background: var(--hl-green); }
  mark.blue { background: var(--hl-blue); }
  mark.red { background: var(--hl-red); }
  /* Theme looks (theme/looks.ts), as in the editor. */
  ${tableStyleCss(style.tableStyle ?? 'card', 'export')}
  ${codeStyleCss(style.codeStyle ?? style.theme.codeStyle ?? 'card', 'export')}
  ${headingStyleCss(style.theme.headingStyle ?? 'accent', 'export')}
  ${style.theme.id === 'sakura-cream' ? sakuraCreamCss('export') : ''}
  ${style.theme.id === 'drafting' ? draftingCss('export') : ''}
`
}

/** Visible text of an HTML fragment (tags dropped, common entities decoded). */
function htmlText(html: string): string {
  return html
    .replace(/<[^>]*>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
}

const CELL = /<(th|td)((?:\s[^>]*)?)>([\s\S]*?)<\/\1>/g
const ROW = /<tr[\s\S]*?<\/tr>/g

/** Label cells (编号, I（Insightful）) stay on one line, as in the editor (lib/table-cells.ts). */
function markShortCells(html: string): string {
  return html.replace(/<table[\s\S]*?<\/table>/g, (table) => {
    const rows = (table.match(ROW) ?? []).map((row) => [...row.matchAll(CELL)].map((m) => htmlText(m[3])))
    const nowrap = nowrapCells(rows)
    let r = 0
    return table.replace(ROW, (row) => {
      const keep = nowrap[r++] ?? []
      let c = 0
      return row.replace(CELL, (whole, tag: string, attrs: string, inner: string) =>
        keep[c++] ? `<${tag}${attrs} class="cell-short">${inner}</${tag}>` : whole
      )
    })
  })
}

/** A complete HTML document. Scripts are disabled by its own CSP. */
export async function renderDocument(markdown: string, style: ExportStyle): Promise<string> {
  const body = await markdownToHtml(markdown, style.renderDiagram)
  const base = style.baseHref ? `<base href="${escapeHtml(style.baseHref)}">` : ''
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="script-src 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
${base}
<title>${escapeHtml(style.title)}</title>
<style>${stylesheet(style)}</style>
</head>
<body>
${body}
</body>
</html>
`
}

/** `file:///` URL of a folder, with a trailing slash, for <base href>. */
export function folderUrl(dir: string): string {
  const normalized = dir.replace(/\\/g, '/').replace(/\/?$/, '/')
  const encoded = normalized.split('/').map(encodeURIComponent).join('/').replace(/^([A-Za-z])%3A/, '$1:')
  return encoded.startsWith('/') ? `file://${encoded}` : `file:///${encoded}`
}
