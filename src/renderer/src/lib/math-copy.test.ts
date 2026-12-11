import { describe, expect, it, vi } from 'vitest'
import { formulaMenu, markdownSource, mathml } from './math-copy'

describe('formula copy', () => {
  it('wraps inline and display formulas as Markdown', () => {
    expect(markdownSource({ tex: '\\sqrt{2}', display: false })).toBe('$\\sqrt{2}$')
    expect(markdownSource({ tex: 'a^2+b^2=c^2', display: true })).toBe('$$\na^2+b^2=c^2\n$$')
  })

  it('produces bare MathML that Word recognises', () => {
    const out = mathml({ tex: '\\sqrt{2}', display: false })
    expect(out.startsWith('<math xmlns="http://www.w3.org/1998/Math/MathML"')).toBe(true)
    expect(out.endsWith('</math>')).toBe(true)
    expect(out).toContain('<msqrt>')
    expect(out).not.toContain('katex')
    expect(mathml({ tex: '\\frac12', display: true })).toContain('display="block"')
  })

  it('keeps the TeX source in the MathML annotation', () => {
    expect(mathml({ tex: 'x^2', display: false })).toContain('<annotation encoding="application/x-tex">x^2</annotation>')
  })

  it('offers LaTeX, Markdown, Word and image copies', async () => {
    const writeText = vi.fn(async (_channel: string, _text: string) => ({ ok: true, value: undefined }))
    vi.stubGlobal('window', { api: { invoke: writeText } })
    const notify = vi.fn()
    const items = formulaMenu({ tex: '\\sqrt{2}', display: false }, {} as HTMLElement, notify)
    const labels = items.map((item) => (item === 'separator' ? '-' : item.label))
    expect(labels).toEqual(['复制 LaTeX 代码', '复制 Markdown（含 $ 符号）', '-', '复制公式（粘贴到 Word / OneNote）', '复制为图片'])
    const run = (i: number) => (items[i] as unknown as { run: () => Promise<void> }).run()
    await run(0)
    await run(1)
    await run(3)
    expect(writeText.mock.calls.map((c) => [c[0], c[1]])).toEqual([
      ['clipboard:write-text', '\\sqrt{2}'],
      ['clipboard:write-text', '$\\sqrt{2}$'],
      ['clipboard:write-text', mathml({ tex: '\\sqrt{2}', display: false })]
    ])
    expect(notify).toHaveBeenCalledTimes(3)
    expect(notify.mock.calls.every((c) => c[1] === 'success')).toBe(true)
    vi.unstubAllGlobals()
  })
})
