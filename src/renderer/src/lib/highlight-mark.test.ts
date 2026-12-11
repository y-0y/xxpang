import { EditorSelection, EditorState } from '@codemirror/state'
import { describe, expect, it } from 'vitest'
import { contrastRatio } from '../theme/color'
import { THEMES } from '../theme/themes'
import { deriveTokens } from '../theme/tokens'
import { blockMarkAround, findHighlights, findUnderlines, HIGHLIGHT_COLORS, highlightAround, marksAt, removeMarks, toggleMark, toggleMarkInText, type MarkStyle } from './highlight-mark'

describe('findHighlights', () => {
  it('finds ==text== (yellow) and <mark class="…"> spans with their inner range', () => {
    const line = '前 ==重点== 中 <mark class="green">绿色</mark> 后 <mark>默认</mark>'
    const found = findHighlights(line).map((h) => ({ color: h.style, inner: line.slice(h.innerFrom, h.innerTo), outer: line.slice(h.from, h.to) }))
    expect(found).toEqual([
      { color: 'yellow', inner: '重点', outer: '==重点==' },
      { color: 'green', inner: '绿色', outer: '<mark class="green">绿色</mark>' },
      { color: 'yellow', inner: '默认', outer: '<mark>默认</mark>' }
    ])
  })

  it('ignores comparisons, padded markers and unknown colors', () => {
    expect(findHighlights('if a == b == c')).toEqual([])
    expect(findHighlights('== 空格 ==')).toEqual([])
    expect(findHighlights('<mark class="pink">x</mark>').map((h) => h.style)).toEqual(['yellow'])
  })
})

function run(doc: string, from: number, to: number, color: MarkStyle = 'yellow') {
  const state = EditorState.create({ doc, selection: EditorSelection.range(from, to) })
  const spec = toggleMark(state, color)
  if (!spec) return null
  const next = state.update(spec).state
  const sel = next.selection.main
  return { text: next.doc.toString(), selected: next.sliceDoc(sel.from, sel.to) }
}

describe('toggleHighlight', () => {
  it('wraps the selection: yellow as ==…==, other colors as <mark class>', () => {
    expect(run('读 Spark 文档', 2, 7)).toEqual({ text: '读 ==Spark== 文档', selected: 'Spark' })
    expect(run('读 Spark 文档', 2, 7, 'blue')).toEqual({ text: '读 <mark class="blue">Spark</mark> 文档', selected: 'Spark' })
  })

  it('trims spaces at the selection edges so the marker stays valid', () => {
    expect(run('a  word  b', 1, 8)?.text).toBe('a  ==word==  b')
  })

  it('removes the highlight when the same color is applied again, and recolors otherwise', () => {
    expect(run('读 ==Spark== 文档', 4, 9)).toEqual({ text: '读 Spark 文档', selected: 'Spark' })
    expect(run('读 ==Spark== 文档', 2, 11)?.text).toBe('读 Spark 文档')
    expect(run('读 ==Spark== 文档', 4, 9, 'red')?.text).toBe('读 <mark class="red">Spark</mark> 文档')
    expect(run('x <mark class="green">y</mark>', 22, 23, 'green')?.text).toBe('x y')
  })

  it('merges overlapping highlights into one', () => {
    expect(run('a ==bc== de', 5, 11)?.text).toBe('a ==bc de==')
  })

  it('highlights each line of a multi-line selection and skips blank lines', () => {
    expect(run('第一行\n\n第二行', 0, 8)?.text).toBe('==第一行==\n\n==第二行==')
  })

  it('returns null for an empty selection outside any highlight', () => {
    expect(run('plain', 2, 2)).toBeNull()
  })
})

describe('underline', () => {
  it('finds <u> spans and toggles them independently of highlights', () => {
    expect(findUnderlines('a <u>b</u> c').map((u) => u.style)).toEqual(['underline'])
    expect(run('读 Spark 文档', 2, 7, 'underline')?.text).toBe('读 <u>Spark</u> 文档')
    expect(run('读 <u>Spark</u> 文档', 5, 10, 'underline')?.text).toBe('读 Spark 文档')
    // Underlining highlighted text nests inside the highlight, and vice versa.
    expect(run('读 ==Spark== 文档', 4, 9, 'underline')?.text).toBe('读 ==<u>Spark</u>== 文档')
    expect(run('读 <u>Spark</u> 文档', 5, 10, 'green')?.text).toBe('读 <u><mark class="green">Spark</mark></u> 文档')
  })
})

describe('marksAt / removeMarks', () => {
  it('finds every mark around the cursor and removes them all at once', () => {
    const doc = '读 ==<u>Spark</u>== 文档'
    const state = EditorState.create({ doc, selection: EditorSelection.cursor(doc.indexOf('Spark') + 2) })
    expect(marksAt(state).map((m) => m.style).sort()).toEqual(['underline', 'yellow'])
    const next = state.update(removeMarks(state)!).state
    expect(next.doc.toString()).toBe('读 Spark 文档')
    expect(next.sliceDoc(next.selection.main.from, next.selection.main.to)).toBe('Spark')
    expect(removeMarks(EditorState.create({ doc: 'plain' }))).toBeNull()
  })
})

function rgbDistance(a: string, b: string): number {
  const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  const [x, y] = [rgb(a), rgb(b)]
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2])
}

describe('highlight colors in every theme', () => {
  it.each(THEMES.map((theme) => [theme.id, theme] as const))('%s keeps highlighted text readable and visible', (_id, theme) => {
    const tokens = deriveTokens(theme) as Record<string, string>
    for (const color of HIGHLIGHT_COLORS) {
      const bg = tokens[`--hl-${color}`]
      expect.soft(contrastRatio(theme.text, bg), `${color} text`).toBeGreaterThanOrEqual(4.5)
      // Brightness contrast misses yellow on white (a real highlighter scores
      // about 1.1), so visibility is measured as distance in RGB instead.
      expect.soft(rgbDistance(bg, theme.background), `${color} vs page`).toBeGreaterThanOrEqual(45)
    }
  })
})

describe('formulas in highlights', () => {
  it('finds the highlight around a formula', () => {
    const line = '前 ==说明 $E=mc^2$ 结束== 后 <mark class="green">$a+b$</mark> 与 $c$'
    const at = (tex: string) => [line.indexOf(tex), line.indexOf(tex) + tex.length] as const
    expect(highlightAround(line, ...at('$E=mc^2$'))).toBe('yellow')
    expect(highlightAround(line, ...at('$a+b$'))).toBe('green')
    expect(highlightAround(line, ...at('$c$'))).toBeNull()
  })

  it('highlights a selected formula like any text', () => {
    expect(run('公式 $a+b$ 结束', 3, 8)?.text).toBe('公式 ==$a+b$== 结束')
  })

  it('never breaks a display formula block: it is wrapped in <mark> lines, not ==', () => {
    const doc = '前文\n$$\nx+y\n$$\n后文'
    expect(run(doc, 0, doc.length)?.text).toBe('==前文==\n\n<mark>\n\n$$\nx+y\n$$\n\n</mark>\n\n==后文==')
  })
})

describe('highlighting a display formula block', () => {
  const doc = '前文\n\n$$\nx+y\n$$\n\n后文'
  const wrapped = '前文\n\n<mark>\n\n$$\nx+y\n$$\n\n</mark>\n\n后文'
  const inBlock = doc.indexOf('x+y')

  it('wraps a selected block in <mark> lines (blank-separated, so other apps still parse the formula)', () => {
    expect(run(doc, doc.indexOf('$$'), doc.lastIndexOf('$$') + 2)).toEqual({ text: wrapped, selected: '$$\nx+y\n$$' })
    expect(run(doc, inBlock, inBlock + 1, 'green')?.text).toBe(wrapped.replace('<mark>', '<mark class="green">'))
  })

  it('works with just the cursor in the formula', () => {
    expect(run(doc, inBlock, inBlock)?.text).toBe(wrapped)
  })

  it('removes the highlight with the same color and recolors with another', () => {
    const at = wrapped.indexOf('x+y')
    expect(run(wrapped, at, at)?.text).toBe(doc)
    expect(run(wrapped, at, at, 'red')?.text).toBe(wrapped.replace('<mark>', '<mark class="red">'))
  })

  it('toggles text and formula together on select-all, and back', () => {
    const once = run(doc, 0, doc.length)!.text
    expect(once).toBe('==前文==\n\n<mark>\n\n$$\nx+y\n$$\n\n</mark>\n\n==后文==')
    expect(run(once, 0, once.length)?.text).toBe(doc)
  })

  it('keeps quote markers on the added lines', () => {
    const quoted = '> $$\n> x\n> $$'
    expect(run(quoted, 4, 4)?.text).toBe('> <mark>\n>\n> $$\n> x\n> $$\n>\n> </mark>')
  })

  it('does not underline a formula block', () => {
    expect(run(doc, inBlock, inBlock + 1, 'underline')).toBeNull()
  })

  it('reports and clears the block highlight like any mark', () => {
    const state = EditorState.create({ doc: wrapped, selection: EditorSelection.cursor(wrapped.indexOf('x+y')) })
    expect(marksAt(state).map((m) => m.style)).toEqual(['yellow'])
    expect(state.update(removeMarks(state)!).state.doc.toString()).toBe(doc)
    const green = EditorState.create({ doc: wrapped.replace('<mark>', '<mark class="green">') })
    expect(blockMarkAround(green, 5, 7)).toBe('green')
    expect(blockMarkAround(EditorState.create({ doc }), 3, 5)).toBeNull()
  })
})

describe('highlighting in a table cell editor', () => {
  it('wraps the selection and keeps it selected', () => {
    expect(toggleMarkInText('读 Spark 文档', 2, 7, 'yellow')).toEqual({ text: '读 ==Spark== 文档', start: 4, end: 9 })
    expect(toggleMarkInText('读 Spark 文档', 2, 7, 'green')).toEqual({ text: '读 <mark class="green">Spark</mark> 文档', start: 22, end: 27 })
  })

  it('removes the highlight when applied again', () => {
    expect(toggleMarkInText('读 ==Spark== 文档', 4, 9, 'yellow')).toEqual({ text: '读 Spark 文档', start: 2, end: 7 })
  })

  it('does nothing without a selection', () => {
    expect(toggleMarkInText('读 Spark 文档', 3, 3, 'yellow')).toBeNull()
  })
})

describe('highlighting inside a table row', () => {
  it('wraps a word selected in a cell, even with a formula block further down', () => {
    const doc = ['| 项 | 值 |', '| --- | --- |', '| 进程数 | 阿姆达尔定律 |', '', '$$', 'x+y', '$$', ''].join('\n')
    const from = doc.indexOf('阿姆达尔')
    expect(run(doc, from, from + 4)?.text.split('\n')[2]).toBe('| 进程数 | ==阿姆达尔==定律 |')
  })
})

