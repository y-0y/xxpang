import { describe, expect, it } from 'vitest'
import { THEMES } from '../theme/themes'
import { escapeHtml, folderUrl, markdownToHtml, renderDocument } from './export-html'

describe('markdownToHtml diagrams', () => {
  const doc = '```mermaid\ngraph TD\nA-->B\n```\n\n```plantuml\nA -> B\n```\n\n```mermaid\nbroken\n```\n'

  it('keeps diagram blocks as code without a renderer', async () => {
    const html = await markdownToHtml(doc)
    expect(html).toContain('graph TD')
    expect(html).not.toContain('<figure')
  })

  it('embeds rendered diagrams and falls back to code on errors', async () => {
    const html = await markdownToHtml(doc, async (kind, code) =>
      code === 'broken' ? { ok: false, error: 'Parse error on line 1\nmore' } : { ok: true, svg: `<svg data-kind="${kind}"></svg>` }
    )
    expect(html).toContain('<figure class="diagram"><svg data-kind="mermaid"></svg></figure>')
    expect(html).toContain('<figure class="diagram"><img alt="PlantUML" src="data:image/svg+xml;charset=utf-8,')
    expect(html).toContain('Mermaid（无法渲染：Parse error on line 1）')
    expect(html).toContain('<code>broken</code>')
  })
})

describe('markdownToHtml', () => {
  it('exports highlights as <mark> with their color', async () => {
    const html = await markdownToHtml('读 ==重点== 与 <mark class="green">绿色</mark>，`==代码==`')
    expect(html).toContain('<mark>重点</mark>')
    expect(html).toContain('<mark class="green">绿色</mark>')
    expect(html).toContain('<code>==代码==</code>')
    const doc = await renderDocument('x', { title: 't', theme: THEMES[0], fontFamily: 'serif', codeFontFamily: 'monospace', fontSize: 16, lineHeight: 1.6, background: true, contentWidth: 900 })
    expect(doc).toContain('mark.green')
  })

  it('exports the Obsidian image width (|320) as the <img> width, not as alt text', async () => {
    expect(await markdownToHtml('![图|320](a.png)')).toContain('<img src="a.png" alt="图" width="320">')
    expect(await markdownToHtml('![图|300x200](a.png "标题")')).toContain('<img src="a.png" alt="图" title="标题" width="300">')
    expect(await markdownToHtml('![图](a.png)')).toContain('<img src="a.png" alt="图">')
  })

  it('renders bold next to CJK punctuation', async () => {
    const html = await markdownToHtml('**知识库组与 DDG 组没有差别。**同一生成模型')
    expect(html).toContain('<strong>知识库组与 DDG 组没有差别。</strong>同一生成模型')
  })

  it('renders GFM tables, task lists and strikethrough', async () => {
    const html = await markdownToHtml('| a | b |\n|---|---|\n| 1 | 2 |\n\n- [x] done\n- [ ] todo\n\n~~gone~~')
    expect(html).toContain('<table>')
    expect(html).toMatch(/<td[^>]*>1<\/td>/)
    expect(html).toMatch(/<input[^>]*checked[^>]*type="checkbox"|<input[^>]*type="checkbox"[^>]*checked/)
    expect(html).toContain('<del>gone</del>')
  })

  it('highlights fenced code and escapes it', async () => {
    const html = await markdownToHtml('```js\nconst a = "<b>"\n```')
    expect(html).toContain('<span class="code-label">js</span>')
    expect(html).toContain('<span class="tok-keyword">const</span>')
    expect(html).toContain('&lt;b&gt;')
  })
})

describe('renderDocument', () => {
  it('builds a themed standalone document with scripts disabled', async () => {
    const theme = THEMES.find((theme) => theme.id === 'wasp-light')!
    const html = await renderDocument('# Title', {
      title: 'A <title>',
      theme,
      fontFamily: 'serif',
      codeFontFamily: 'monospace',
      fontSize: 16,
      lineHeight: 1.6,
      background: true,
      contentWidth: 900,
      baseHref: folderUrl('C:\\notes\\笔记')
    })
    expect(html).toContain("script-src 'none'")
    expect(html).toContain('<title>A &lt;title&gt;</title>')
    expect(html).toContain(`--heading: ${theme.markdown!.heading}`)
    expect(html).toContain('<base href="file:///C:/notes/%E7%AC%94%E8%AE%B0/">')
    expect(html).toContain('<h1>Title</h1>')
  })

  it('escapes attribute characters', () => {
    expect(escapeHtml(`"'<>&`)).toBe('&quot;&#39;&lt;&gt;&amp;')
  })

  it('makes POSIX folder URLs', () => {
    expect(folderUrl('/home/u/my notes')).toBe('file:///home/u/my%20notes/')
  })
})

describe('wikilinks in export', () => {
  it('exports [[note|alias]] as its visible text', async () => {
    const { markdownToHtml } = await import('./export-html')
    const html = await markdownToHtml('- [[英语六级]] and [[长难句|难句]] and [[Topic#Part]]')
    expect(html).toContain('<span class="wikilink">英语六级</span>')
    expect(html).toContain('<span class="wikilink">难句</span>')
    expect(html).toContain('<span class="wikilink">Topic › Part</span>')
    expect(html).not.toContain('[[')
  })
})

describe('math and pictures in export', () => {
  it('exports formulas as MathML, prices stay text', async () => {
    const { markdownToHtml } = await import('./export-html')
    const html = await markdownToHtml('质能 $E=mc^2$，costs $5 and $6.\n\n$$\n\frac{1}{2}\n$$\n')
    expect(html).toContain('<math')
    expect(html).toContain('class="math-block"')
    expect(html).toContain('costs $5 and $6')
    expect(html).not.toContain('$E=mc^2$')
  })
})

describe('export looks', () => {
  const base = { title: 't', fontFamily: 'serif', codeFontFamily: 'monospace', fontSize: 16, lineHeight: 1.6, background: true, contentWidth: 900 }
  const sujian = THEMES.find((t) => t.id === 'sujian-light')!

  it('draws tables in the chosen style', async () => {
    const grid = await renderDocument('| a | b |\n| - | - |\n| 1 | 2 |', { ...base, theme: THEMES[0], tableStyle: 'grid' })
    expect(grid).toMatch(/th \+ th \{[^}]*border-left/)
    const card = await renderDocument('x', { ...base, theme: THEMES[0] })
    expect(card).not.toMatch(/th \+ th \{[^}]*border-left/)
  })

  it("follows the theme's heading style", async () => {
    expect(await renderDocument('# x', { ...base, theme: sujian })).toContain('content: "H1"')
    expect(await renderDocument('# x', { ...base, theme: THEMES[0] })).not.toContain('content: "H1"')
  })

  it('exports the Sakura Cream divider and bubble quote', async () => {
    const theme = THEMES.find((t) => t.id === 'sakura-cream')!
    const md = '> A note\n\n---'
    const sakura = await renderDocument(md, { ...base, theme })
    expect(sakura).toMatch(/hr::after \{[^}]*radial-gradient/)
    expect(sakura).toContain('blockquote { border-top-left-radius: 18px;')
    const sage = await renderDocument(md, { ...base, theme: THEMES[0] })
    expect(sage).not.toMatch(/hr::after \{[^}]*radial-gradient/)
  })

  it('keeps short CJK labels on one line, lets long cells wrap', async () => {
    const html = await markdownToHtml('| 编号 | 预期要解释的机制和原因 |\n| :-- | --- |\n| T1 | 很长的一段说明文字 |')
    expect(html).toMatch(/<th[^>]*class="cell-short"[^>]*>编号<\/th>/)
    expect(html).toMatch(/<td[^>]*class="cell-short"[^>]*>T1<\/td>/)
    expect(html).toMatch(/<th>预期要解释的机制和原因<\/th>/)
    const doc = await renderDocument('x', { ...base, theme: THEMES[0] })
    expect(doc).toContain('.cell-short { white-space: nowrap; }')
  })

  it('keeps a whole label column on one line beside a long column', async () => {
    const html = await markdownToHtml(
      '| 标签 | 含义 |\n| --- | --- |\n| I（Insightful） | 与某个专家论点观点相同，或通过同一关注点或质量属性支持决策；只提到同一组件不算。 |\n| M（Misleading） | 主要论断错误。 |'
    )
    expect(html).toMatch(/<td class="cell-short">M（Misleading）<\/td>/)
    expect(html).toMatch(/<td class="cell-short">I（Insightful）<\/td>/)
    expect(html).not.toMatch(/class="cell-short">与某个专家/)
  })

  it('keeps short table cells whole (no letter-by-letter wrapping)', async () => {
    const doc = await renderDocument('x', { ...base, theme: THEMES[0] })
    expect(doc).toMatch(/table \{[^}]*overflow-wrap: break-word/)
  })
})

