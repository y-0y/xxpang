/**
 * Formulas wherever they can appear: every delimiter style, inside Chinese
 * prose and full-width parentheses, blocks right after text, in quotes,
 * lists and tables, and never inside code. Editor and export must agree.
 */
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { ensureSyntaxTree } from '@codemirror/language'
import { EditorSelection, EditorState } from '@codemirror/state'
import { describe, expect, it } from 'vitest'
import { blockTex, findInlineMath, mathBlockOpen, matchInlineMathIn } from '../lib/math-syntax'
import { markdownToHtml } from '../lib/export-html'
import { extractHeadings } from '../lib/outline'
import { buildDecorations } from './live-preview'
import { blockSourceTex, mathSyntax } from './math'
import { parseTable, splitRow } from './tables'
import { wikiLinkSyntax } from './wikilinks'

function state(doc: string, cursor = 0): EditorState {
  return EditorState.create({
    doc,
    selection: EditorSelection.cursor(cursor),
    extensions: [markdown({ base: markdownLanguage, extensions: [wikiLinkSyntax, mathSyntax] })]
  })
}

function nodes(doc: string, name: string): string[] {
  const s = state(doc)
  const out: string[] = []
  ensureSyntaxTree(s, s.doc.length, 5000)!.iterate({
    enter: (n) => {
      if (n.name === name) out.push(doc.slice(n.from, n.to))
    }
  })
  return out
}

/** Rendered inline formulas (TeX and display flag), cursor far away. */
function rendered(doc: string): { tex: string; display: boolean }[] {
  const s = state(doc, doc.length)
  const tree = ensureSyntaxTree(s, s.doc.length, 5000)!
  return buildDecorations(s, tree, 0, s.doc.length, { reveal: false })
    .filter((r) => r.value.spec.lp === 'math')
    .map((r) => {
      const w = r.value.spec.widget as { tex: string; display: boolean }
      return { tex: w.tex, display: w.display }
    })
}

/** Display blocks as the editor shows them. */
function blocks(doc: string): string[] {
  const s = state(doc)
  const out: string[] = []
  ensureSyntaxTree(s, s.doc.length, 5000)!.iterate({
    enter: (n) => {
      if (n.name !== 'MathBlock') return
      const lineStart = s.doc.lineAt(n.from).from
      out.push(blockSourceTex(doc.slice(n.from, n.to), doc.slice(lineStart, n.from).includes('>')))
    }
  })
  return out
}

describe('inline formulas in prose (the reported document)', () => {
  it('renders \\( … \\) inline, with its backslashes', () => {
    const doc = '代点，\\(\\boldsymbol\\xi_{\\mathrm{LB}}^j\\) 为完整目标在该点的梯度。'
    expect(rendered(doc)).toEqual([{ tex: '\\boldsymbol\\xi_{\\mathrm{LB}}^j', display: false }])
  })

  it('handles several formulas in one sentence and full-width parentheses around them', () => {
    const doc =
      '对试探点 \\(\\boldsymbol x_{\\mathrm{trial}}(\\alpha)=\\boldsymbol x_{\\mathrm{LB}}^j+\\alpha\\boldsymbol p_j\\)（\\(\\alpha>0\\)）计算完整目标值。接受步长 \\(\\alpha_j\\) 后'
    expect(rendered(doc).map((f) => f.tex)).toEqual([
      '\\boldsymbol x_{\\mathrm{trial}}(\\alpha)=\\boldsymbol x_{\\mathrm{LB}}^j+\\alpha\\boldsymbol p_j',
      '\\alpha>0',
      '\\alpha_j'
    ])
  })

  it('keeps commas, braces and \\max inside one formula', () => {
    const doc = '以及 \\(\\epsilon_Z,\\epsilon_x,n_{\\mathrm{stall}},K_{\\mathrm{Ad}}^{\\max},K_{\\mathrm{LB}}^{\\max}\\) 的实际设置。'
    expect(rendered(doc)).toEqual([
      { tex: '\\epsilon_Z,\\epsilon_x,n_{\\mathrm{stall}},K_{\\mathrm{Ad}}^{\\max},K_{\\mathrm{LB}}^{\\max}', display: false }
    ])
  })

  it('renders $ … $ next to Chinese text and full-width punctuation', () => {
    expect(rendered('（$\\alpha>0$）和$x_i$，以及$\\sqrt{2}$、$E=mc^2$。').map((f) => f.tex)).toEqual([
      '\\alpha>0',
      'x_i',
      '\\sqrt{2}',
      'E=mc^2'
    ])
  })

  it('treats \\[ … \\] and $$ … $$ inside a line as display formulas', () => {
    expect(rendered('其中 \\[x^2\\] 与 $$y_1$$ 都是。')).toEqual([
      { tex: 'x^2', display: true },
      { tex: 'y_1', display: true }
    ])
  })

  it('renders formulas in headings, emphasis, quotes, lists and links', () => {
    const doc = '## 定理 \\(f(x)\\)\n\n**粗体 $a^2$**\n\n> 引用 \\(b_1\\)\n\n- 列表 $c$\n1. 编号 \\(d\\)\n\n[链接 $e$](https://x.org)\n'
    expect(rendered(doc).map((f) => f.tex)).toEqual(['f(x)', 'a^2', 'b_1', 'c', 'd', 'e'])
  })

  it('leaves currency, escapes, code and pandoc-style [1] alone', () => {
    expect(rendered('价格是 $5 和 $6。')).toEqual([])
    expect(rendered('a $ x$ b and $y $ c')).toEqual([])
    expect(rendered('\\$x$ 不是公式')).toEqual([])
    expect(rendered('`$x$` 与 `\\(y\\)` 是代码')).toEqual([])
    expect(rendered('参考文献\\[1\\]和\\[2-3\\]')).toEqual([])
    expect(rendered('```\n$x$ \\(y\\)\n```\n')).toEqual([])
    expect(rendered('    $x$ indented code\n')).toEqual([])
  })

  it('never pairs a "$" with one inside a code span, or a price with a formula', () => {
    expect(rendered('价格 $5 和 $6，文献\\[1\\]，代码 `$x$` 和 `\\(y\\)`。')).toEqual([])
    expect(rendered('花了$6，然后$x$是变量').map((f) => f.tex)).toEqual(['x'])
    expect(rendered('花了 $6，然后 $x$ 是变量').map((f) => f.tex)).toEqual(['x'])
    expect(rendered('$a `b` c$ 与 \\(d `e` f\\)')).toEqual([])
    expect(rendered('$3x+1$ 与 $2\\pi r$').map((f) => f.tex)).toEqual(['3x+1', '2\\pi r'])
    expect(rendered('$x_{\\text{最大}}$').map((f) => f.tex)).toEqual(['x_{\\text{最大}}'])
  })

  it('never lets a formula run across lines', () => {
    expect(rendered('开始 \\(a +\nb\\) 结束')).toEqual([])
    expect(rendered('开始 $a +\nb$ 结束')).toEqual([])
  })
})

describe('display blocks', () => {
  it('reads $$, \\[ and \\begin{…} blocks', () => {
    expect(blocks('$$\n\\frac{1}{2}\n$$\n')).toEqual(['\\frac{1}{2}'])
    expect(blocks('\\[\nx = \\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}\n\\]\n')).toEqual(['x = \\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}'])
    expect(blocks('\\[ e^{i\\pi}+1=0 \\]\n')).toEqual(['e^{i\\pi}+1=0'])
    expect(blocks('$$ a^2 + b^2 $$\n')).toEqual(['a^2 + b^2'])
    expect(blocks('\\begin{equation}\nE=mc^2\n\\end{equation}\n')).toEqual(['\\begin{equation}\nE=mc^2\n\\end{equation}'])
    expect(blocks('\\begin{align*}\na &= b \\\\\nc &= d\n\\end{align*}\n')).toEqual(['\\begin{align*}\na &= b \\\\\nc &= d\n\\end{align*}'])
  })

  it('starts a block right under a line of text, without a blank line', () => {
    const doc = '一次外层更新写为\n\\[\n\\boldsymbol x_{\\mathrm{LB}}^{j+1} = \\mathrm{LBFGS}_j\n\\]\n更新算子利用当前梯度'
    expect(blocks(doc)).toEqual(['\\boldsymbol x_{\\mathrm{LB}}^{j+1} = \\mathrm{LBFGS}_j'])
    expect(nodes(doc, 'Paragraph')).toEqual(['一次外层更新写为', '更新算子利用当前梯度'])
    expect(blocks('应给出两项指标\n$$\n\\delta_Z^n = 1\n$$\n')).toEqual(['\\delta_Z^n = 1'])
  })

  it('keeps nested environments together until the matching \\end', () => {
    const doc = '\\begin{align}\nf(x) &= \\begin{cases} 1 \\\\ 0 \\end{cases}\n\\end{align}\n\nafter'
    expect(blocks(doc)).toEqual(['\\begin{align}\nf(x) &= \\begin{cases} 1 \\\\ 0 \\end{cases}\n\\end{align}'])
    expect(nodes(doc, 'Paragraph')).toEqual(['after'])
  })

  it('reads blocks inside quotes and lists without their markers', () => {
    expect(blocks('> 引用：\n> $$\n> a+b\n> $$\n')).toEqual(['a+b'])
    expect(blocks('> \\[\n> x^2\n> \\]\n\nafter')).toEqual(['x^2'])
    expect(blocks('- 项目\n  $$\n  c^2\n  $$\n')).toEqual(['c^2'])
  })

  it('ends a quoted block where the quote ends, even without a closer', () => {
    const doc = '> $$\n> a\n\n正文继续'
    expect(blocks(doc)).toEqual(['a'])
    expect(nodes(doc, 'Paragraph')).toEqual(['正文继续'])
  })

  it('does not swallow text after a formula that starts a line', () => {
    const doc = '$$x$$ 后面还有文字\n下一行\n\n第三段'
    expect(nodes(doc, 'MathBlock')).toEqual([])
    expect(rendered(doc)).toEqual([{ tex: 'x', display: true }])
    expect(nodes(doc, 'Paragraph')).toEqual(['$$x$$ 后面还有文字\n下一行', '第三段'])
  })

  it('ignores lines that only look like blocks', () => {
    expect(mathBlockOpen('$$$$')).toBeNull()
    expect(mathBlockOpen('\\begin{itemize}')).toBeNull()
    expect(mathBlockOpen('\\[1\\] 文献')).toBeNull()
    expect(nodes('```\n$$\nx\n$$\n```\n', 'MathBlock')).toEqual([])
  })
})

describe('tables', () => {
  it('renders formulas in cells and keeps "|" inside them', () => {
    expect(splitRow('| $|x|$ | \\(\\|v\\|_2\\) | 普通 |').map((c) => c.text)).toEqual(['$|x|$', '\\(\\|v\\|_2\\)', '普通'])
    const table = parseTable('| 名称 | 公式 |\n| --- | --- |\n| 范数 | $\\|A\\|_F$ |\n| 根 | \\(\\sqrt{2}\\) |')
    expect(table?.rows.map((r) => r.map((c) => c.text))).toEqual([
      ['范数', '$\\|A\\|_F$'],
      ['根', '\\(\\sqrt{2}\\)']
    ])
  })
})

describe('equation references', () => {
  const doc = [
    '由式 \\eqref{eq:e} 与 \\ref{eq:f} 可知，未知的 \\eqref{eq:none}。',
    '',
    '\\begin{equation}',
    'E = mc^2 \\label{eq:e}',
    '\\end{equation}',
    '',
    '$$',
    '\\begin{align}',
    'a &= b \\nonumber \\\\',
    'f &= g \\label{eq:f}',
    '\\end{align}',
    '$$',
    '',
    '行内引用公式 $x = \\eqref{eq:e}$。'
  ].join('\n')

  it('shows references in prose as numbers, even before their equation', () => {
    const s = state(doc, doc.length)
    const tree = ensureSyntaxTree(s, s.doc.length, 5000)!
    const refs = buildDecorations(s, tree, 0, s.doc.length, { reveal: false })
      .map((r) => r.value.spec.widget as { text?: string; found?: boolean; renderTex?: string } | undefined)
      .filter((w) => w && 'found' in w)
      .map((w) => [w!.text, w!.found])
    expect(refs).toEqual([
      ['(1)', true],
      ['2', true],
      ['(??)', false]
    ])
  })

  it('resolves references inside formulas and hides labels from KaTeX', () => {
    const s = state(doc, doc.length)
    const tree = ensureSyntaxTree(s, s.doc.length, 5000)!
    const inline = buildDecorations(s, tree, 0, s.doc.length, { reveal: false })
      .map((r) => r.value.spec.widget as { tex?: string; renderTex?: string } | undefined)
      .find((w) => w?.tex === 'x = \\eqref{eq:e}')
    expect(inline?.renderTex).toBe('x = \\text{(1)}')
  })

  it('exports numbers and references', async () => {
    const html = await markdownToHtml(doc)
    const visible = html.replace(/<math[\s\S]*?<\/math>/g, (m) => (m.match(/<mtext>\([^)]*\)<\/mtext>/g) ?? []).join(''))
    expect(visible).toContain('<span class="eqref">(1)</span>')
    expect(visible).toContain('<span class="eqref">2</span>')
    expect(visible).toContain('<span class="eqref">(??)</span>')
    expect(visible.match(/<mtext>\(\d\)<\/mtext>/g)).toEqual(['<mtext>(1)</mtext>', '<mtext>(2)</mtext>', '<mtext>(1)</mtext>'])
    expect(html).not.toContain('\\label')
  })
})

describe('outline', () => {
  it('keeps formulas in headings intact ("_" in them is not emphasis)', () => {
    expect(extractHeadings('## 收敛 $x_i$ 与 $y_j$\n\n### 定理 \\(\\alpha_j\\) 的 *选择*').map((h) => h.text)).toEqual([
      '收敛 $x_i$ 与 $y_j$',
      '定理 \\(\\alpha_j\\) 的 选择'
    ])
    expect(extractHeadings('## 引用 \\[1\\] 与 \\*星号').map((h) => h.text)).toEqual(['引用 [1] 与 *星号'])
    expect(extractHeadings('## 定界符 `\\( … \\)` 与 `$x_i$`').map((h) => h.text)).toEqual(['定界符 \\( … \\) 与 $x_i$'])
  })
})

describe('shared rules', () => {
  it('finds inline formulas in plain text, skipping code', () => {
    expect(findInlineMath('a $x$ `$y$` \\(z\\) $5 and $6').map((f) => f.tex)).toEqual(['x', 'z'])
  })

  it('matches \\( only with its own closer', () => {
    // `\(a\\b\)`: the escaped backslash pair is not a closer.
    expect(matchInlineMathIn('\\(a\\\\b\\)', 0)?.end).toBe(8)
    expect(matchInlineMathIn('\\(\\)', 0)).toBeNull()
    expect(matchInlineMathIn('\\(open only', 0)).toBeNull()
  })

  it('strips only the outer delimiters of a block', () => {
    expect(blockTex('$$\n\\frac{1}{2}\n$$')).toBe('\\frac{1}{2}')
    expect(blockTex('\\[\nx\n\\]')).toBe('x')
    expect(blockTex('\\begin{equation}x\\end{equation}')).toBe('\\begin{equation}x\\end{equation}')
  })
})

describe('export uses the same rules', () => {
  it('exports every delimiter style as MathML', async () => {
    const html = await markdownToHtml(
      [
        '代点，\\(\\boldsymbol\\xi_{\\mathrm{LB}}^j\\) 为梯度（\\(\\alpha>0\\)），以及 $x_i$。',
        '一次外层更新写为',
        '\\[',
        'x^{j+1} = \\mathrm{LBFGS}_j',
        '\\]',
        '',
        '\\begin{equation}',
        'E = mc^2',
        '\\end{equation}',
        '',
        '| a | b |',
        '| - | - |',
        '| $|x|$ | \\(y_1\\) |',
        '',
        '价格 $5 和 $6，文献\\[1\\]。'
      ].join('\n')
    )
    expect(html.match(/<math/g)?.length).toBe(7)
    expect(html.match(/class="math-block"/g)?.length).toBe(2)
    expect(html).toContain('一次外层更新写为')
    expect(html).toContain('价格 $5 和 $6')
    expect(html).toContain('文献[1]')
    // No raw LaTeX left as visible text (MathML keeps it only as an annotation).
    const visible = html.replace(/<math[\s\S]*?<\/math>/g, '')
    expect(visible).not.toContain('\\(')
    expect(visible).not.toContain('boldsymbol')
    expect(visible).not.toContain('XXPANGMATH')
  })
})
