import { describe, expect, it } from 'vitest'
import { activeHeadingIndex, extractHeadings, findHeading, headingSlug, plainHeadingText } from './outline'

describe('extractHeadings', () => {
  it('finds ATX and setext headings and skips code fences', () => {
    const doc = [
      '# 知识库替换 DDG 对照实验报告',
      '',
      '```md',
      '# not a heading',
      '```',
      '## 0. **结论**',
      'Setext Title',
      '============',
      'para',
      '---',
      '### `code` and [link](x) ###'
    ].join('\n')
    expect(extractHeadings(doc).map((h) => [h.level, h.text, h.line])).toEqual([
      [1, '知识库替换 DDG 对照实验报告', 1],
      [2, '0. 结论', 6],
      [1, 'Setext Title', 7],
      [2, 'para', 9],
      [3, 'code and link', 11]
    ])
  })

  it('records line offsets for navigation', () => {
    const doc = 'intro\n## Two'
    expect(extractHeadings(doc)[0].from).toBe(6)
  })

  it('ignores bullets and empty markers', () => {
    expect(extractHeadings('- item\n---\n#\n#nospace')).toEqual([])
  })

  it('ignores formulas and standalone = / - lines inside display math blocks', () => {
    const doc = [
      '## 四、作业3：线性方程组的直接法与迭代法',
      '',
      '$$',
      'e^{At}=\\cosh t\\,I+\\sinh t\\,A',
      '=',
      'e^{At}=\\cos t\\,I+\\sin t\\,A',
      '-',
      '\\begin{pmatrix}',
      '1 & 0',
      '\\end{pmatrix}',
      '=',
      '\\begin{pmatrix}x_1\\\\x_2\\\\x_3\\end{pmatrix}',
      '$$',
      '',
      '\\[',
      'x(t)=e^{At}x(0)',
      '=',
      '0',
      '\\]',
      '',
      '\\begin{pmatrix}x_1\\\\x_2\\\\x_3\\end{pmatrix}',
      '=',
      '',
      '> $$',
      '> y = Ax',
      '> =',
      '> b',
      '> $$',
      '',
      '### 延伸题5：利用 $A^2 = I$ 求矩阵指数'
    ].join('\n')
    expect(extractHeadings(doc).map((h) => [h.level, h.text])).toEqual([
      [2, '四、作业3：线性方程组的直接法与迭代法'],
      [3, '延伸题5：利用 $A^2 = I$ 求矩阵指数']
    ])
  })

  it('ignores YAML frontmatter at the start of a document', () => {
    const doc = ['---', 'title: 矩阵分析', 'tags: [math]', '---', '', '# 正文标题'].join('\n')
    expect(extractHeadings(doc).map((h) => [h.level, h.text, h.line])).toEqual([[1, '正文标题', 6]])
  })
})

describe('helpers', () => {
  it('strips inline markup', () => {
    expect(plainHeadingText('*em* and __strong__ and snake_case')).toBe('em and strong and snake_case')
  })

  it('picks the heading containing a line', () => {
    const headings = extractHeadings('# A\ntext\n## B\ntext')
    expect(activeHeadingIndex(headings, 1)).toBe(0)
    expect(activeHeadingIndex(headings, 4)).toBe(1)
    expect(activeHeadingIndex([], 4)).toBe(-1)
  })
})

describe('heading anchors', () => {
  it('slugs headings the way generated tables of contents do', () => {
    expect(headingSlug('1. HTTP 方法的语义与幂等性')).toBe('1-http-方法的语义与幂等性')
    expect(headingSlug('4. 请求体、请求头与 Cookie')).toBe('4-请求体请求头与-cookie')
    expect(headingSlug('学习目标与前置条件')).toBe('学习目标与前置条件')
    expect(headingSlug('What’s new? (v2)')).toBe('whats-new-v2')
  })

  const doc = '# 目录\n\n## 学习目标与前置条件\n\n## 1. HTTP 方法的语义与幂等性\n\n## 练习\n\n### 练习\n\n## 7. 响应模型、状态码、响应头与 OpenAPI 文档\n'
  const headings = extractHeadings(doc)

  it('finds the heading a #fragment names, decoded or not', () => {
    expect(findHeading(headings, '#学习目标与前置条件')?.line).toBe(3)
    expect(findHeading(headings, '1-http-方法的语义与幂等性')?.line).toBe(5)
    expect(findHeading(headings, encodeURIComponent('1-http-方法的语义与幂等性'))?.line).toBe(5)
    expect(findHeading(headings, '7-响应模型状态码响应头与-openapi-文档')?.line).toBe(11)
  })

  it('numbers repeated headings like GitHub', () => {
    expect(findHeading(headings, '练习')?.line).toBe(7)
    expect(findHeading(headings, '练习-1')?.line).toBe(9)
  })

  it('falls back to letters and digits only, and reports misses', () => {
    expect(findHeading(headings, '1.-HTTP-方法的语义与幂等性')?.line).toBe(5)
    expect(findHeading(headings, 'no-such-heading')).toBeNull()
    expect(findHeading(headings, '')).toBeNull()
  })

  it('resolves explicit <a id="…"></a> anchors placed above or inside headings', () => {
    const anchored = [
      '<a id="1-key-ideas-in-5-minutes"></a>',
      '',
      '## 1. 5分钟核心概念',
      '',
      '## <a id="2-setup"></a> 2. 环境配置'
    ].join('\n')
    const list = extractHeadings(anchored)
    expect(list.map((h) => h.text)).toEqual(['1. 5分钟核心概念', '2. 环境配置'])
    expect(findHeading(list, '#1-key-ideas-in-5-minutes')?.line).toBe(3)
    expect(findHeading(list, '#2-setup')?.line).toBe(5)
  })
})

describe('highlighted headings', () => {
  it('shows heading text without highlight markers', () => {
    const headings = extractHeadings('## ==重点== 与 <mark class="red">风险</mark>\n')
    expect(headings[0].text).toBe('重点 与 风险')
  })
})
