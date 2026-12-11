import { beforeAll, describe, expect, it } from 'vitest'
import { renderInline } from './tables'

// Just enough DOM for renderInline: elements that collect children.
class FakeElement {
  children: (FakeElement | string)[] = []
  title = ''
  className = ''
  dataset: Record<string, string> = {}
  constructor(readonly tag: string) {}
  append(...nodes: (FakeElement | string)[]) {
    this.children.push(...nodes)
  }
  get firstChild() {
    return this.children[0] ?? null
  }
}

const html = (node: FakeElement | string): string =>
  !(node instanceof FakeElement)
    ? String(node)
    : `<${node.tag}${node.className ? ` class="${node.className}"` : ''}>${node.children.map(html).join('')}</${node.tag}>`

function cell(text: string): string {
  const root = new FakeElement('td')
  renderInline(text, root as unknown as HTMLElement)
  return root.children.map(html).join('')
}

beforeAll(() => {
  ;(globalThis as { document?: unknown }).document = {
    createElement: (tag: string) => new FakeElement(tag),
    // Text nodes as boxed strings: renderInline remembers where each came from.
    createTextNode: (text: string) => Object.assign(Object(text) as object, { toString: () => text })
  }
})

describe('table cells', () => {
  it('keep bare [brackets] as text, like paragraphs do', () => {
    expect(cell('F1 差 [95% CI]')).toBe('F1 差 [95% CI]')
    expect(cell('**+0.002 [−0.020, +0.025]**')).toBe('<strong>+0.002 [−0.020, +0.025]</strong>')
  })

  it('keep formatting inside bare brackets', () => {
    expect(cell('[**a**, b]')).toBe('[<strong>a</strong>, b]')
  })

  it('still render real links and wikilinks', () => {
    expect(cell('[方案](https://example.com)')).toBe('<a>方案</a>')
    expect(cell('见 [[Recall]]')).toBe('见 <a>Recall</a>')
    expect(cell('[[Recall|召回]]')).toBe('<a>召回</a>')
  })
})

describe('highlights in table cells', () => {
  it('draw ==text== as a yellow highlight', () => {
    expect(cell('==黄色==')).toBe('<span class="cm-lp-hl cm-lp-hl-yellow">黄色</span>')
  })

  it('draw <mark class> in its color, and plain <mark> in yellow', () => {
    expect(cell('<mark class="green">绿色</mark>')).toBe('<span class="cm-lp-hl cm-lp-hl-green">绿色</span>')
    expect(cell('前<mark>默认</mark>后')).toBe('前<span class="cm-lp-hl cm-lp-hl-yellow">默认</span>后')
    // Spaces in the closing tag, and an unclosed tag stays literal.
    expect(cell('<mark class="blue">蓝</mark >')).toBe('<span class="cm-lp-hl cm-lp-hl-blue">蓝</span>')
    expect(cell('<mark>未闭合')).toBe('<mark>未闭合')
  })

  it('nest with other formatting', () => {
    expect(cell('**==重点==** 与 ==**加粗**==')).toBe(
      '<strong><span class="cm-lp-hl cm-lp-hl-yellow">重点</span></strong> 与 <span class="cm-lp-hl cm-lp-hl-yellow"><strong>加粗</strong></span>'
    )
  })

  it('draw <u> as an underline', () => {
    expect(cell('<u>下划线</u>')).toBe('<span class="cm-lp-u">下划线</span>')
  })

  it('leave == alone in code, comparisons and padded markers', () => {
    expect(cell('`==x==`')).toBe('<code>==x==</code>')
    expect(cell('a == b')).toBe('a == b')
    expect(cell('== 空格 ==')).toBe('== 空格 ==')
  })
})

