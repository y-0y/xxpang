import { describe, expect, it } from 'vitest'
import { cleanMarkdownAnchors, countMarkdownAnchors, countMarkdownMarks, planBatchClean } from './anchor-clean'
import { extractHeadings, findHeading } from './outline'

describe('cleanMarkdownAnchors', () => {
  it('removes standalone <a id> lines above headings and updates TOC links to native GFM slugs', () => {
    const input = [
      '# 实验指南',
      '',
      '## 目录',
      '- [1. 5分钟核心思路](#1-key-ideas-in-5-minutes)',
      '- [2. 环境准备与检查](#2-environment-setup)',
      '',
      '<a id="1-key-ideas-in-5-minutes"></a>',
      '',
      '## 1. 5分钟核心思路',
      '',
      '正文第一段。',
      '',
      '<a id="2-environment-setup"></a>',
      '---',
      '## 2. 环境准备与检查',
      '',
      '正文第二段。'
    ].join('\n')

    expect(countMarkdownAnchors(input)).toBe(2)
    const result = cleanMarkdownAnchors(input)
    expect(result.changed).toBe(true)
    expect(result.anchorsRemoved).toBe(2)
    expect(result.linksUpdated).toBe(2)
    expect(result.text).toBe(
      [
        '# 实验指南',
        '',
        '## 目录',
        '- [1. 5分钟核心思路](#1-5分钟核心思路)',
        '- [2. 环境准备与检查](#2-环境准备与检查)',
        '',
        '## 1. 5分钟核心思路',
        '',
        '正文第一段。',
        '',
        '---',
        '## 2. 环境准备与检查',
        '',
        '正文第二段。'
      ].join('\n')
    )

    // Verify that the updated links resolve to the right headings via findHeading.
    const headings = extractHeadings(result.text)
    expect(findHeading(headings, '#1-5分钟核心思路')?.text).toBe('1. 5分钟核心思路')
    expect(findHeading(headings, '#2-环境准备与检查')?.text).toBe('2. 环境准备与检查')
  })

  it('handles inline <a id> inside headings and <a name> below headings', () => {
    const input = [
      '- [第一节](#sec-1)',
      '- [第二节](#sec-2)',
      '',
      '## <a id="sec-1"></a> 第一节',
      '',
      '## 第二节',
      '<a name="sec-2"></a>',
      '',
      '内容'
    ].join('\n')

    const result = cleanMarkdownAnchors(input)
    expect(result.anchorsRemoved).toBe(2)
    expect(result.linksUpdated).toBe(2)
    expect(result.text).toBe(
      ['- [第一节](#第一节)', '- [第二节](#第二节)', '', '## 第一节', '', '## 第二节', '', '内容'].join('\n')
    )
  })

  it('removes standalone and multi-line <!-- … --> comments while preserving code blocks and inline code', () => {
    const input = [
      '## 路由示例',
      '',
      '<!-- source: examples/ch02-routing/app/main.py -->',
      '```python',
      'app = FastAPI()  # <!-- keep inside fence -->',
      '```',
      '',
      '<!--',
      'multi-line draft note',
      '-->',
      '',
      '行内 `<!-- keep inline code -->` 与 <!-- 隐藏备注 --> 正文。'
    ].join('\n')

    expect(countMarkdownMarks(input)).toEqual({ anchors: 0, comments: 3, total: 3 })
    const result = cleanMarkdownAnchors(input)
    expect(result.commentsRemoved).toBe(3)
    expect(result.text).toBe(
      [
        '## 路由示例',
        '',
        '```python',
        'app = FastAPI()  # <!-- keep inside fence -->',
        '```',
        '',
        '行内 `<!-- keep inline code -->` 与 正文。'
      ].join('\n')
    )
  })
})

describe('cleanMarkdownAnchors defects', () => {
  it('never touches code fences nested in lists or block quotes', () => {
    const input = ['- 步骤', '    - 子步骤', '', '      ```bash', '      <!-- keep -->', '      # not a heading', '      ```', '', '> ```', '> <a id="x"></a>', '> ```'].join('\n')
    const result = cleanMarkdownAnchors(input)
    expect(result.changed).toBe(false)
    expect(countMarkdownMarks(input).total).toBe(0)
  })

  it('keeps an anchor that a link still needs when no heading can replace it', () => {
    const input = ['[跳转](#tip)', '', '<a id="tip"></a>', '', '普通段落', '', '<a id="unused"></a>', '', '尾段'].join('\n')
    const result = cleanMarkdownAnchors(input)
    expect(result.text).toBe(['[跳转](#tip)', '', '<a id="tip"></a>', '', '普通段落', '', '尾段'].join('\n'))
    expect(result.anchorsRemoved).toBe(1)
  })

  it('keeps anchors other files link to', () => {
    const input = ['<a id="tip"></a>', '', '段落'].join('\n')
    expect(cleanMarkdownAnchors(input, { externalRefs: new Set(['tip']) }).changed).toBe(false)
  })

  it('does not merge two paragraphs when a comment line between them is removed', () => {
    expect(cleanMarkdownAnchors('第一段\n<!-- note -->\n第二段').text).toBe('第一段\n\n第二段')
    expect(cleanMarkdownAnchors('第一段\n<!--\nnote\n-->\n第二段').text).toBe('第一段\n\n第二段')
    expect(cleanMarkdownAnchors('第一段\n<!-- note -->\n- 列表').text).toBe('第一段\n- 列表')
  })

  it('joins tight text without inserting a space and keeps indentation', () => {
    expect(cleanMarkdownAnchors('中<!--x-->文').text).toBe('中文')
    expect(cleanMarkdownAnchors('见<a id="k"></a>此处').text).toBe('见此处')
    expect(cleanMarkdownAnchors('a <!--x--> b').text).toBe('a b')
    expect(cleanMarkdownAnchors('- item\n  <!-- c --> continued').text).toBe('- item\n  continued')
    expect(cleanMarkdownAnchors('## 标题 <a id="old"></a>').text).toBe('## 标题')
  })

  it('handles a multi-line comment whose end line has trailing text, and leaves an unclosed one alone', () => {
    expect(cleanMarkdownAnchors('<!--\nx\n--> tail\n\npara').text).toBe('tail\n\npara')
    const unclosed = '<!-- start\nno end\n\n<a id="z"></a>\n\ntext'
    expect(cleanMarkdownAnchors(unclosed).changed).toBe(false)
    expect(countMarkdownMarks(unclosed).total).toBe(0)
  })

  it('leaves comments alone, including anchors inside them, when comment cleaning is off', () => {
    const input = '<!--\n<a id="z"></a>\n-->\n\n## <a id="old"></a>标题'
    expect(cleanMarkdownAnchors(input, { comments: false }).text).toBe('<!--\n<a id="z"></a>\n-->\n\n## 标题')
  })

  it('rewrites reference definitions, angle-bracket links and href attributes', () => {
    const input = ['[目录][r] [t](<#old>) <a href="#old">t</a>', '', '[r]: #old', '', '## <a id="old"></a>新标题'].join('\n')
    const result = cleanMarkdownAnchors(input)
    expect(result.text).toBe(['[目录][r] [t](<#新标题>) <a href="#新标题">t</a>', '', '[r]: #新标题', '', '## 新标题'].join('\n'))
    expect(result.linksUpdated).toBe(3)
  })

  it('rewrites links into other files through linkedMap', () => {
    const input = '[见](other.md#old) [本](#x) [外](https://a.com/#old)'
    const result = cleanMarkdownAnchors(input, { linkedMap: (p) => (p === 'other.md' ? new Map([['old', '新标题']]) : undefined) })
    expect(result.text).toBe('[见](other.md#新标题) [本](#x) [外](https://a.com/#old)')
  })

  it('keeps CRLF line endings', () => {
    expect(cleanMarkdownAnchors('a\r\n<!-- c -->\r\n\r\nb').text).toBe('a\r\n\r\nb')
  })

  const corpus = [
    '中<!--x-->文\n\n<!--\nmulti\n-->\n\n## <a id="a1"></a>标题\n\n[t](#a1)',
    '- [一](#s1)\n\n<a id="s1"></a>\n## 一\n\n第一段\n<!-- c -->\n第二段\n\n<a id="free"></a>\n\n[k](#free)',
    '<!--\nx\n--> tail\n\n```\n<!-- keep -->\n```\n\n行内 `<!-- code -->` 与 <!-- 备注 --> 正文'
  ]

  it.each(corpus)('is idempotent and its counts match what it cleans (%#)', (input) => {
    const once = cleanMarkdownAnchors(input)
    expect(cleanMarkdownAnchors(once.text).changed).toBe(false)
    const counts = countMarkdownMarks(input)
    expect(counts.anchors).toBe(once.anchorsRemoved)
    expect(counts.comments).toBe(once.commentsRemoved)
  })
})

describe('planBatchClean', () => {
  const resolve = (from: string, link: string) => (link.startsWith('/') ? link : from.replace(/[^/]*$/, '') + link)

  it('rewrites cross-file links and keeps anchors that other files need', () => {
    const files = [
      { path: '/w/a.md', text: '## <a id="old"></a>新标题\n\n<a id="tip"></a>\n\n段落' },
      { path: '/w/b.md', text: '[去](a.md#old) [提示](a.md#tip)' }
    ]
    const plan = planBatchClean(files, resolve)
    const byPath = Object.fromEntries(plan.map((p) => [p.path, p.result.text]))
    expect(byPath['/w/a.md']).toBe('## 新标题\n\n<a id="tip"></a>\n\n段落')
    expect(byPath['/w/b.md']).toBe('[去](a.md#新标题) [提示](a.md#tip)')
  })

  it('lists only files that change', () => {
    const plan = planBatchClean([{ path: '/w/a.md', text: '干净' }, { path: '/w/b.md', text: 'x <!-- c -->' }], resolve)
    expect(plan.map((p) => p.path)).toEqual(['/w/b.md'])
  })
})
