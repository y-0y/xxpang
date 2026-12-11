import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { ensureSyntaxTree } from '@codemirror/language'
import { EditorSelection, EditorState } from '@codemirror/state'
import { describe, expect, it } from 'vitest'
import { buildDecorations, linkTargetAt } from './live-preview'
import { toggleTaskAt } from './widgets'

function stateAt(doc: string, cursor: number): EditorState {
  return EditorState.create({
    doc,
    selection: EditorSelection.cursor(cursor),
    extensions: [markdown({ base: markdownLanguage })]
  })
}

function decorate(doc: string, cursor = doc.length, reveal = true, caret = reveal) {
  const state = stateAt(doc, cursor)
  const tree = ensureSyntaxTree(state, state.doc.length, 5000)!
  return buildDecorations(state, tree, 0, state.doc.length, { reveal, caret }).map((range) => ({
    from: range.from,
    to: range.to,
    kind: range.value.spec.lp as string,
    cls: range.value.spec.class as string | undefined
  }))
}

function hidden(doc: string, cursor = doc.length, reveal = true): string[] {
  return decorate(doc, cursor, reveal)
    .filter((d) => d.kind === 'hide')
    .sort((a, b) => a.from - b.from)
    .map((d) => doc.slice(d.from, d.to))
}

describe('inline syntax', () => {
  it('hides emphasis marks unless the cursor touches the element', () => {
    expect(hidden('**bold** and *it* text')).toEqual(['**', '**', '*', '*'])
    expect(hidden('**bold** text', 3)).toEqual([])
    // Touching the edge also reveals, so typing at the boundary is visible.
    expect(hidden('**bold** text', 8)).toEqual([])
  })

  it('hides inline code ticks and styles only the code', () => {
    const doc = 'a `code` b'
    expect(hidden(doc)).toEqual(['`', '`'])
    const code = decorate(doc).find((d) => d.cls === 'cm-lp-inline-code')!
    expect(doc.slice(code.from, code.to)).toBe('code')
  })

  it('collapses links to their text', () => {
    const doc = 'see [site](https://example.com "t") now'
    expect(hidden(doc)).toEqual(['[', '](https://example.com "t")'])
    const link = decorate(doc).find((d) => d.cls === 'cm-lp-link')!
    expect(doc.slice(link.from, link.to)).toBe('site')
  })

  it('hides escape backslashes and strikethrough marks', () => {
    expect(hidden('\\*not italic\\* end')).toEqual(['\\', '\\'])
    // The cursor right after an escape reveals it.
    expect(hidden('\\*not italic\\*')).toEqual(['\\'])
    expect(hidden('~~gone~~ x')).toEqual(['~~', '~~'])
  })
})

describe('block syntax', () => {
  it('hides heading marks except on the cursor line', () => {
    const doc = '## Title\n\nbody'
    expect(hidden(doc)).toEqual(['## '])
    expect(hidden(doc, 4)).toEqual([])
    expect(decorate(doc).some((d) => d.kind === 'line' && d.cls?.includes('cm-lp-h2'))).toBe(true)
  })

  it('hides quote marks on other lines and styles quote lines', () => {
    const doc = '> quoted\n> more\n\nafter'
    expect(hidden(doc)).toEqual(['> ', '> '])
    expect(hidden(doc, 3)).toEqual(['> '])
    const quoteLines = decorate(doc).filter((d) => d.cls?.split(' ').includes('cm-lp-quote'))
    expect(quoteLines).toHaveLength(2)
    // The note card rounds its first and last lines.
    expect(quoteLines[0].cls).toContain('cm-lp-quote-first')
    expect(quoteLines[1].cls).toContain('cm-lp-quote-last')
  })

  it('renders bullets and task checkboxes as widgets', () => {
    const doc = '- item\n- [ ] todo\n- [x] done\n\nend'
    const widgets = decorate(doc).filter((d) => d.kind === 'bullet' || d.kind === 'task')
    expect(widgets.map((w) => [w.kind, doc.slice(w.from, w.to)])).toEqual([
      ['bullet', '-'],
      ['task', '- [ ]'],
      ['task', '- [x]']
    ])
    const done = decorate(doc).find((d) => d.cls === 'cm-lp-task-done')!
    expect(doc.slice(done.from, done.to)).toBe('done')
  })

  it('shows raw list syntax when the cursor is on the marker', () => {
    const doc = '- [ ] todo\n\nend'
    expect(decorate(doc, 3).some((d) => d.kind === 'task')).toBe(false)
  })

  it('replaces code fences with a language label when the cursor is outside', () => {
    const doc = '```js\nlet a = 1\n```\n\npara'
    const outside = decorate(doc)
    expect(outside.some((d) => d.kind === 'code-label' && doc.slice(d.from, d.to) === '```js')).toBe(true)
    expect(hidden(doc)).toEqual(['```'])
    const lines = outside.filter((d) => d.kind === 'line' && d.cls?.split(' ').includes('cm-lp-code'))
    expect(lines).toHaveLength(3)
    // The fence line becomes the card's header strip.
    expect(outside.filter((d) => d.cls === 'cm-lp-code-head').map((d) => d.from)).toEqual([0])
    expect(lines[0].cls).toContain('cm-lp-code-first')
    expect(lines[2].cls).toContain('cm-lp-code-last')
    // The hidden closing fence shrinks to the card's bottom edge instead of a blank line.
    expect(outside.filter((d) => d.cls === 'cm-lp-code-tail').map((d) => d.from)).toEqual([doc.indexOf('```\n\n')])

    const inside = decorate(doc, 8)
    expect(inside.some((d) => d.cls === 'cm-lp-code-tail')).toBe(false)
    expect(inside.some((d) => d.kind === 'code-label')).toBe(false)
    expect(hidden(doc, 8)).toEqual([])
  })

  it('replaces horizontal rules with a widget off the cursor line', () => {
    const doc = 'a\n\n---\n\nb'
    expect(decorate(doc).some((d) => d.kind === 'rule')).toBe(true)
    expect(decorate(doc, 4).some((d) => d.kind === 'rule')).toBe(false)
  })
})

describe('Chinese text and plain brackets', () => {
  it('bolds **…** that CommonMark rejects next to CJK punctuation', () => {
    const doc = '1. **知识库组与 DDG 组没有差别。**同一生成模型\n\nend'
    expect(hidden(doc)).toEqual(['**', '**'])
    const strong = decorate(doc).find((d) => d.cls === 'cm-lp-strong')!
    expect(doc.slice(strong.from, strong.to)).toBe('知识库组与 DDG 组没有差别。')
    // The cursor inside reveals the markers but keeps the bold styling.
    expect(hidden(doc, 6)).toEqual([])
    expect(decorate(doc, 6).some((d) => d.cls === 'cm-lp-strong')).toBe(true)
  })

  it('leaves bold the parser already understood, and code spans, alone', () => {
    expect(decorate('**fine** text').some((d) => d.cls === 'cm-lp-strong')).toBe(false)
    expect(hidden('`**not bold。**字` x')).toEqual(['`', '`'])
  })

  it('treats [text] without a URL or definition as plain text', () => {
    const doc = '置信区间 [−0.020, +0.025]，Wilcoxon\n\nend'
    expect(hidden(doc)).toEqual([])
    expect(decorate(doc).some((d) => d.cls === 'cm-lp-link')).toBe(false)
    expect(decorate(doc).some((d) => d.cls === 'cm-lp-plain')).toBe(true)
  })

  it('still renders reference links that have a definition', () => {
    const doc = 'see [the docs][d] and [Docs]\n\n[d]: https://e.com\n[docs]: https://e.com/2\n\nend'
    expect(decorate(doc).filter((d) => d.cls === 'cm-lp-link').map((d) => doc.slice(d.from, d.to))).toEqual([
      'the docs',
      'Docs'
    ])
  })
})

describe('density', () => {
  it('draws blank lines shorter, except the one holding the cursor', () => {
    const doc = 'a\n\nb\n\nc'
    const blank = (cursor: number) => decorate(doc, cursor).filter((d) => d.cls === 'cm-lp-blank').length
    expect(blank(0)).toBe(2)
    expect(blank(2)).toBe(1)
  })

  it('keeps the cursor line full height in strict WYSIWYG editing, where syntax stays hidden', () => {
    // Strict mode edits without revealing syntax; the line being typed on must
    // still be as tall as the text around it (a half-height line under a
    // full-size caret looked like a smaller input box).
    const doc = ['**a**', '', 'b', '', ''].join('\n')
    const strict = (cursor: number) => decorate(doc, cursor, false, true)
    const blanks = (cursor: number) => strict(cursor).filter((d) => d.cls === 'cm-lp-blank').map((d) => d.from)
    // Blank lines start at 6, 9 and 10 (the last one holds the caret at the end).
    expect(blanks(doc.length)).toEqual([6, 9])
    expect(blanks(6)).toEqual([9, 10])
    expect(strict(1).filter((d) => d.kind === 'hide').length).toBeGreaterThan(0)
  })

  it('never compacts blank lines inside code blocks', () => {
    const doc = '```\na\n\nb\n```\n\nend'
    const blanks = decorate(doc).filter((d) => d.cls === 'cm-lp-blank')
    // Only the blank line after the closing fence is compacted.
    expect(blanks.map((d) => d.from)).toEqual([doc.indexOf('```\n\nend') + 4])
  })
})

describe('reading mode', () => {
  it('hides syntax even under the cursor', () => {
    const doc = '## Title\n\n**bold** and [link](https://e.com)'
    expect(hidden(doc, 3, false)).toEqual(['## ', '**', '**', '[', '](https://e.com)'])
    expect(decorate(doc, 3, false).some((d) => d.cls === 'cm-lp-blank')).toBe(true)
  })

  it('hides standalone and inline <a id="…"></a> HTML anchors and <!-- … --> comments off the cursor line', () => {
    const doc = '<a id="1-key-ideas"></a>\n<!-- source: examples/ch02-routing/app/main.py -->\n## 1. 核心思路\n\nend'
    expect(hidden(doc, doc.length, true)).toEqual([
      '<a id="1-key-ideas"></a>',
      '<!-- source: examples/ch02-routing/app/main.py -->',
      '## '
    ])
    expect(hidden(doc, 2, true)).toEqual(['<!-- source: examples/ch02-routing/app/main.py -->', '## '])
    expect(hidden(doc, 2, false)).toEqual([
      '<a id="1-key-ideas"></a>',
      '<!-- source: examples/ch02-routing/app/main.py -->',
      '## '
    ])
  })
})

describe('hidden HTML comments', () => {
  const lineNo = (doc: string, pos: number) => doc.slice(0, pos).split('\n').length
  const classesOn = (doc: string, cursor: number, reveal: boolean) =>
    decorate(doc, cursor, reveal)
      .filter((d) => d.kind === 'line')
      .map((d) => [lineNo(doc, d.from), d.cls] as const)

  it('collapses every line of a multi-line comment after the first, so it leaves one short gap', () => {
    const doc = ['a', '', '<!--', 'note 1', 'note 2', '-->', '', 'b'].join('\n')
    expect(hidden(doc, doc.length, false)).toEqual(['<!--', 'note 1', 'note 2', '-->'])
    const lines = classesOn(doc, doc.length, false)
    expect(lines).toContainEqual([3, 'cm-lp-blank'])
    for (const n of [4, 5, 6]) expect(lines).toContainEqual([n, 'cm-lp-collapsed'])
    // The cursor inside shows the whole comment again.
    expect(hidden(doc, doc.indexOf('note 1'), true)).toEqual([])
  })

  it('hides comments inside table rows', () => {
    const doc = ['| a | b <!-- c --> |', '|---|---|', '| 1 | 2 |', '', 'end'].join('\n')
    expect(hidden(doc, doc.length, false)).toContain('<!-- c --> ')
    expect(hidden(doc, 9, true)).not.toContain('<!-- c --> ')
  })

  it('hides a comment that runs across lines inside a paragraph', () => {
    const doc = ['文字 <!-- a', 'b --> 后文', '', 'end'].join('\n')
    expect(hidden(doc, doc.length, false)).toEqual(['<!-- a', 'b --> '])
    expect(hidden(doc, 5, true)).toEqual([])
    const long = ['文字 <!-- a', 'middle', 'b --> 后文', '', 'end'].join('\n')
    expect(hidden(long, long.length, false)).toEqual(['<!-- a', 'middle', 'b --> '])
    expect(classesOn(long, long.length, false)).toContainEqual([2, 'cm-lp-collapsed'])
  })
})

describe('highlights', () => {
  it('draws ==text== and <mark class> with a colored background and hides the markers off the cursor', () => {
    const doc = ['读 ==重点== 与 <mark class="green">绿色</mark>', '', 'end'].join('\n')
    expect(hidden(doc, doc.length, false)).toEqual(['==', '==', '<mark class="green">', '</mark>'])
    const marks = decorate(doc, doc.length, false).filter((d) => d.cls?.includes('cm-lp-hl'))
    expect(marks.map((d) => [doc.slice(d.from, d.to), d.cls])).toEqual([
      ['重点', 'cm-lp-hl cm-lp-hl-yellow'],
      ['绿色', 'cm-lp-hl cm-lp-hl-green']
    ])
    // Editing shows the markers of the highlight under the cursor.
    expect(hidden(doc, 4, true)).toEqual(['<mark class="green">', '</mark>'])
  })

  it('draws <u> as an underline and hides its tags off the cursor', () => {
    const doc = ['读 <u>下划线</u> 文字', '', 'end'].join('\n')
    expect(hidden(doc, doc.length, false)).toEqual(['<u>', '</u>'])
    expect(decorate(doc, doc.length, false).some((d) => d.cls === 'cm-lp-u' && doc.slice(d.from, d.to) === '下划线')).toBe(true)
  })

  it('leaves code alone', () => {
    const doc = ['`==x==`', '', '```', '==y==', '```', '', 'end'].join('\n')
    expect(decorate(doc, doc.length, false).some((d) => d.cls?.includes('cm-lp-hl'))).toBe(false)
  })
})

describe('helpers', () => {
  it('finds link targets for inline links and bare URLs', () => {
    expect(linkTargetAt(stateAt('[a](https://e.com)', 0), 1)).toBe('https://e.com')
    expect(linkTargetAt(stateAt('go https://e.com/x now', 0), 6)).toBe('https://e.com/x')
    expect(linkTargetAt(stateAt('plain text', 0), 3)).toBeNull()
  })

  it('toggles a task checkbox as a single change', () => {
    const state = stateAt('- [ ] todo', 0)
    const spec = toggleTaskAt(state, 0)!
    expect(state.update(spec).state.doc.toString()).toBe('- [x] todo')
    expect(toggleTaskAt(stateAt('no task', 0), 0)).toBeNull()
  })
})
