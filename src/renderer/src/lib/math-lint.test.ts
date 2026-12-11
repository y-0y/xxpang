import { describe, expect, it } from 'vitest'
import { editDistance, suggestCommand } from './latex-commands'
import { canFix, checkTex, explainError, fixTex, stripReferences } from './math-lint'

describe('command suggestions', () => {
  it('suggests the closest command, counting swapped letters as one edit', () => {
    expect(editDistance('alpah', 'alpha')).toBe(1)
    expect(suggestCommand('alpah')).toBe('alpha')
    expect(suggestCommand('farc')).toBe('frac')
    expect(suggestCommand('mathrn')).toBe('mathrm')
    expect(suggestCommand('qwertyuiop')).toBeNull()
  })
})

describe('checkTex', () => {
  it('finds nothing wrong in correct formulas', () => {
    expect(checkTex('\\boldsymbol x_{\\mathrm{LB}}^{j+1}=\\mathrm{LBFGS}_j')).toEqual([])
    expect(checkTex('K_{\\mathrm{Ad}}^{\\max}+\\operatorname{argmax}_x f + \\text{max 值}')).toEqual([])
    expect(checkTex('\\begin{cases} x & x\\ge 0 \\\\ -x & x<0 \\end{cases}')).toEqual([])
    expect(checkTex('\\epsilon + \\maxima')).toHaveLength(1) // \maxima is unknown, but "max" inside it is fine
  })

  it('flags the silent mistakes from the reported document', () => {
    const issues = checkTex('K_{mathrm{LB}}^{max}')
    expect(issues.map((i) => i.severity)).toEqual(['warning', 'warning'])
    expect(issues[0].message).toContain('mathrm{')
    expect(issues[1].message).toContain('\\max')
    expect(checkTex('(alpha>0)')[0].message).toContain('\\alpha')
  })

  it('explains KaTeX errors in Chinese', () => {
    expect(checkTex('\\alpah + 1')[0]).toEqual({ severity: 'error', message: '未知命令 \\alpah，是不是想写 \\alpha？', fixLabel: '\\alpah → \\alpha' })
    expect(checkTex('\\frac{1}{2')[0].message).toBe('缺少右花括号 }（花括号没有成对）')
    expect(checkTex('a}')[0].message).toBe('多余的右花括号 }')
    expect(checkTex('x_1_2')[0].message).toContain('两个下标')
    expect(explainError('KaTeX parse error: Something odd at position 3: abc').text).toBe('公式无法解析：Something odd')
  })

  it('ignores \\label and \\eqref, which the app handles itself', () => {
    expect(checkTex('E=mc^2 \\label{eq:e}')).toEqual([])
    expect(stripReferences('a \\eqref{eq:x} b \\label{l}')).toBe('a  b ')
  })
})

describe('unpaired braces', () => {
  it('offers to close a missing brace (the reported formula)', () => {
    const issues = checkTex('e^{ipi + 1 = 0')
    expect(issues[0]).toMatchObject({ severity: 'error', message: '缺少右花括号 }（花括号没有成对）', fixLabel: '在末尾补上 }' })
    expect(fixTex('e^{ipi + 1 = 0')).toBe('e^{ipi + 1 = 0}')
    expect(canFix('e^{ipi + 1 = 0')).toBe(true)
  })

  it('drops an extra brace, ignores escaped ones, and keeps quote markers last', () => {
    expect(fixTex('a}+b')).toBe('a+b')
    expect(checkTex('a}+b')[0].fixLabel).toBe('删除多余的 }')
    expect(fixTex('\\{x\\}')).toBe('\\{x\\}')
    expect(fixTex('\n> \\frac{1}{2\n> ')).toBe('\n> \\frac{1}{2}\n> ')
  })

  it('leaves balanced formulas alone', () => {
    expect(fixTex('\\frac{1}{2}')).toBe('\\frac{1}{2}')
  })
})

describe('bare Greek letters', () => {
  it('flags short names too, but not inside longer words or commands', () => {
    expect(checkTex('2 pi r')[0].message).toContain('\\pi')
    expect(checkTex('mu + nu')).toHaveLength(2)
    expect(checkTex('\\beta + \\mu')).toEqual([])
    expect(checkTex('\\text{pi}')).toEqual([])
  })
})

describe('fixTex', () => {
  it('adds missing backslashes and corrects misspelled commands', () => {
    expect(fixTex('K_{mathrm{LB}}^{max}')).toBe('K_{\\mathrm{LB}}^{\\max}')
    expect(fixTex('\\alpah+\\betta')).toBe('\\alpha+\\beta')
    expect(fixTex('boldsymbol x + frac{a}{b}')).toBe('\\boldsymbol x + \\frac{a}{b}')
    expect(fixTex('\\text{max} + sin x')).toBe('\\text{max} + \\sin x')
    expect(canFix('\\alpha + 1')).toBe(false)
  })

  it('works on block source with quote markers', () => {
    expect(fixTex('\n> frac{1}{2}\n> alpha\n')).toBe('\n> \\frac{1}{2}\n> \\alpha\n')
  })
})
