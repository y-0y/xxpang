import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { markdownToDocx, type DocxImage } from './docx'

const PNG: DocxImage = {
  data: Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0)),
  ext: 'png',
  width: 800,
  height: 400
}

const SAMPLE = [
  '# 第三章 算法',
  '',
  '设 \\(\\boldsymbol x_{\\mathrm{LB}}^j\\) 为第 \\(j\\) 次迭代点，由式 \\eqref{eq:update} 更新，**粗体** *斜体* `code` [链接](https://example.com)。',
  '一次外层更新写为',
  '\\[',
  'x^{j+1} = \\mathrm{LBFGS}_j(x^j)',
  '\\]',
  '',
  '\\begin{equation}',
  'x_{j+1} = x_j + \\alpha_j p_j \\label{eq:update}',
  '\\end{equation}',
  '',
  '- 第一项 $a^2$',
  '  - 嵌套项',
  '- [x] 已完成',
  '',
  '3. 第三',
  '4. 第四',
  '',
  '> 引用里的 $\\sqrt{2}$',
  '',
  '| 名称 | 公式 |',
  '| :-- | :-: |',
  '| 绝对值 | $|x|$ |',
  '',
  '```python',
  'print("hi")',
  '```',
  '',
  '![示意图|300](fig.png)',
  '',
  '---',
  '',
  '$$',
  '\\frac{1}{2',
  '$$'
].join('\n')

/** Every opened tag is closed in order (enough to catch broken XML from string building). */
function wellFormed(xml: string): boolean {
  const stack: string[] = []
  for (const m of xml.replace(/<\?xml[^>]*\?>/, '').matchAll(/<(\/?)([\w:]+)[^>]*?(\/?)>/g)) {
    const [, closing, name, selfClosing] = m
    if (selfClosing) continue
    if (closing) {
      if (stack.pop() !== name) return false
    } else stack.push(name)
  }
  return stack.length === 0
}

async function build(markdown = SAMPLE) {
  const images: string[] = []
  const bytes = await markdownToDocx(markdown, {
    title: '测试',
    assets: {
      image: async (src) => {
        images.push(src)
        return PNG
      }
    }
  })
  const files = unzipSync(bytes)
  return { files, xml: (name: string) => strFromU8(files[name]), images }
}

describe('markdownToDocx', () => {
  it('writes a complete, well-formed package', async () => {
    const { files, xml } = await build()
    for (const part of ['[Content_Types].xml', '_rels/.rels', 'word/document.xml', 'word/styles.xml', 'word/numbering.xml', 'word/settings.xml', 'word/_rels/document.xml.rels', 'docProps/core.xml', 'word/media/image1.png']) {
      expect(files[part], part).toBeDefined()
    }
    for (const part of Object.keys(files).filter((name) => name.endsWith('.xml') || name.endsWith('.rels'))) {
      expect(wellFormed(xml(part)), part).toBe(true)
    }
  })

  it('writes headings, formatting, links and formulas', async () => {
    const doc = (await build()).xml('word/document.xml')
    expect(doc).toContain('<w:pStyle w:val="Heading1"/>')
    expect(doc).toContain('<w:b/><w:bCs/>')
    expect(doc).toContain('<w:i/><w:iCs/>')
    expect(doc).toContain('Consolas')
    expect(doc).toMatch(/<w:hyperlink r:id="rId\d+">/)
    // 5 inline formulas, 2 display formulas (the broken one stays as red text).
    expect(doc.match(/<m:oMathPara>/g)).toHaveLength(2)
    expect(doc.match(/<m:oMath /g)).toHaveLength(7)
    expect(doc).toContain('\\frac{1}{2')
    expect(doc).toContain('C00000')
  })

  it('preserves highlight colors and underlines in paragraphs and table cells', async () => {
    const md = '段落 ==黄色==、<mark class="green"><u>绿色</u></mark>。\n\n' +
      '| 列一 | 列二 |\n| --- | --- |\n| <mark class="blue">蓝色</mark> | <mark class="red">红色</mark> |'
    const doc = (await build(md)).xml('word/document.xml')
    for (const [color, text] of [['yellow', '黄色'], ['green', '绿色'], ['blue', '蓝色'], ['red', '红色']]) {
      const underline = color === 'green' ? '<w:u w:val="single"/>' : ''
      expect(doc).toContain(`<w:highlight w:val="${color}"/>${underline}</w:rPr><w:t xml:space="preserve">${text}</w:t>`)
    }
  })

  it('numbers equations and resolves references', async () => {
    const doc = (await build()).xml('word/document.xml')
    expect(doc).toContain('<w:t xml:space="preserve">(1)</w:t>')
    expect(doc).not.toContain('\\eqref')
    expect(doc).not.toContain('\\label')
    // The numbered equation sits in a borderless three-column table.
    expect(doc).toMatch(/<w:tbl><w:tblPr><w:tblW w:w="9026" w:type="dxa"\/><w:tblLayout w:type="fixed"\/><w:tblBorders><w:top w:val="nil"\/>/)
  })

  it('makes real lists: bullets, nesting, tasks and numbering that starts where Markdown says', async () => {
    const { xml } = await build()
    const doc = xml('word/document.xml')
    expect(doc).toContain('<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>')
    expect(doc).toContain('<w:numPr><w:ilvl w:val="1"/><w:numId w:val="1"/></w:numPr>')
    expect(doc).toContain('☑ ')
    expect(xml('word/numbering.xml')).toContain('<w:num w:numId="2"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="3"/>')
  })

  it('writes tables with a header row, alignment and formulas in cells', async () => {
    const doc = (await build()).xml('word/document.xml')
    expect(doc).toContain('<w:tblStyle w:val="TableGrid"/>')
    expect(doc).toContain('<w:tblHeader/>')
    expect(doc).toContain('<w:jc w:val="center"/></w:pPr><m:oMath')
    expect(doc).not.toContain('XXPANGMATH')
  })

  it('embeds pictures at their size, capped to the text width', async () => {
    const { xml, images } = await build()
    expect(images).toEqual(['fig.png'])
    const doc = xml('word/document.xml')
    // 300 px wide (from "|300"), 2:1 → 150 px tall, in EMU.
    expect(doc).toContain(`<wp:extent cx="${300 * 9525}" cy="${150 * 9525}"/>`)
    expect(xml('word/_rels/document.xml.rels')).toContain('Target="media/image1.png"')
    const wide = await build('![big](wide.png)')
    expect(wide.xml('word/document.xml')).toMatch(/<wp:extent cx="5731\d{3}"/)
  })

  it('keeps quotes and code in their styles', async () => {
    const doc = (await build()).xml('word/document.xml')
    expect(doc).toContain('<w:pStyle w:val="Quote"/>')
    // The last line of a code block keeps a gap below it.
    expect(doc).toContain('<w:pStyle w:val="Code"/><w:spacing w:after="200"/></w:pPr><w:r><w:t xml:space="preserve">print(&quot;hi&quot;)</w:t>')
  })

  it('falls back to the alt text when a picture cannot be loaded', async () => {
    const bytes = await markdownToDocx('![缺失的图](nope.png)', { title: 't', assets: { image: async () => null } })
    expect(strFromU8(unzipSync(bytes)['word/document.xml'])).toContain('[图片：缺失的图]')
  })
})
