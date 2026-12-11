/**
 * Equation numbers and cross-references: `\label{eq:x}` in a formula,
 * `\eqref{eq:x}` → "(3)" and `\ref{eq:x}` → "3" anywhere (prose or formula).
 * KaTeX knows none of the three, so the app resolves them.
 *
 * Numbering follows KaTeX: rows of equation, align, gather, alignat,
 * flalign and eqnarray are numbered (one number for equation); starred
 * environments, \nonumber and \notag rows are not; \tag{X} shows "X".
 * Numbers run through the whole document.
 */

export interface EquationRow {
  /** Gets an automatic number. */
  auto: boolean
  /** Text of \tag{…}, if any. */
  tag: string | null
  labels: string[]
}

const NUMBERED = /^(equation|align|gather|alignat|flalign|eqnarray)(\*?)$/
const MULTI_ROW = /^(align|gather|alignat|flalign|eqnarray)\*?$/

/** Matches a brace group's content one level deep: {a{b}c}. */
const GROUP = '\\{((?:[^{}]|\\{[^{}]*\\})*)\\}'
const TOKEN = new RegExp(
  `\\\\begin\\{([^}]*)\\}|\\\\end\\{([^}]*)\\}|\\\\\\\\|\\\\(nonumber|notag)(?![a-zA-Z])|\\\\tag\\*?\\s*${GROUP}|\\\\label\\s*\\{([^{}]*)\\}`,
  'g'
)

const rowsCache = new Map<string, EquationRow[]>()

/** The numbered rows of a display formula, in order. */
export function equationRows(tex: string): EquationRow[] {
  const cached = rowsCache.get(tex)
  if (cached) return cached
  const rows: EquationRow[] = []
  const stack: string[] = []
  /** Stack depth of the environment that numbers rows, or -1 for none (a plain formula: one row). */
  let numberingDepth = -1
  let row: EquationRow = { auto: false, tag: null, labels: [] }
  for (const m of tex.matchAll(TOKEN)) {
    const [whole, begin, end, noNumber, tag, label] = m
    if (begin !== undefined) {
      stack.push(begin)
      const env = NUMBERED.exec(begin)
      if (env && numberingDepth < 0) {
        numberingDepth = stack.length
        row.auto = env[2] !== '*'
      }
    } else if (end !== undefined) {
      if (stack.length === numberingDepth) {
        rows.push(row)
        row = { auto: false, tag: null, labels: [] }
        numberingDepth = -1
      }
      stack.pop()
    } else if (whole === '\\\\') {
      // A new row only directly inside a multi-row numbering environment.
      if (numberingDepth > 0 && stack.length === numberingDepth && MULTI_ROW.test(stack[stack.length - 1])) {
        const auto = !stack[stack.length - 1].endsWith('*')
        rows.push(row)
        row = { auto, tag: null, labels: [] }
      }
    } else if (noNumber) {
      row.auto = false
    } else if (tag !== undefined) {
      row.tag = tag.trim()
      row.auto = false
    } else if (label !== undefined) {
      row.labels.push(label.trim())
    }
  }
  // Text outside any numbering environment (a plain formula, \tag and \label in it).
  if (row.tag !== null || row.labels.length || rows.length === 0) rows.push(row)
  if (rowsCache.size > 2000) rowsCache.clear()
  rowsCache.set(tex, rows)
  return rows
}

export interface LabelTarget {
  /** "3", "A" (from \tag{A}), or null when the label has no number. */
  number: string | null
  /** Which formula (index in the list given to `indexEquations`) holds it. */
  formula: number
}

export interface EquationIndex {
  labels: Map<string, LabelTarget>
  /** Automatic numbers used before each formula. */
  numbersBefore: number[]
}

/** Numbers every display formula in order and records where each label points. */
export function indexEquations(displayFormulas: string[]): EquationIndex {
  const labels = new Map<string, LabelTarget>()
  const numbersBefore: number[] = []
  let counter = 0
  displayFormulas.forEach((tex, formula) => {
    numbersBefore.push(counter)
    for (const row of equationRows(tex)) {
      const number = row.auto ? String(++counter) : row.tag
      for (const label of row.labels) if (!labels.has(label)) labels.set(label, { number, formula })
    }
  })
  return { labels, numbersBefore }
}

/** How a reference reads: "(3)" for \eqref, "3" for \ref; "(??)" when unknown. */
export function referenceText(kind: 'eqref' | 'ref', target: LabelTarget | undefined): string {
  const number = target?.number ?? '??'
  return kind === 'eqref' ? `(${number})` : number
}

const REF_IN_TEX = /\\(eqref|ref)\s*\{([^{}]*)\}/g
const LABEL_IN_TEX = /\\label\s*\{[^{}]*\}/g

/** TeX ready for KaTeX: labels removed, references replaced by their numbers. */
export function resolveReferences(tex: string, labels: Map<string, LabelTarget>): string {
  if (!tex.includes('\\label') && !tex.includes('ref')) return tex
  return tex.replace(LABEL_IN_TEX, '').replace(REF_IN_TEX, (_all, kind: 'eqref' | 'ref', key: string) => {
    const target = labels.get(key.trim())
    const text = referenceText(kind, target)
    return target?.number ? `\\text{${text}}` : `\\textcolor{#d33}{\\text{${text}}}`
  })
}

/** `\eqref{key}` / `\ref{key}` at the start of `text` (in prose). */
export function matchReference(text: string): { kind: 'eqref' | 'ref'; key: string; length: number } | null {
  const m = /^\\(eqref|ref)\{([^{}\n]+)\}/.exec(text)
  return m ? { kind: m[1] as 'eqref' | 'ref', key: m[2].trim(), length: m[0].length } : null
}

/**
 * MathML from KaTeX leaves the number cells of numbered rows empty (CSS
 * fills them in the app); rows with \tag get such a cell too. For export,
 * write the numbers in: automatic ones continue after `before`, tags show
 * their text. Returns how many automatic numbers were used.
 */
export function fillMathmlNumbers(mathml: string, tex: string, before: number): { mathml: string; used: number } {
  const numbered = equationRows(tex).filter((row) => row.auto || row.tag !== null)
  let used = 0
  let cell = 0
  const out = mathml.replace(/<mtd class\s*=\s*"mml-eqn-num"\s*><\/mtd>/g, (empty) => {
    const row = numbered[cell++]
    if (!row) return empty
    const text = row.auto ? String(before + ++used) : row.tag
    return `<mtd class="mml-eqn-num"><mtext>(${escapeXml(text ?? '')})</mtext></mtd>`
  })
  return { mathml: out, used }
}

function escapeXml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}
