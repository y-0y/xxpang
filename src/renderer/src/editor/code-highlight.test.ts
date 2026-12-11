import { pythonLanguage } from '@codemirror/lang-python'
import { describe, expect, it } from 'vitest'
import { contrastRatio } from '../theme/color'
import { THEMES } from '../theme/themes'
import { CODE_TOKENS, codeTokenCss, highlightHtml, resolveCodeLanguage } from './code-highlight'

const nameOf = (info: string) => resolveCodeLanguage(info)?.name ?? null

describe('code block language', () => {
  it('leaves plain-text fences unhighlighted (`text` used to match LaTeX)', () => {
    for (const info of ['text', 'txt', 'plain', 'plaintext', 'console', 'output', 'log', 'none', 'TEXT']) {
      expect(nameOf(info)).toBeNull()
    }
  })

  it('matches names and aliases exactly, never by substring', () => {
    expect(nameOf('tex')).toBe('LaTeX')
    expect(nameOf('python')).toBe('Python')
    expect(nameOf('py')).toBe('Python')
    expect(nameOf('Bash')).toBe('Shell')
    expect(nameOf('powershell')).toBe('PowerShell')
    expect(nameOf('javascripty')).toBeNull()
    expect(nameOf('mypython')).toBeNull()
  })

  it('understands common extra spellings and info-string forms', () => {
    expect(nameOf('pwsh')).toBe('PowerShell')
    expect(nameOf('ps1')).toBe('PowerShell')
    expect(nameOf('python title="main.py"')).toBe('Python')
    expect(nameOf('{.python}')).toBe('Python')
    expect(nameOf('')).toBeNull()
  })
})

describe('code token colors', () => {
  it('marks Python by meaning: keywords, function names, numbers, strings, comments', () => {
    const html = highlightHtml('def area(r):\n    return 3.14 * r  # pi\nprint("x")', pythonLanguage)
    expect(html).toContain('<span class="tok-keyword">def</span>')
    expect(html).toContain('<span class="tok-func">area</span>')
    expect(html).toContain('<span class="tok-number">3.14</span>')
    expect(html).toContain('<span class="tok-string">&quot;x&quot;</span>')
    expect(html).toContain('<span class="tok-comment"># pi</span>')
    expect(html).toContain('<span class="tok-func">print</span>')
  })

  it('leaves unknown languages as escaped plain text', () => {
    expect(highlightHtml('3.5.8 <b>', undefined)).toBe('3.5.8 &lt;b&gt;')
  })

  it('gives export CSS one rule per token, on the same theme variables as the editor', () => {
    const css = codeTokenCss()
    for (const token of CODE_TOKENS) expect(css).toContain(`.tok-${token.id} { color: var(${token.cssVar})`)
  })

  it.each(THEMES.map((theme) => [theme.id, theme] as const))('%s keeps every code color readable on code blocks', (_id, theme) => {
    const bg = theme.codeBackground
    const { comment, ...rest } = theme.code
    for (const [name, color] of Object.entries(rest)) {
      expect.soft(contrastRatio(color, bg), `${name} ${color}`).toBeGreaterThanOrEqual(4.5)
    }
    expect(contrastRatio(comment, bg)).toBeGreaterThanOrEqual(3)
    // Diff lines use the theme's success / danger colors.
    expect.soft(contrastRatio(theme.success, bg), 'success').toBeGreaterThanOrEqual(4.5)
    expect.soft(contrastRatio(theme.danger, bg), 'danger').toBeGreaterThanOrEqual(4.5)
  })
})
