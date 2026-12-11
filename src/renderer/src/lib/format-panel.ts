/**
 * The Aa panel: every format and insert, laid out like the format panels of
 * Apple Notes or Pages instead of one long list. Paragraph styles are a row
 * of buttons, inline styles and blocks are icon rows, highlights are color
 * swatches, inserts are labeled tiles, and the rarer formula tools are text
 * rows at the bottom. Each button names itself in a tooltip with its key.
 */

export type PanelGlyph =
  | { text: string; style?: 'bold' | 'italic' | 'strike' | 'underline' | 'mono' }
  | { icon: string }
  | { swatch: 'yellow' | 'green' | 'blue' | 'red' | 'clear' }

export interface PanelItem {
  /** Command run by the button. */
  id: string
  /** Name in the tooltip (and the text of tiles and rows). */
  label: string
  glyph: PanelGlyph
}

export interface PanelSection {
  kind: 'styles' | 'inline' | 'colors' | 'blocks' | 'insert' | 'tools'
  items: PanelItem[]
}

const item = (id: string, label: string, glyph: PanelGlyph): PanelItem => ({ id, label, glyph })

export function formatPanel(options: { anchors: boolean }): PanelSection[] {
  return [
    {
      kind: 'styles',
      items: [
        item('format.paragraph', '正文', { text: '正文' }),
        item('format.heading1', '一级标题', { text: 'H1' }),
        item('format.heading2', '二级标题', { text: 'H2' }),
        item('format.heading3', '三级标题', { text: 'H3' })
      ]
    },
    {
      kind: 'inline',
      items: [
        item('format.bold', '粗体', { text: 'B', style: 'bold' }),
        item('format.italic', '斜体', { text: 'I', style: 'italic' }),
        item('format.strike', '删除线', { text: 'S', style: 'strike' }),
        item('format.underline', '下划线', { text: 'U', style: 'underline' }),
        item('format.code', '行内代码', { icon: 'code' }),
        item('format.link', '链接', { icon: 'link' }),
        item('format.mathInline', '行内公式', { icon: 'sigma' })
      ]
    },
    {
      kind: 'colors',
      items: [
        item('format.highlight', '黄色高亮', { swatch: 'yellow' }),
        item('format.highlightGreen', '绿色高亮', { swatch: 'green' }),
        item('format.highlightBlue', '蓝色高亮', { swatch: 'blue' }),
        item('format.highlightRed', '红色高亮', { swatch: 'red' }),
        item('format.highlightClear', '清除高亮与下划线', { swatch: 'clear' })
      ]
    },
    {
      kind: 'blocks',
      items: [
        item('format.quote', '引用', { icon: 'quote' }),
        item('format.bullet', '无序列表', { icon: 'list-bullet' }),
        item('format.ordered', '有序列表', { icon: 'list-ordered' }),
        item('format.task', '任务列表', { icon: 'checklist' })
      ]
    },
    {
      kind: 'insert',
      items: [
        item('format.table', '表格', { icon: 'table' }),
        item('format.image', '图片', { icon: 'image' }),
        item('format.mathBlock', '公式块', { icon: 'sigma' }),
        item('format.codeBlock', '代码块', { icon: 'code-block' }),
        item('format.rule', '分割线', { icon: 'minus' })
      ]
    },
    {
      kind: 'tools',
      items: [
        item('math.check', '检查公式问题…', { icon: 'search' }),
        item('math.toDollar', '公式写法转为 $…$', { text: '$' }),
        item('math.toLatex', '公式写法转为 \\(…\\)', { text: '\\(' }),
        ...(options.anchors ? [item('plugin.cleanAnchors', '清理 Markdown 锚点与注释', { icon: 'anchor' })] : [])
      ]
    }
  ]
}

export const panelCommands = (sections: PanelSection[]): string[] => sections.flatMap((s) => s.items.map((i) => i.id))
