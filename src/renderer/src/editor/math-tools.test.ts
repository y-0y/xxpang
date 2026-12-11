/** Locating formulas in a document, fixing them, and converting their delimiters. */
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { ensureSyntaxTree } from '@codemirror/language'
import { EditorState } from '@codemirror/state'
import { describe, expect, it } from 'vitest'
import { fixTex } from '../lib/math-lint'
import { delimiterChanges, documentFormulas, formulaAt, mathSyntax } from './math'

function md(doc: string): EditorState {
  const s = EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage, extensions: [mathSyntax] })] })
  ensureSyntaxTree(s, s.doc.length, 5000)
  return s
}

function convert(doc: string, target: 'dollar' | 'latex', from?: number, to?: number): string {
  const s = md(doc)
  return s.update({ changes: delimiterChanges(s, target, from, to) }).state.doc.toString()
}

describe('documentFormulas', () => {
  it('finds inline, block and table formulas with their TeX ranges', () => {
    const doc = '文 $a_1$ 与 \\(b\\)\n\n$$\nc^2\n$$\n\n| x | y |\n| - | - |\n| $|d|$ | e |\n'
    const s = md(doc)
    const found = documentFormulas(s)
    expect(found.map((f) => [f.kind, f.open, f.tex, doc.slice(f.texFrom, f.texTo)])).toEqual([
      ['inline', '$', 'a_1', 'a_1'],
      ['inline', '\\(', 'b', 'b'],
      ['block', '$$', 'c^2', '\nc^2\n'],
      ['table', '$', '|d|', '|d|']
    ])
    expect(doc.slice(found[2].from, found[2].to)).toBe('$$\nc^2\n$$')
  })

  it('locates a formula from a nearby position, preferring the closest match', () => {
    const doc = '$x$ 和 $x$'
    const s = md(doc)
    expect(formulaAt(s, 7, 'x')?.from).toBe(6)
    expect(formulaAt(s, 0, 'x')?.from).toBe(0)
    expect(formulaAt(s, 0, 'nope')).toBeNull()
  })

  it('fixes a formula in place through its TeX range', () => {
    const doc = '设 $K_{mathrm{LB}}^{max}$ 为上限。\n\n> $$\n> frac{1}{2}\n> $$\n'
    const s = md(doc)
    const changes = documentFormulas(s).map((f) => ({ from: f.texFrom, to: f.texTo, insert: fixTex(doc.slice(f.texFrom, f.texTo)) }))
    expect(s.update({ changes }).state.doc.toString()).toBe('设 $K_{\\mathrm{LB}}^{\\max}$ 为上限。\n\n> $$\n> \\frac{1}{2}\n> $$\n')
  })
})

describe('delimiterChanges', () => {
  const latex = '由 \\(\\alpha_j\\) 与 \\[x^2\\] 得\n\\[\n\\frac{1}{2}\n\\]\n\n\\begin{equation}\nE=mc^2\n\\end{equation}\n'
  const dollar = '由 $\\alpha_j$ 与 $$x^2$$ 得\n$$\n\\frac{1}{2}\n$$\n\n$$\n\\begin{equation}\nE=mc^2\n\\end{equation}\n$$\n'

  it('converts LaTeX delimiters to dollars, wrapping bare environments', () => {
    expect(convert(latex, 'dollar')).toBe(dollar)
  })

  it('converts dollars back, unwrapping a lone numbered environment', () => {
    expect(convert(dollar, 'latex')).toBe(latex)
  })

  it('keeps quote markers and list indentation on new lines', () => {
    expect(convert('> \\begin{align}\n> a&=b\n> \\end{align}\n', 'dollar')).toBe('> $$\n> \\begin{align}\n> a&=b\n> \\end{align}\n> $$\n')
    expect(convert('- 项\n  $$\n  \\begin{align*}a\\end{align*}\n  $$\n', 'latex')).toBe('- 项\n  \\begin{align*}a\\end{align*}\n')
  })

  it('converts table cells and leaves code, prices and other formulas alone', () => {
    expect(convert('| a | $|x|$ |\n| - | - |\n| 1 | 2 |\n', 'latex')).toBe('| a | \\(|x|\\) |\n| - | - |\n| 1 | 2 |\n')
    expect(convert('价格 $5 和 $6，代码 `\\(x\\)`', 'dollar')).toBe('价格 $5 和 $6，代码 `\\(x\\)`')
    expect(convert('$$\n\\begin{aligned}a\\end{aligned}\n$$\n', 'latex')).toBe('\\[\n\\begin{aligned}a\\end{aligned}\n\\]\n')
  })

  it('limits itself to a range', () => {
    const doc = '\\(a\\) \\(b\\) \\(c\\)'
    expect(convert(doc, 'dollar', 6, 11)).toBe('\\(a\\) $b$ \\(c\\)')
  })

  it('round-trips the reported passage unchanged', () => {
    const passage =
      '对试探点 \\(\\boldsymbol x_{\\mathrm{trial}}(\\alpha)=\\boldsymbol x_{\\mathrm{LB}}^j+\\alpha\\boldsymbol p_j\\)（\\(\\alpha>0\\)）计算。\n\\[\n\\delta_Z^n=\\frac{|Z_n-Z_{n-1}|}{\\max\\{1,|Z_{n-1}|\\}}\n\\]\n'
    expect(convert(convert(passage, 'dollar'), 'latex')).toBe(passage)
  })
})
