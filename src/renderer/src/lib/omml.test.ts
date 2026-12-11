import { describe, expect, it } from 'vitest'
import { ommlForHtml, texToOmml, wordHtmlFormula } from './omml'

/** OMML without the namespace declaration, for readable assertions. */
const omml = (tex: string, display = false) => texToOmml(tex, display).replace(/ xmlns:m="[^"]*"/, '')
const run = (text: string, sty?: string) => `<m:r>${sty ? `<m:rPr><m:sty m:val="${sty}"/></m:rPr>` : ''}<m:t xml:space="preserve">${text}</m:t></m:r>`

describe('texToOmml: symbols', () => {
  it('keeps variables italic, numbers and function names upright', () => {
    // Word italicises only letters inside a run, so "x+" can share one.
    expect(omml('x+2')).toBe(`<m:oMath>${run('x+')}${run('2', 'p')}</m:oMath>`)
    expect(omml('\\sin x')).toBe(`<m:oMath>${run('sin', 'p')}${run('x')}</m:oMath>`)
    expect(omml('\\mathrm{LB}')).toContain(run('LB', 'p'))
    expect(omml('\\boldsymbol x')).toContain(run('x', 'bi'))
    expect(omml('\\mathbf{A}')).toContain(run('A', 'b'))
  })

  it('writes \\mathbb, \\mathcal, \\mathfrak as their Unicode letters', () => {
    expect(omml('\\mathbb{R}')).toContain(run('ℝ', 'p'))
    expect(omml('\\mathbb{E}')).toContain(run('𝔼', 'p'))
    expect(omml('\\mathcal{L}')).toContain(run('ℒ', 'p'))
    expect(omml('\\mathfrak{g}')).toContain(run('𝔤', 'p'))
  })

  it('keeps text as normal text and escapes XML', () => {
    expect(omml('\\text{最大值}')).toContain('<m:r><m:rPr><m:nor/></m:rPr><m:t xml:space="preserve">最大值</m:t></m:r>')
    expect(omml('a<b')).toContain(run('a&lt;b'))
    expect(omml('a \\& b')).toContain('&amp;')
  })

  it('merges neighbouring runs of the same style', () => {
    expect(omml('\\mathrm{LBFGS}_j')).toContain(run('LBFGS', 'p'))
    expect(omml('ab')).toBe(`<m:oMath>${run('ab')}</m:oMath>`)
    expect(omml('a\\mathrm{b}')).toBe(`<m:oMath>${run('a')}${run('b', 'p')}</m:oMath>`)
  })

  it('drops invisible operators and negative spaces, keeps ordinary spacing', () => {
    expect(omml('\\exp\\!\\left( x \\right)')).not.toMatch(/[\u2061-\u2064]/)
    expect(omml('\\int_0^{2\\pi}\\!\\!\\int_0^R r\\,dr')).not.toMatch(/[\u2061-\u2064]/)
    expect(omml('\\int_0^{2\\pi}\\!\\!\\int_0^R r\\,dr')).toMatch(/<m:e><m:nary>/)
    expect(omml('a\\quad b')).toMatch(/<m:sty m:val="p"\/><\/m:rPr><m:t xml:space="preserve">\s+<\/m:t>/)
  })

  it('produces only valid style values', () => {
    for (const tex of ['\\mathrm{LB}', '|x|', '\\mathbb{R}', '\\boldsymbol\\xi', '\\text{a}', '\\operatorname{argmax}']) {
      expect(omml(tex)).not.toMatch(/m:val="undefined"/)
    }
  })
})

describe('texToOmml: structures', () => {
  it('converts fractions, roots, scripts', () => {
    expect(omml('\\frac{a}{b}')).toContain('<m:f><m:num>')
    expect(omml('\\binom{n}{k}')).toContain('<m:type m:val="noBar"/>')
    expect(omml('\\sqrt{2}')).toContain('<m:degHide m:val="on"/>')
    expect(omml('\\sqrt[3]{x}')).toContain('<m:deg>')
    expect(omml('x_i^2')).toContain('<m:sSubSup>')
  })

  it('makes n-ary operators with limits and a body', () => {
    const sum = omml('\\sum_{i=1}^n i^2', true)
    expect(sum).toContain('<m:nary><m:naryPr><m:chr m:val="∑"/><m:limLoc m:val="undOvr"/></m:naryPr>')
    expect(sum).toMatch(/<m:e><m:sSup>/)
    expect(omml('\\int_0^1 x\\,dx')).toContain('<m:chr m:val="∫"/><m:limLoc m:val="subSup"/>')
  })

  it('makes stretchy delimiters for \\left \\right, matrices and cases', () => {
    expect(omml('\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}')).toContain('<m:d><m:dPr><m:begChr m:val="("/><m:endChr m:val=")"/></m:dPr><m:e><m:m>')
    expect(omml('\\begin{cases} x & x\\ge 0 \\\\ -x & x<0 \\end{cases}')).toContain('<m:begChr m:val="{"/><m:endChr m:val=""/>')
    expect(omml('\\left( a + \\left[ b \\right] \\right)').match(/<m:d>/g)).toHaveLength(2)
    expect(omml('\\left\\{ x \\middle| x>0 \\right\\}')).toContain('<m:sepChr m:val="|"/>')
  })

  it('makes accents, bars and braces', () => {
    expect(omml('\\hat{x}')).toContain('<m:acc><m:accPr><m:chr m:val="\u0302"/>')
    expect(omml('\\vec{v}')).toContain('<m:chr m:val="\u20d7"/>')
    expect(omml('\\overline{AB}')).toContain('<m:bar><m:barPr><m:pos m:val="top"/>')
    expect(omml('\\underbrace{a+b}_{n}')).toContain('<m:groupChr>')
    // Display style puts the limit underneath; inline (like LaTeX) beside.
    expect(omml('\\lim_{h\\to 0} f', true)).toContain('<m:limLow>')
    expect(omml('\\lim_{h\\to 0} f')).toContain('<m:sSub>')
  })

  it('aligns rows of align environments and drops equation numbers', () => {
    const align = omml('\\begin{align}a&=b\\\\c&=d\\end{align}', true)
    expect(align).toContain('<m:mcJc m:val="right"/>')
    expect(align).toContain('<m:mcJc m:val="left"/>')
    expect(align.match(/<m:mr>/g)).toHaveLength(2)
  })

  it('handles the formulas of the reported document', () => {
    const lbfgs = omml('\\boldsymbol x_{\\mathrm{LB}}^{j+1}=\\mathrm{LBFGS}_j\\left(\\boldsymbol x_{\\mathrm{LB}}^j,\\boldsymbol\\xi_{\\mathrm{LB}}^j\\right)', true)
    expect(lbfgs).toContain('<m:d>')
    expect(lbfgs).toContain(run('LBFGS', 'p'))
    expect(lbfgs).toContain(run('ξ', 'bi'))
    expect(omml('\\delta_Z^n=\\frac{|Z_n-Z_{n-1}|}{\\max\\{1,|Z_{n-1}|\\}}', true)).toContain(run('max', 'p'))
  })
})

describe("Word's HTML flavour", () => {
  it('has no namespaces or m:t, italicises letters only', () => {
    const html = ommlForHtml(texToOmml('x+2', false))
    expect(html).not.toContain('xmlns')
    expect(html).not.toContain('<m:t')
    expect(html).toContain(`<i><span style='font-family:"Cambria Math",serif'><m:r>x</m:r></span></i>`)
    expect(html).toContain(`<span style='font-family:"Cambria Math",serif'><m:r>2</m:r></span>`)
  })

  it('keeps < and > intact while italicising letters around them', () => {
    const html = ommlForHtml(texToOmml('\\alpha>0, x<y', false))
    expect(html).toContain('<m:r>&gt;</m:r>')
    expect(html).toContain('<m:r>&lt;</m:r>')
    expect(html).not.toMatch(/<m:r>gt<\/m:r>|<m:r>lt<\/m:r>/)
  })

  it('writes plain bars for |x| and \\|x\\|', () => {
    expect(omml('|x|+\\|y\\|')).toContain('|')
    expect(omml('|x|+\\|y\\|')).not.toMatch(/[∣∥]/)
    expect(omml('\\|y\\|')).toContain('‖')
  })

  it('keeps function names upright and bold symbols bold', () => {
    const html = ommlForHtml(texToOmml('\\sin x + \\boldsymbol y', false))
    expect(html).toContain(`<span style='font-family:"Cambria Math",serif'><m:r>sin</m:r></span>`)
    expect(html).toContain(`<b><i><span style='font-family:"Cambria Math",serif'><m:r>y</m:r></span></i></b>`)
  })

  it('keeps an invalid formula as its TeX instead of failing', () => {
    expect(wordHtmlFormula('\\frac{1}{2', true)).toBe(`<span style='color:#c00;font-family:Consolas,monospace'>\\frac{1}{2</span>`)
  })

  it('wraps formulas in the conditional comment Word looks for, with the TeX as fallback', () => {
    const inline = wordHtmlFormula('a<b', false)
    expect(inline.startsWith('<!--[if gte msEquation 12]><m:oMath>')).toBe(true)
    expect(inline).toContain('<![if !msEquation]><span>a&lt;b</span><![endif]>')
    expect(wordHtmlFormula('x', true)).toContain('<m:oMathPara><m:oMath>')
  })
})
