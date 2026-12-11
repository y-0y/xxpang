import katex from 'katex'
import { describe, expect, it } from 'vitest'
import { equationRows, fillMathmlNumbers, indexEquations, matchReference, referenceText, resolveReferences } from './equation-refs'

/** Automatic numbers KaTeX itself draws for a formula. */
function katexNumbers(tex: string): number {
  const html = katex.renderToString(tex.replace(/\\label\{[^}]*\}/g, ''), { displayMode: true, strict: 'ignore' })
  return html.match(/class="eqn-num"/g)?.length ?? 0
}

describe('equationRows', () => {
  const cases = [
    '\\begin{equation}E=mc^2\\label{eq:e}\\end{equation}',
    '\\begin{align}a&=b\\label{one}\\\\c&=d\\nonumber\\\\e&=f\\label{three}\\end{align}',
    '\\begin{align*}a&=b\\\\c&=d\\end{align*}',
    '\\begin{gather}a\\\\b\\tag{G}\\\\c\\end{gather}',
    '\\begin{equation}\\begin{split}a&=b\\\\&=c\\end{split}\\end{equation}',
    '\\begin{align}f&=\\begin{cases}1\\\\0\\end{cases}\\\\g&=h\\end{align}',
    'x^2 \\tag{1.2} \\label{eq:t}',
    '\\frac{1}{2}'
  ]

  it('counts automatic numbers exactly as KaTeX draws them', () => {
    for (const tex of cases) expect(equationRows(tex).filter((r) => r.auto).length, tex).toBe(katexNumbers(tex))
  })

  it('records labels and tags per row', () => {
    expect(equationRows(cases[1]).map((r) => [r.auto, r.labels])).toEqual([
      [true, ['one']],
      [false, []],
      [true, ['three']]
    ])
    expect(equationRows(cases[3]).map((r) => [r.auto, r.tag])).toEqual([
      [true, null],
      [false, 'G'],
      [true, null]
    ])
    expect(equationRows(cases[6])).toEqual([{ auto: false, tag: '1.2', labels: ['eq:t'] }])
  })
})

describe('indexEquations', () => {
  it('numbers through the document and resolves labels', () => {
    const index = indexEquations([
      '\\begin{equation}E=mc^2\\label{eq:e}\\end{equation}',
      '\\frac{1}{2}',
      '\\begin{align}a&=b\\label{eq:a}\\\\c&=d\\nonumber\\\\e&=f\\label{eq:f}\\end{align}',
      'y \\tag{★} \\label{eq:star}',
      '\\begin{equation}z\\label{eq:z}\\end{equation}'
    ])
    expect(index.numbersBefore).toEqual([0, 1, 1, 3, 3])
    expect(Object.fromEntries([...index.labels].map(([k, v]) => [k, v.number]))).toEqual({ 'eq:e': '1', 'eq:a': '2', 'eq:f': '3', 'eq:star': '★', 'eq:z': '4' })
    expect(index.labels.get('eq:f')?.formula).toBe(2)
  })
})

describe('references', () => {
  const labels = indexEquations(['\\begin{equation}a\\label{eq:a}\\end{equation}']).labels

  it('reads (n) for \\eqref and n for \\ref, (??) when unknown', () => {
    expect(referenceText('eqref', labels.get('eq:a'))).toBe('(1)')
    expect(referenceText('ref', labels.get('eq:a'))).toBe('1')
    expect(referenceText('eqref', labels.get('nope'))).toBe('(??)')
  })

  it('prepares TeX for KaTeX: labels gone, references as numbers', () => {
    expect(resolveReferences('x \\label{eq:b} = y \\eqref{eq:a}', labels)).toBe('x  = y \\text{(1)}')
    expect(resolveReferences('\\ref{missing}', labels)).toBe('\\textcolor{#d33}{\\text{??}}')
    expect(resolveReferences('\\alpha', labels)).toBe('\\alpha')
  })

  it('matches references in prose', () => {
    expect(matchReference('\\eqref{eq:a} 可知')).toEqual({ kind: 'eqref', key: 'eq:a', length: 12 })
    expect(matchReference('\\ref{ eq:a }')).toEqual({ kind: 'ref', key: 'eq:a', length: 12 })
    expect(matchReference('\\eqref{}')).toBeNull()
    expect(matchReference('\\refer')).toBeNull()
  })

  it('writes numbers into KaTeX MathML for export', () => {
    const tex = '\\begin{align}a\\\\b\\nonumber\\\\c\\end{align}'
    const mml = katex.renderToString(tex, { displayMode: true, output: 'mathml', strict: 'ignore' })
    const { mathml, used } = fillMathmlNumbers(mml, tex, 4)
    expect(used).toBe(2)
    expect(mathml.match(/<mtext>\(\d\)<\/mtext>/g)).toEqual(['<mtext>(5)</mtext>', '<mtext>(6)</mtext>'])
  })

  it('shows \\tag text in its own row and keeps counting the others', () => {
    const tex = '\\begin{align}a\\tag{A}\\\\b\\end{align}'
    const mml = katex.renderToString(tex, { displayMode: true, output: 'mathml', strict: 'ignore' })
    const { mathml, used } = fillMathmlNumbers(mml, tex, 0)
    expect(used).toBe(1)
    expect(mathml.match(/<mtext>\([^)]*\)<\/mtext>/g)).toEqual(['<mtext>(A)</mtext>', '<mtext>(1)</mtext>'])
  })
})
