/**
 * Formulas as Office Math (OMML), the native equation format of Word.
 *
 * TeX → MathML (KaTeX) → OMML, converted here for the elements KaTeX
 * produces: identifiers keep their style (variables italic; function names,
 * \mathrm and numbers upright; \boldsymbol bold), \mathbb / \mathcal /
 * \mathfrak become their Unicode letters, \left( … \right), matrices and
 * cases get stretchy delimiters, ∑ ∫ ∏ with limits become n-ary operators,
 * and \hat, \bar, \vec, \overline, \underbrace become accents and bars.
 *
 * Two flavours: the .docx one (`texToOmml`), and Word's HTML clipboard
 * flavour (`wordHtmlFormula`), which is what Word itself copies.
 */
import katex from 'katex'

// ── A minimal XML tree for KaTeX's (well-formed) MathML ─────────────────────

interface El {
  name: string
  attrs: Record<string, string>
  children: Node[]
}
type Node = El | string

function parseXml(xml: string): Node[] {
  const root: El = { name: '#root', attrs: {}, children: [] }
  const stack = [root]
  const token = /<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*"[^"]*")*)\s*(\/?)>|([^<]+)/g
  for (let m = token.exec(xml); m; m = token.exec(xml)) {
    const top = stack[stack.length - 1]
    if (m[5] !== undefined) {
      top.children.push(decode(m[5]))
      continue
    }
    const [, closing, name, rawAttrs, selfClosing] = m
    if (closing) {
      if (stack.length > 1) stack.pop()
      continue
    }
    const attrs: Record<string, string> = {}
    for (const a of rawAttrs.matchAll(/([\w:.-]+)\s*=\s*"([^"]*)"/g)) attrs[a[1]] = decode(a[2])
    const el: El = { name, attrs, children: [] }
    top.children.push(el)
    if (!selfClosing) stack.push(el)
  }
  return root.children
}

function decode(text: string): string {
  return text.replace(/&(lt|gt|amp|quot|apos|#x?[0-9a-fA-F]+);/g, (all, e: string) => {
    if (e === 'lt') return '<'
    if (e === 'gt') return '>'
    if (e === 'amp') return '&'
    if (e === 'quot') return '"'
    if (e === 'apos') return "'"
    const code = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
    return Number.isFinite(code) ? String.fromCodePoint(code) : all
  })
}

const esc = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const elements = (nodes: Node[]) => nodes.filter((n): n is El => typeof n !== 'string')
const textOf = (node: Node): string => (typeof node === 'string' ? node : node.children.map(textOf).join(''))

// ── Letters in special alphabets ───────────────────────────────────────────

const LETTER_EXCEPTIONS: Record<string, Record<string, string>> = {
  'double-struck': { C: 'ℂ', H: 'ℍ', N: 'ℕ', P: 'ℙ', Q: 'ℚ', R: 'ℝ', Z: 'ℤ' },
  script: { B: 'ℬ', E: 'ℰ', F: 'ℱ', H: 'ℋ', I: 'ℐ', L: 'ℒ', M: 'ℳ', R: 'ℛ', e: 'ℯ', g: 'ℊ', o: 'ℴ' },
  fraktur: { C: 'ℭ', H: 'ℌ', I: 'ℑ', R: 'ℜ', Z: 'ℨ' }
}
const ALPHABET_START: Record<string, number> = { 'double-struck': 0x1d538, script: 0x1d49c, fraktur: 0x1d504, 'sans-serif': 0x1d5a0, monospace: 0x1d670 }

/** "R" in \mathbb → "ℝ"; other text unchanged. */
function styledLetters(text: string, variant: string): string {
  const start = ALPHABET_START[variant]
  if (start === undefined) return text
  return Array.from(text)
    .map((c) => {
      const exception = LETTER_EXCEPTIONS[variant]?.[c]
      if (exception) return exception
      if (c >= 'A' && c <= 'Z') return String.fromCodePoint(start + c.charCodeAt(0) - 65)
      if (c >= 'a' && c <= 'z') return String.fromCodePoint(start + 26 + c.charCodeAt(0) - 97)
      if (variant === 'double-struck' && c >= '0' && c <= '9') return String.fromCodePoint(0x1d7d8 + c.charCodeAt(0) - 48)
      return c
    })
    .join('')
}

// ── MathML → OMML ──────────────────────────────────────────────────────────

/** Large operators that take limits (n-ary in OMML). */
const NARY = new Set(['∑', '∏', '∐', '∫', '∬', '∭', '∮', '∯', '∰', '⋃', '⋂', '⨁', '⨂', '⨀', '⋁', '⋀', '⨄'])
/** Accent characters → OMML combining accents. */
const ACCENTS: Record<string, string> = {
  '^': '̂', ˆ: '̂', '̂': '̂',
  '~': '̃', '˜': '̃', '̃': '̃',
  ˉ: '̅', '¯': '̅', '‾': '̅', '̄': '̅', '̅': '̅',
  '→': '⃗', '⃗': '⃗',
  '˙': '̇', '̇': '̇',
  '¨': '̈', '̈': '̈',
  'ˇ': '̌', '˘': '̆', '´': '́', '`': '̀'
}

type Style = 'italic' | 'plain' | 'bold' | 'bold-italic' | 'text'

function run(text: string, style: Style): string {
  if (!text) return ''
  const props =
    style === 'plain' ? '<m:rPr><m:sty m:val="p"/></m:rPr>'
    : style === 'bold' ? '<m:rPr><m:sty m:val="b"/></m:rPr>'
    : style === 'bold-italic' ? '<m:rPr><m:sty m:val="bi"/></m:rPr>'
    : style === 'text' ? '<m:rPr><m:nor/></m:rPr>'
    : ''
  return `<m:r>${props}<m:t xml:space="preserve">${esc(text)}</m:t></m:r>`
}

/** A token element (mi, mn, mo, mtext) as a run, styled as KaTeX draws it. */
function tokenRun(el: El): string {
  // U+2061 (function application) is invisible; drop it. KaTeX writes |x|
  // and \|x\| with "divides" and "parallel to", which Word spaces like
  // relations; the plain bars draw as written.
  const raw = textOf(el)
  // Invisible operators (U+2061–U+2064) draw as placeholder boxes in Word.
  let text = raw.replace(/[⁡-⁤]/g, '').replace(/∣/g, '|').replace(/∥/g, '‖')
  const variant = el.attrs.mathvariant
  if (variant && ALPHABET_START[variant] !== undefined) return run(styledLetters(text, variant), 'plain')
  if (el.name === 'mtext') {
    // Spacing (\, \quad) stays as space; \! (a negative space, written with U+2063) is dropped.
    if (!text.trim()) return raw.includes('⁣') ? '' : run(text.replace(/ /g, ' '), 'plain')
    return run(text.replace(/ /g, ' '), 'text')
  }
  if (variant === 'bold') return run(text, 'bold')
  if (variant === 'bold-italic') return run(text, 'bold-italic')
  if (variant === 'normal') return run(text, 'plain')
  if (el.name === 'mi') return run(text, Array.from(text).length > 1 ? 'plain' : 'italic')
  if (el.name === 'mo' && el.attrs.fence === 'true') text = text.trim()
  return run(text, el.name === 'mn' ? 'plain' : 'italic')
}

function spaceRun(el: El): string {
  const em = parseFloat(el.attrs.width ?? '0')
  if (!(em > 0)) return ''
  return run(em >= 1.5 ? '  ' : em >= 0.9 ? ' ' : em >= 0.4 ? ' ' : ' ', 'plain')
}

const isFence = (n: Node | undefined): n is El => typeof n !== 'string' && n?.name === 'mo' && n.attrs.fence === 'true'

/** Content of an OMML argument (m:e, m:sub, …): never empty, Word shows a box for that. */
const arg = (tag: string, inner: string) => `<m:${tag}>${inner || run('​', 'plain')}</m:${tag}>`

function naryOperator(el: El): El | null {
  const core = el.name === 'mo' ? el : el.name === 'mrow' && el.children.length === 1 ? elements(el.children)[0] : null
  return core && core.name === 'mo' && NARY.has(textOf(core).trim()) ? core : null
}

/** A row of nodes; n-ary operators take the rest of the row as their body. */
function convertRow(nodes: Node[]): string {
  const els = elements(nodes)
  let out = ''
  for (let i = 0; i < els.length; i++) {
    const el = els[i]
    const scripted = ['msubsup', 'munderover', 'msub', 'munder', 'msup', 'mover'].includes(el.name)
    const base = scripted ? elements(el.children)[0] : el
    const op = base ? naryOperator(base) : null
    if (op) {
      const parts = elements(el.children)
      const lower = el.name === 'msubsup' || el.name === 'munderover' || el.name === 'msub' || el.name === 'munder' ? parts[1] : undefined
      const upper = el.name === 'msubsup' || el.name === 'munderover' ? parts[2] : el.name === 'msup' || el.name === 'mover' ? parts[1] : undefined
      const under = el.name.startsWith('mu') || el.name.startsWith('mo')
      const body = convertRow(els.slice(i + 1))
      const pr = [
        `<m:chr m:val="${esc(textOf(op).trim())}"/>`,
        `<m:limLoc m:val="${under && el !== base ? 'undOvr' : 'subSup'}"/>`,
        lower ? '' : '<m:subHide m:val="on"/>',
        upper ? '' : '<m:supHide m:val="on"/>'
      ].join('')
      out += `<m:nary><m:naryPr>${pr}</m:naryPr>${arg('sub', lower ? convert(lower) : '')}${arg('sup', upper ? convert(upper) : '')}${arg('e', body)}</m:nary>`
      break
    }
    out += convert(el)
  }
  return out
}

/** A row that starts (and usually ends) with fences: a stretchy delimiter. */
function delimiter(children: Node[]): string | null {
  const els = elements(children)
  if (els.length < 2 || !isFence(els[0])) return null
  const closing = isFence(els[els.length - 1]) ? els[els.length - 1] : null
  const inner = els.slice(1, closing ? -1 : undefined)
  // \left( a \middle| b \right): a fence inside the row separates the parts.
  const parts: El[][] = [[]]
  let separator = ''
  for (const el of inner) {
    if (isFence(el)) {
      separator = textOf(el).trim()
      parts.push([])
    } else parts[parts.length - 1].push(el)
  }
  const pr = `<m:begChr m:val="${esc(textOf(els[0]).trim())}"/>${separator ? `<m:sepChr m:val="${esc(separator)}"/>` : ''}<m:endChr m:val="${esc(closing ? textOf(closing).trim() : '')}"/>`
  return `<m:d><m:dPr>${pr}</m:dPr>${parts.map((p) => arg('e', convertRow(p))).join('')}</m:d>`
}

function matrix(table: El): string {
  // Equation numbers and their glue cells are not part of the formula.
  const rows = elements(table.children)
    .filter((tr) => tr.name === 'mtr' || tr.name === 'mlabeledtr')
    .map((tr) => elements(tr.children).filter((td) => !/mtr-glue|mml-eqn-num/.test(td.attrs.class ?? '')))
  const columns = Math.max(1, ...rows.map((r) => r.length))
  // \begin{equation} is a one-cell table in MathML: just its content.
  if (rows.length === 1 && columns === 1 && rows[0][0]) return convertRow(rows[0][0].children)
  const aligns = (table.attrs.columnalign ?? 'center').split(/\s+/)
  const mcs = Array.from({ length: columns }, (_, i) => {
    const jc = aligns[Math.min(i, aligns.length - 1)] ?? 'center'
    return `<m:mc><m:mcPr><m:count m:val="1"/><m:mcJc m:val="${jc === 'right' ? 'right' : jc === 'left' ? 'left' : 'center'}"/></m:mcPr></m:mc>`
  }).join('')
  const body = rows
    .map((cells) => `<m:mr>${Array.from({ length: columns }, (_, i) => arg('e', cells[i] ? convertRow(cells[i].children) : '')).join('')}</m:mr>`)
    .join('')
  return `<m:m><m:mPr><m:mcs>${mcs}</m:mcs></m:mPr>${body}</m:m>`
}

function overUnder(el: El): string {
  const [base, a, b] = elements(el.children)
  const baseOmml = convert(base)
  if (el.name === 'munderover') return `<m:limUpp><m:e><m:limLow><m:e>${baseOmml}</m:e><m:lim>${convert(a)}</m:lim></m:limLow></m:e><m:lim>${convert(b)}</m:lim></m:limUpp>`
  const mark = textOf(a).trim()
  const over = el.name === 'mover'
  // \overline, \underline: a bar over or under the whole base.
  if (['‾', '¯', '_', '̲'].includes(mark)) return `<m:bar><m:barPr><m:pos m:val="${over ? 'top' : 'bot'}"/></m:barPr>${arg('e', baseOmml)}</m:bar>`
  // \overbrace, \underbrace.
  if (/[⏞⏟︷︸]/.test(mark)) return `<m:groupChr><m:groupChrPr><m:chr m:val="${mark}"/><m:pos m:val="${over ? 'top' : 'bot'}"/></m:groupChrPr>${arg('e', baseOmml)}</m:groupChr>`
  // \hat, \bar, \vec, \tilde, \dot, \widehat…
  if (over && ACCENTS[mark]) return `<m:acc><m:accPr><m:chr m:val="${ACCENTS[mark]}"/></m:accPr>${arg('e', baseOmml)}</m:acc>`
  const tag = over ? 'limUpp' : 'limLow'
  return `<m:${tag}>${arg('e', baseOmml)}${arg('lim', convert(a))}</m:${tag}>`
}

function convert(node: Node | undefined): string {
  if (!node || typeof node === 'string') return ''
  const kids = elements(node.children)
  switch (node.name) {
    case 'math':
    case 'semantics':
    case 'mstyle':
    case 'mpadded':
    case 'mrow':
      return delimiter(node.children) ?? convertRow(node.children)
    case 'annotation':
    case 'annotation-xml':
      return ''
    case 'mi':
    case 'mn':
    case 'mo':
    case 'mtext':
    case 'ms':
      return tokenRun(node)
    case 'mspace':
      return spaceRun(node)
    case 'mphantom':
      return `<m:phant><m:phantPr><m:show m:val="off"/></m:phantPr>${arg('e', convertRow(node.children))}</m:phant>`
    case 'menclose':
      return `<m:borderBox>${arg('e', convertRow(node.children))}</m:borderBox>`
    case 'msup':
      return `<m:sSup>${arg('e', convert(kids[0]))}${arg('sup', convert(kids[1]))}</m:sSup>`
    case 'msub':
      return `<m:sSub>${arg('e', convert(kids[0]))}${arg('sub', convert(kids[1]))}</m:sSub>`
    case 'msubsup':
      return `<m:sSubSup>${arg('e', convert(kids[0]))}${arg('sub', convert(kids[1]))}${arg('sup', convert(kids[2]))}</m:sSubSup>`
    case 'mfrac': {
      const noBar = /^0/.test(node.attrs.linethickness ?? '')
      return `<m:f>${noBar ? '<m:fPr><m:type m:val="noBar"/></m:fPr>' : ''}${arg('num', convert(kids[0]))}${arg('den', convert(kids[1]))}</m:f>`
    }
    case 'msqrt':
      return `<m:rad><m:radPr><m:degHide m:val="on"/></m:radPr><m:deg/>${arg('e', convertRow(node.children))}</m:rad>`
    case 'mroot':
      return `<m:rad>${arg('deg', convert(kids[1]))}${arg('e', convert(kids[0]))}</m:rad>`
    case 'mover':
    case 'munder':
    case 'munderover':
      return overUnder(node)
    case 'mtable':
      return matrix(node)
    default:
      return convertRow(node.children)
  }
}

// ── Public API ─────────────────────────────────────────────────────────────

/** KaTeX's MathML for a formula, without the TeX annotation. */
export function texToMathml(tex: string, display: boolean): string {
  const html = katex.renderToString(tex, { displayMode: display, output: 'mathml', throwOnError: false, strict: 'ignore', trust: false })
  const math = /<math[\s\S]*<\/math>/.exec(html)?.[0]
  if (!math) throw new Error('公式无法转换。')
  return math.replace(/<annotation[\s\S]*?<\/annotation>/g, '')
}

const M_NS = 'xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"'

/** Neighbouring runs with the same style become one (KaTeX writes \mathrm{LB} letter by letter). */
function mergeRuns(omml: string): string {
  return omml.replace(/<\/m:t><\/m:r><m:r>((?:<m:rPr>(?:(?!<\/m:rPr>).)*<\/m:rPr>)?)<m:t xml:space="preserve">/g, (all, props: string, offset: number, whole: string) => {
    // Merge only when the previous run had the same properties.
    const start = whole.lastIndexOf('<m:r>', offset)
    const previous = /^<m:r>((?:<m:rPr>(?:(?!<\/m:rPr>).)*<\/m:rPr>)?)<m:t/.exec(whole.slice(start))?.[1] ?? null
    return previous === props ? '' : all
  })
}

/** A formula as OMML (`<m:oMath>…</m:oMath>`), as in a .docx. */
export function texToOmml(tex: string, display: boolean): string {
  const math = parseXml(texToMathml(tex, display))
  return `<m:oMath ${M_NS}>${mergeRuns(math.map(convert).join(''))}</m:oMath>`
}

// ── Word's HTML clipboard flavour ──────────────────────────────────────────

const MATH_FONT = `font-family:"Cambria Math",serif`
const LETTERS = /([A-Za-zΑ-Ωα-ωϑϕϖϰϱϵ]+)/

/** One run as Word copies it: text right in m:r, the math font and italics given by HTML. */
function htmlRun(props: string, text: string): string {
  const style = /m:val="bi"/.test(props) ? 'bi' : /m:val="b"/.test(props) ? 'b' : /m:val="p"|<m:nor\/>/.test(props) ? 'p' : 'i'
  const wrap = (part: string, italic: boolean) => {
    let html = `<span style='${MATH_FONT}'><m:r>${part}</m:r></span>`
    if (italic) html = `<i>${html}</i>`
    if (style === 'b' || style === 'bi') html = `<b>${html}</b>`
    return html
  }
  if (style === 'p' || style === 'b') return wrap(text, false)
  // Letters italic, digits and symbols upright, as Word draws math. Split
  // the decoded text: "&gt;" must not lose its letters to the italics.
  return decode(text)
    .split(LETTERS)
    .filter(Boolean)
    .map((part) => wrap(esc(part), LETTERS.test(part)))
    .join('')
}

/** OMML converted for pasting into Word as HTML (what Word itself puts on the clipboard). */
export function ommlForHtml(omml: string): string {
  return omml
    .replace(/\s+xmlns:\w+="[^"]*"/g, '')
    .replace(/<m:r>(?:<m:rPr>([\s\S]*?)<\/m:rPr>)?<m:t(?:\s[^>]*)?>([^<]*)<\/m:t><\/m:r>/g, (_run, props: string | undefined, text: string) => htmlRun(props ?? '', text))
}

/** Whether KaTeX can draw the formula (an invalid one is kept as its TeX, in red). */
export function isConvertible(tex: string): boolean {
  try {
    katex.renderToString(tex, { displayMode: true, throwOnError: true, strict: 'ignore', trust: false })
    return true
  } catch {
    return false
  }
}

/** A formula for the Word HTML clipboard: the equation, plus the TeX for programs that are not Word. */
export function wordHtmlFormula(tex: string, display: boolean): string {
  if (!isConvertible(tex)) return `<span style='color:#c00;font-family:Consolas,monospace'>${esc(tex)}</span>`
  const omml = ommlForHtml(texToOmml(tex, display))
  const equation = display ? `<m:oMathPara>${omml}</m:oMathPara>` : omml
  return `<!--[if gte msEquation 12]>${equation}<![endif]--><![if !msEquation]><span>${esc(tex)}</span><![endif]>`
}
