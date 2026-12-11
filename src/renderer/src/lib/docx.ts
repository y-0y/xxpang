/**
 * Export to Word (.docx): the document as WordprocessingML, with formulas as
 * native, editable Word equations (lib/omml).
 *
 * - Headings use Word's Heading 1–6 styles (navigation pane, table of contents).
 * - Display formulas are centred; numbered ones (equation, align, \tag) sit in
 *   a borderless three-column table with the number on the right, as Chinese
 *   thesis templates do. \eqref / \ref become their numbers.
 * - Lists are real Word lists (numbering restarts per list), tables keep
 *   their header row and alignment, pictures are embedded at their size.
 *
 * Loading pictures and drawing diagrams is left to the caller (`assets`), so
 * this module needs no DOM and is tested in Node.
 */
import { strToU8, zipSync } from 'fflate'
import type { Token, TokenizerExtension, Tokens } from 'marked'
import { equationRows, indexEquations, referenceText, resolveReferences, type LabelTarget } from './equation-refs'
import { createLexer, displayFormulas, maskTableFormulas } from './export-html'
import { findHighlights, findUnderlines, type HighlightColor, type MarkStyle } from './highlight-mark'
import { isConvertible, texToOmml } from './omml'

export interface DocxImage {
  data: Uint8Array
  /** File type as stored in the package. */
  ext: 'png' | 'jpeg' | 'gif' | 'bmp'
  /** Natural size in pixels. */
  width: number
  height: number
}

export interface DocxAssets {
  /** A picture referenced by the document (as written in Markdown), or null to keep its alt text. */
  image(src: string): Promise<DocxImage | null>
  /** A Mermaid / PlantUML diagram as a picture, or null to keep the code. */
  diagram?(kind: string, code: string): Promise<DocxImage | null>
}

export interface DocxOptions {
  title: string
  assets: DocxAssets
}

// ── Page geometry (A4, 2.54 cm margins) ───────────────────────────────────

const PAGE = { width: 11906, height: 16838, margin: 1440 }
const TEXT_TWIPS = PAGE.width - 2 * PAGE.margin
/** EMU per pixel at 96 dpi, and the text width in EMU. */
const EMU_PER_PX = 9525
const TEXT_EMU = (TEXT_TWIPS / 1440) * 914400

const esc = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Marked keeps HTML entities typed in Markdown (&amp;, &lt;) as text. */
function decodeEntities(text: string): string {
  return text.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_m, e: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ' })[e] ?? _m)
}

/** A soft line break inside a paragraph: nothing between Chinese characters, a space otherwise. */
function joinLines(text: string): string {
  return text.replace(/([　-鿿＀-￯])\n([　-鿿＀-￯])/g, '$1$2').replace(/\n/g, ' ')
}

interface Format {
  bold?: boolean
  italic?: boolean
  strike?: boolean
  code?: boolean
  link?: boolean
  highlight?: HighlightColor
  underline?: boolean
}

/** Run properties, in the order the schema requires. */
function runProps(f: Format): string {
  const props = [
    f.link ? '<w:rStyle w:val="Hyperlink"/>' : '',
    f.code ? '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/>' : '',
    f.bold ? '<w:b/><w:bCs/>' : '',
    f.italic ? '<w:i/><w:iCs/>' : '',
    f.strike ? '<w:strike/>' : '',
    f.code ? '<w:sz w:val="21"/><w:szCs w:val="21"/>' : '',
    f.highlight ? `<w:highlight w:val="${f.highlight}"/>` : '',
    f.underline ? '<w:u w:val="single"/>' : '',
    f.code && !f.highlight ? '<w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/>' : ''
  ].join('')
  return props ? `<w:rPr>${props}</w:rPr>` : ''
}

function textRun(text: string, f: Format = {}): string {
  if (!text) return ''
  return `<w:r>${runProps(f)}<w:t xml:space="preserve">${esc(text)}</w:t></w:r>`
}

/** A formula inside text; an invalid one stays as red TeX. */
function inlineMath(tex: string): string {
  if (!isConvertible(tex)) return `<w:r><w:rPr><w:color w:val="C00000"/></w:rPr><w:t xml:space="preserve">${esc(tex)}</w:t></w:r>`
  return texToOmml(tex, false)
}

/** Treat the app's HTML marks as inline formatting, including nested Markdown. */
const wordHtmlMark: TokenizerExtension = {
  name: 'wordHtmlMark',
  level: 'inline',
  start: (src) => /<(?:mark[\s>]|u>)/i.exec(src)?.index,
  tokenizer(src) {
    const opener = /^<(mark[\s>]|u>)/i.exec(src)
    if (!opener) return
    const find = opener[1].toLowerCase() === 'u>' ? findUnderlines : findHighlights
    const span = find(src.split('\n', 1)[0]).find((mark) => mark.from === 0)
    if (!span) return
    return {
      type: 'wordHtmlMark',
      raw: src.slice(0, span.to),
      style: span.style,
      tokens: this.lexer.inlineTokens(src.slice(span.innerFrom, span.innerTo))
    }
  }
}

class DocxBuilder {
  private rels: { id: string; type: string; target: string; external?: boolean }[] = []
  private media: { name: string; data: Uint8Array }[] = []
  private drawings = 0
  private numbering: { numId: number; abstract: 0 | 1; start: number }[] = [{ numId: 1, abstract: 0, start: 1 }]
  private equationCounter = 0
  private labels = new Map<string, LabelTarget>()
  private tableFormulas: { tex: string; display: boolean }[] = []

  constructor(private readonly assets: DocxAssets) {}

  private rel(type: string, target: string, external = false): string {
    const id = `rId${this.rels.length + 10}`
    this.rels.push({ id, type, target, external })
    return id
  }

  // ── Inline content ──────────────────────────────────────────────────────

  private async inline(tokens: readonly Token[] | undefined, f: Format = {}): Promise<string> {
    let out = ''
    for (const token of tokens ?? []) out += await this.inlineToken(token, f)
    return out
  }

  private textWithFormulas(text: string, f: Format): string {
    // Formulas in table cells were swapped for placeholders before parsing.
    return joinLines(decodeEntities(text))
      .split(/(XXPANGMATH\d+X)/)
      .map((part) => {
        const m = /^XXPANGMATH(\d+)X$/.exec(part)
        const formula = m ? this.tableFormulas[Number(m[1])] : undefined
        return formula ? inlineMath(resolveReferences(formula.tex, this.labels)) : textRun(part, f)
      })
      .join('')
  }

  private async inlineToken(token: Token, f: Format): Promise<string> {
    const t = token as Tokens.Generic
    switch (token.type) {
      case 'text':
        return t.tokens?.length ? this.inline(t.tokens, f) : this.textWithFormulas(String(t.text), f)
      case 'escape':
        return textRun(String(t.text), f)
      case 'strong':
        return this.inline(t.tokens, { ...f, bold: true })
      case 'em':
        return this.inline(t.tokens, { ...f, italic: true })
      case 'del':
        return this.inline(t.tokens, { ...f, strike: true })
      case 'highlightMark':
        return this.inline(t.tokens, { ...f, highlight: 'yellow' })
      case 'wordHtmlMark': {
        const style = t.style as MarkStyle
        return this.inline(t.tokens, style === 'underline' ? { ...f, underline: true } : { ...f, highlight: style })
      }
      case 'codespan':
        return textRun(decodeEntities(String(t.text)), { ...f, code: true })
      case 'br':
        return '<w:r><w:br/></w:r>'
      case 'link': {
        const href = String(t.href ?? '')
        const inner = await this.inline(t.tokens, { ...f, link: true })
        if (!/^(https?:|mailto:)/i.test(href)) return inner
        return `<w:hyperlink r:id="${this.rel('http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink', href, true)}">${inner}</w:hyperlink>`
      }
      case 'image': {
        const { alt, width } = imageAlt(String(t.text ?? ''))
        const picture = await this.assets.image(String(t.href ?? '')).catch(() => null)
        return picture ? this.drawing(picture, width, alt) : textRun(`[图片：${alt || t.href}]`, { ...f, italic: true })
      }
      case 'wikiLink': {
        if (t.image) {
          const picture = await this.assets.image(String(t.image)).catch(() => null)
          if (picture) return this.drawing(picture, typeof t.width === 'number' ? t.width : null, String(t.text))
        }
        return textRun(String(t.text), f)
      }
      case 'inlineMath':
        return inlineMath(resolveReferences(String(t.text), this.labels))
      case 'mathRef':
        return textRun(referenceText(t.kind as 'eqref' | 'ref', this.labels.get(String(t.key))), f)
      case 'html':
        return textRun(String(t.text).replace(/<[^>]*>/g, ''), f)
      default:
        return t.tokens?.length ? this.inline(t.tokens, f) : textRun(decodeEntities(String(t.text ?? '')), f)
    }
  }

  /** An inline picture, scaled to fit the text width. */
  private drawing(image: DocxImage, widthPx: number | null, alt: string): string {
    const name = `image${this.media.length + 1}.${image.ext}`
    this.media.push({ name, data: image.data })
    const id = this.rel('http://schemas.openxmlformats.org/officeDocument/2006/relationships/image', `media/${name}`)
    const ratio = image.height / Math.max(1, image.width)
    let cx = (widthPx ?? image.width) * EMU_PER_PX
    if (cx > TEXT_EMU) cx = TEXT_EMU
    const cy = Math.round(cx * ratio)
    cx = Math.round(cx)
    const n = ++this.drawings
    return (
      `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/>` +
      `<wp:docPr id="${n}" name="Picture ${n}" descr="${esc(alt)}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>` +
      `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic>` +
      `<pic:nvPicPr><pic:cNvPr id="${n}" name="${esc(name)}"/><pic:cNvPicPr/></pic:nvPicPr>` +
      `<pic:blipFill><a:blip r:embed="${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
      `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>` +
      `</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`
    )
  }

  // ── Blocks ──────────────────────────────────────────────────────────────

  async blocks(tokens: readonly Token[], ctx: BlockContext = {}): Promise<string> {
    let out = ''
    for (const token of tokens) out += await this.block(token, ctx)
    return out
  }

  private paragraph(content: string, ctx: BlockContext, extra = ''): string {
    const props = [ctx.quote ? '<w:pStyle w:val="Quote"/>' : '', ctx.numPr ?? '', ctx.indent ? `<w:ind w:left="${ctx.indent}"/>` : '', extra].join('')
    return `<w:p>${props ? `<w:pPr>${props}</w:pPr>` : ''}${content}</w:p>`
  }

  private async block(token: Token, ctx: BlockContext): Promise<string> {
    const t = token as Tokens.Generic
    switch (token.type) {
      case 'space':
      case 'def':
        return ''
      case 'heading':
        return `<w:p><w:pPr><w:pStyle w:val="Heading${Math.min(6, Number(t.depth))}"/></w:pPr>${await this.inline(t.tokens)}</w:p>`
      case 'paragraph': {
        const onlyImage = (t.tokens ?? []).filter((x: Token) => !(x.type === 'text' && !String((x as Tokens.Text).text).trim())).length === 1 && /image|wikiLink/.test(t.tokens?.[0]?.type ?? '')
        return this.paragraph(await this.inline(t.tokens), ctx, onlyImage && !ctx.numPr ? '<w:jc w:val="center"/>' : '')
      }
      case 'text':
        return this.paragraph(t.tokens?.length ? await this.inline(t.tokens) : this.textWithFormulas(String(t.text), {}), ctx)
      case 'blockMath':
        return this.displayMath(String(t.text), ctx)
      case 'code':
        return this.codeBlock(String(t.text), String(t.lang ?? ''), ctx)
      case 'blockquote':
        return this.blocks(t.tokens ?? [], { ...ctx, quote: true })
      case 'list':
        return this.list(t as Tokens.List, ctx)
      case 'table':
        return this.table(t as Tokens.Table)
      case 'hr':
        return '<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="A6A6A6"/></w:pBdr></w:pPr></w:p>'
      case 'html':
        return String(t.text).trim() ? this.paragraph(textRun(String(t.text).replace(/<[^>]*>/g, '').trim()), ctx) : ''
      default:
        return t.tokens ? this.paragraph(await this.inline(t.tokens), ctx) : ''
    }
  }

  private displayMath(tex: string, ctx: BlockContext): string {
    const resolved = resolveReferences(tex, this.labels)
    if (!isConvertible(resolved)) {
      return this.paragraph(`<w:r><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/><w:color w:val="C00000"/></w:rPr><w:t xml:space="preserve">${esc(tex)}</w:t></w:r>`, ctx, '<w:jc w:val="center"/>')
    }
    const equation = `<m:oMathPara>${texToOmml(resolved, true)}</m:oMathPara>`
    const numbers = equationRows(tex)
      .filter((row) => row.auto || row.tag !== null)
      .map((row) => `(${row.auto ? ++this.equationCounter : row.tag})`)
    if (!numbers.length) return this.paragraph(equation, ctx, '<w:jc w:val="center"/>')
    // Number on the right: a borderless three-column table (formula centred).
    const side = 1000
    const cell = (width: number, content: string, jc: string) =>
      `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/><w:vAlign w:val="center"/></w:tcPr><w:p><w:pPr><w:spacing w:before="0" w:after="0"/><w:jc w:val="${jc}"/></w:pPr>${content}</w:p></w:tc>`
    return (
      `<w:tbl><w:tblPr><w:tblW w:w="${TEXT_TWIPS}" w:type="dxa"/><w:tblLayout w:type="fixed"/>` +
      `<w:tblBorders><w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="nil"/><w:right w:val="nil"/><w:insideH w:val="nil"/><w:insideV w:val="nil"/></w:tblBorders>` +
      `<w:tblCellMar><w:left w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tblCellMar></w:tblPr>` +
      `<w:tblGrid><w:gridCol w:w="${side}"/><w:gridCol w:w="${TEXT_TWIPS - 2 * side}"/><w:gridCol w:w="${side}"/></w:tblGrid><w:tr>` +
      cell(side, '', 'left') +
      cell(TEXT_TWIPS - 2 * side, equation, 'center') +
      cell(side, textRun(numbers.join(' ')), 'right') +
      // Word merges tables that touch; a hairline paragraph keeps the next one apart.
      `</w:tr></w:tbl><w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="40" w:lineRule="exact"/><w:rPr><w:sz w:val="2"/></w:rPr></w:pPr></w:p>`
    )
  }

  private async codeBlock(code: string, lang: string, ctx: BlockContext): Promise<string> {
    const kind = lang.trim().split(/\s+/)[0]?.toLowerCase() ?? ''
    if (this.assets.diagram && /^(mermaid|plantuml|puml)$/.test(kind)) {
      const picture = await this.assets.diagram(kind, code).catch(() => null)
      if (picture) return this.paragraph(this.drawing(picture, null, kind), ctx, '<w:jc w:val="center"/>')
    }
    // One paragraph per line in the Code style (inside lists: indented with the item).
    const indent = ctx.indent ?? (ctx.listLevel !== undefined ? 420 * (ctx.listLevel + 1) : 0)
    const ind = indent ? `<w:ind w:left="${indent + 200}"/>` : ''
    const lines = code.split('\n')
    // The last line keeps a gap below, so neighbouring code blocks stay apart.
    return lines
      .map((line, i) => {
        const spacing = i === lines.length - 1 ? '<w:spacing w:after="200"/>' : ''
        return `<w:p><w:pPr><w:pStyle w:val="Code"/>${spacing}${ind}</w:pPr>${textRun(line)}</w:p>`
      })
      .join('')
  }

  private async list(list: Tokens.List, ctx: BlockContext): Promise<string> {
    const level = ctx.listLevel === undefined ? 0 : ctx.listLevel + 1
    let numId = 1
    if (list.ordered) {
      numId = this.numbering.length + 1
      this.numbering.push({ numId, abstract: 1, start: typeof list.start === 'number' ? list.start : 1 })
    }
    let out = ''
    for (const item of list.items) {
      const numPr = `<w:numPr><w:ilvl w:val="${Math.min(8, level)}"/><w:numId w:val="${numId}"/></w:numPr>`
      const continuation = 420 * (level + 1)
      let first = true
      for (const child of item.tokens) {
        // Marked marks task items with a checkbox token; the box is drawn below.
        if (child.type === 'checkbox') continue
        if (child.type === 'list') {
          out += await this.list(child as Tokens.List, { ...ctx, listLevel: level, numPr: undefined, indent: undefined })
          continue
        }
        // Task box in front of the item's first paragraph.
        let box = ''
        if (first && item.task) box = textRun(item.checked ? '☑ ' : '☐ ')
        const inner = await this.block(child, first ? { ...ctx, numPr, indent: undefined } : { ...ctx, numPr: undefined, indent: continuation })
        out += box ? inner.replace(/(<w:p>(?:<w:pPr>.*?<\/w:pPr>)?)/, `$1${box}`) : inner
        if (child.type !== 'space') first = false
      }
    }
    return out
  }

  private async table(table: Tokens.Table): Promise<string> {
    const columns = table.header.length
    const width = Math.floor(TEXT_TWIPS / Math.max(1, columns))
    const jc = (i: number) => (table.align[i] === 'center' ? 'center' : table.align[i] === 'right' ? 'right' : 'left')
    const row = async (cells: Tokens.TableCell[], header: boolean) => {
      let out = `<w:tr>${header ? '<w:trPr><w:tblHeader/></w:trPr>' : ''}`
      for (let i = 0; i < columns; i++) {
        const content = cells[i] ? await this.inline(cells[i].tokens, header ? { bold: true } : {}) : ''
        out += `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/>${header ? '<w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/>' : ''}</w:tcPr><w:p><w:pPr><w:spacing w:before="40" w:after="40"/><w:jc w:val="${jc(i)}"/></w:pPr>${content}</w:p></w:tc>`
      }
      return `${out}</w:tr>`
    }
    let body = await row(table.header, true)
    for (const cells of table.rows) body += await row(cells, false)
    return `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="${TEXT_TWIPS}" w:type="dxa"/><w:jc w:val="center"/></w:tblPr><w:tblGrid>${Array.from({ length: columns }, () => `<w:gridCol w:w="${width}"/>`).join('')}</w:tblGrid>${body}</w:tbl><w:p/>`
  }

  // ── The package ─────────────────────────────────────────────────────────

  async build(markdown: string, title: string): Promise<Uint8Array> {
    const lexer = createLexer()
    lexer.use({ extensions: [wordHtmlMark] })
    // Number equations first: a reference may come before its equation.
    this.labels = indexEquations(displayFormulas(lexer.lexer(markdown))).labels
    const masked = maskTableFormulas(markdown)
    this.tableFormulas = masked.formulas
    const body = await this.blocks(lexer.lexer(masked.text))
    const files: Record<string, Uint8Array> = {
      '[Content_Types].xml': strToU8(contentTypes()),
      '_rels/.rels': strToU8(ROOT_RELS),
      'docProps/core.xml': strToU8(coreProps(title)),
      'word/document.xml': strToU8(documentXml(body)),
      'word/styles.xml': strToU8(STYLES),
      'word/settings.xml': strToU8(SETTINGS),
      'word/numbering.xml': strToU8(numberingXml(this.numbering)),
      'word/_rels/document.xml.rels': strToU8(documentRels(this.rels))
    }
    for (const m of this.media) files[`word/media/${m.name}`] = m.data
    return zipSync(files, { level: 6 })
  }
}

interface BlockContext {
  quote?: boolean
  listLevel?: number
  numPr?: string
  indent?: number
}

/** "说明|300" → alt "说明", width 300 (the app's image size syntax). */
function imageAlt(alt: string): { alt: string; width: number | null } {
  const m = /^(.*?)\|(\d{1,4})$/.exec(alt)
  return m ? { alt: m[1], width: Number(m[2]) } : { alt, width: null }
}

export async function markdownToDocx(markdown: string, options: DocxOptions): Promise<Uint8Array> {
  return new DocxBuilder(options.assets).build(markdown, options.title)
}

// ── Package parts ──────────────────────────────────────────────────────────

const NS = {
  w: 'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
  r: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
  m: 'http://schemas.openxmlformats.org/officeDocument/2006/math',
  wp: 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing',
  a: 'http://schemas.openxmlformats.org/drawingml/2006/main',
  pic: 'http://schemas.openxmlformats.org/drawingml/2006/picture'
}
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'

function contentTypes(): string {
  return (
    `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/>' +
    '<Default Extension="gif" ContentType="image/gif"/><Default Extension="bmp" ContentType="image/bmp"/>' +
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
    '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
    '<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>' +
    '<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>' +
    '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
    '</Types>'
  )
}

const ROOT_RELS =
  `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
  '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
  '</Relationships>'

function coreProps(title: string): string {
  const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z')
  return (
    `${XML}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ` +
    'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
    `<dc:title>${esc(title)}</dc:title><dc:creator>xxpang</dc:creator>` +
    `<dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified>` +
    '</cp:coreProperties>'
  )
}

function documentRels(rels: { id: string; type: string; target: string; external?: boolean }[]): string {
  const fixed = [
    { id: 'rId1', type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles', target: 'styles.xml' },
    { id: 'rId2', type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings', target: 'settings.xml' },
    { id: 'rId3', type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering', target: 'numbering.xml' }
  ]
  return (
    `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    [...fixed, ...rels]
      .map((r) => `<Relationship Id="${r.id}" Type="${r.type}" Target="${esc(r.target)}"${'external' in r && r.external ? ' TargetMode="External"' : ''}/>`)
      .join('') +
    '</Relationships>'
  )
}

function documentXml(body: string): string {
  const ns = Object.entries(NS)
    .map(([k, v]) => `xmlns:${k}="${v}"`)
    .join(' ')
  return (
    `${XML}<w:document ${ns}><w:body>${body}` +
    `<w:sectPr><w:pgSz w:w="${PAGE.width}" w:h="${PAGE.height}"/>` +
    `<w:pgMar w:top="${PAGE.margin}" w:right="${PAGE.margin}" w:bottom="${PAGE.margin}" w:left="${PAGE.margin}" w:header="851" w:footer="992" w:gutter="0"/>` +
    '</w:sectPr></w:body></w:document>'
  )
}

/** Thesis-like defaults: 宋体 / Times New Roman 12 pt, 1.5 line spacing; headings in 黑体. */
const STYLES = (() => {
  const heading = (n: number, size: number) =>
    `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="9"/><w:qFormat/>` +
    `<w:pPr><w:keepNext/><w:keepLines/><w:spacing w:before="${n <= 2 ? 360 : 240}" w:after="${n <= 2 ? 240 : 120}"/><w:outlineLvl w:val="${n - 1}"/></w:pPr>` +
    `<w:rPr><w:rFonts w:eastAsia="黑体"/><w:b/><w:bCs/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr></w:style>`
  return (
    `${XML}<w:styles xmlns:w="${NS.w}">` +
    '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="宋体" w:cs="Times New Roman"/>' +
    '<w:sz w:val="24"/><w:szCs w:val="24"/><w:lang w:val="en-US" w:eastAsia="zh-CN"/></w:rPr></w:rPrDefault>' +
    '<w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="360" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
    heading(1, 32) + heading(2, 30) + heading(3, 28) + heading(4, 26) + heading(5, 24) + heading(6, 24) +
    '<w:style w:type="paragraph" w:customStyle="1" w:styleId="Code"><w:name w:val="Code"/><w:basedOn w:val="Normal"/>' +
    '<w:pPr><w:shd w:val="clear" w:color="auto" w:fill="F4F4F4"/><w:spacing w:after="0" w:line="260" w:lineRule="auto"/><w:ind w:left="200" w:right="200"/></w:pPr>' +
    '<w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:qFormat/>' +
    '<w:pPr><w:pBdr><w:left w:val="single" w:sz="18" w:space="8" w:color="BFBFBF"/></w:pBdr><w:ind w:left="420"/></w:pPr><w:rPr><w:color w:val="595959"/></w:rPr></w:style>' +
    '<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr></w:style>' +
    '<w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:tblPr><w:tblBorders>' +
    ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((side) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="808080"/>`).join('') +
    '</w:tblBorders><w:tblCellMar><w:left w:w="108" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>' +
    '</w:styles>'
  )
})()

const SETTINGS =
  `${XML}<w:settings xmlns:w="${NS.w}" xmlns:m="${NS.m}">` +
  '<m:mathPr><m:mathFont m:val="Cambria Math"/><m:brkBin m:val="before"/><m:smallFrac m:val="0"/><m:dispDef/>' +
  '<m:lMargin m:val="0"/><m:rMargin m:val="0"/><m:defJc m:val="centerGroup"/><m:wrapIndent m:val="1440"/><m:intLim m:val="subSup"/><m:naryLim m:val="undOvr"/></m:mathPr>' +
  '<w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat>' +
  '</w:settings>'

function numberingXml(nums: { numId: number; abstract: 0 | 1; start: number }[]): string {
  const bullets = ['•', '◦', '▪']
  const ordered = ['decimal', 'lowerLetter', 'lowerRoman']
  const level = (i: number, fmt: string, text: string, font = '') =>
    `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${fmt}"/><w:lvlText w:val="${text}"/><w:lvlJc w:val="left"/>` +
    `<w:pPr><w:ind w:left="${420 * (i + 1)}" w:hanging="420"/></w:pPr>${font}</w:lvl>`
  const bulletLevels = Array.from({ length: 9 }, (_, i) => level(i, 'bullet', bullets[i % 3], '<w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/></w:rPr>')).join('')
  const orderedLevels = Array.from({ length: 9 }, (_, i) => level(i, ordered[i % 3], `%${i + 1}.`)).join('')
  return (
    `${XML}<w:numbering xmlns:w="${NS.w}">` +
    `<w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>${bulletLevels}</w:abstractNum>` +
    `<w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>${orderedLevels}</w:abstractNum>` +
    nums
      .map(
        (n) =>
          `<w:num w:numId="${n.numId}"><w:abstractNumId w:val="${n.abstract}"/>` +
          (n.abstract === 1 ? `<w:lvlOverride w:ilvl="0"><w:startOverride w:val="${n.start}"/></w:lvlOverride>` : '') +
          '</w:num>'
      )
      .join('') +
    '</w:numbering>'
  )
}
