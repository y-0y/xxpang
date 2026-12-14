import { describe, expect, it } from 'vitest'
import { excerptMarkdown, formatExcerpt, insertExcerpt } from './pdf-excerpt'
import { resolveLinkPath } from './paths'

const quote = { page: 2, text: 'First line\n\n<img> & [jump](url)\n> heading' }

describe('PDF excerpts', () => {
  it('quotes every line, escapes HTML and Markdown, and emits a reversible relative page reference', () => {
    const pdf = '/研究/资料/a #和(%) [x].pdf'
    const { body, linked } = excerptMarkdown(pdf, '/研究/笔记/n.md', '/研究', quote)
    expect(linked).toBe(true)
    expect(body).toContain('> First line\n>\n> &lt;img&gt; &amp; \\[jump\\](url)\n> &gt; heading')
    const href = body.match(/\]\(([^)]+)\)$/)?.[1]
    expect(href).toBe('../%E8%B5%84%E6%96%99/a%20%23%E5%92%8C%28%25%29%20%5Bx%5D.pdf#page=2')
    expect(resolveLinkPath('/研究/笔记', href!)).toBe(pdf)
  })
  it('uses workspace-relative segments for Windows, UNC and the POSIX root', () => {
    for (const [pdf, note, root, link] of [
      ['C:/NOTES/Papers/a.pdf','c:/notes/Daily/n.md','C:/notes','../Papers/a.pdf'],
      ['\\\\host\\share\\papers\\a.pdf','\\\\host\\share\\n.md','\\\\host\\share','papers/a.pdf'],
      ['/a.pdf','/n.md','/','a.pdf']
    ]) expect(excerptMarkdown(pdf,note,root,quote).body).toContain('](' + link + '#page=2)')
  })
  it('does not publish external directories, unsaved locations, or paths with traversal', () => {
    for (const [pdf, note, root] of [
      ['/vault2/private/a.pdf','/vault/n.md','/vault'], ['/vault/a.pdf','/vault2/private/n.md','/vault'],
      ['/vault/a.pdf',null,'/vault'], ['/vault/a.pdf','/vault/n.md',null],
      ['/vault/private/../../secrets/a.pdf','/vault/n.md','/vault']
    ] as const) {
      const result = excerptMarkdown(pdf, note, root, quote)
      expect(result.linked).toBe(false)
      expect(result.body).toMatch(/来源：a\.pdf · 第 2 页$/)
      expect(result.body).not.toMatch(/vault|private|secrets|#page=/)
    }
  })
  it('inserts a standalone block, preserving content on both sides without accumulating blank lines', () => {
    expect(insertExcerpt('AB', 1, '> Q')).toBe('A\n\n> Q\n\nB')
    expect(insertExcerpt('A\n\nB', 3, '> Q')).toBe('A\n\n> Q\n\nB')
    expect(insertExcerpt('A\n', 2, '> Q')).toBe('A\n\n> Q\n')
    expect(insertExcerpt('', 0, '> Q')).toBe('> Q\n')
  })
})

describe('Markdown excerpts', () => {
  it('links the source itself, not an inferred section or guessed page', () => {
    const file = '/仓库/原文/样本 #(1).md'
    const result = formatExcerpt({ kind: 'markdown', path: file }, '/仓库/笔记/分析.md', '/仓库', '相同标题下的两行\n请核对原文')
    expect(result.linked).toBe(true)
    const href = result.body.match(/\]\(([^)]+)\)$/)?.[1]
    expect(href).not.toContain('#')
    expect(resolveLinkPath('/仓库/笔记', href!)).toBe(file)
    expect(result.body.startsWith('> 相同标题下的两行\n> 请核对原文\n>\n> 来源：')).toBe(true)
  })
  it('falls back to a plain source label for unsaved source, scratch target and outside files', () => {
    for (const [path, note, name] of [
      [null, '/资料/收件箱.md', '未命名文稿'],
      ['/私人/卷宗/摘要.md', '/资料/收件箱.md', '摘要.md'],
      ['/资料/摘要.md', null, '摘要.md'],
      ['/资料/摘要.md', '/私人/卷宗/笔记.md', '摘要.md']
    ] as const) {
      expect(formatExcerpt({ kind: 'markdown', path }, note, '/资料', '样本')).toEqual({
        linked: false, body: '> 样本\n>\n> 来源：' + name
      })
    }
  })
})
