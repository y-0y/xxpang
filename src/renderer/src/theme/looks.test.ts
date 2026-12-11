import { describe, expect, it } from 'vitest'
import { CODE_STYLES, codeStyleCss, draftingCss, headingStyleCss, resolveCodeStyle, resolveTableStyle, TABLE_STYLES, tableStyleCss } from './looks'
import { findTheme, THEMES } from './themes'

describe('table styles', () => {
  const grid = THEMES.find((t) => t.tableStyle === 'grid')!
  const plain = findTheme('sage', false)

  it('follow the theme by default, else the user choice', () => {
    expect(resolveTableStyle('theme', grid)).toBe('grid')
    expect(resolveTableStyle('theme', plain)).toBe('card')
    expect(resolveTableStyle('minimal', grid)).toBe('minimal')
    expect(resolveTableStyle('card', grid)).toBe('card')
  })

  it('offer card, grid, minimal, zebra and lined', () => {
    expect(TABLE_STYLES).toEqual(['card', 'grid', 'minimal', 'zebra', 'lined'])
  })

  it('give every style besides card its own scoped rules for both targets', () => {
    for (const style of TABLE_STYLES.filter((s) => s !== 'card')) {
      expect(tableStyleCss(style, 'editor'), style).toContain(`:root[data-table="${style}"] .cm-lp-table-wrap`)
      expect(tableStyleCss(style, 'export'), style).not.toContain('cm-lp')
    }
    expect(tableStyleCss('zebra', 'export')).toMatch(/tbody tr:nth-child\(even\) td \{[^}]*background/)
  })

  it('build editor CSS scoped to the chosen style', () => {
    const css = tableStyleCss('grid', 'editor')
    expect(css).toContain(':root[data-table="grid"] .cm-lp-table-wrap th')
    expect(css).not.toMatch(/(^|\})\s*th\s*\{/)
  })

  it('build the same rules for exports, on the table itself', () => {
    const css = tableStyleCss('grid', 'export')
    expect(css).not.toContain('cm-lp')
    expect(css).not.toContain('data-table')
    expect(css).toMatch(/(^|\n)table \{/)
    // Same declarations as the editor: one definition, two targets.
    const decls = (s: string) => [...s.matchAll(/\{([^}]*)\}/g)].map((m) => m[1].trim())
    expect(decls(css)).toEqual(decls(tableStyleCss('grid', 'editor')))
  })

  it('leave the card style to the base rules', () => {
    expect(tableStyleCss('card', 'editor')).toBe('')
    expect(tableStyleCss('minimal', 'export')).toContain('border-top')
  })
})

describe('heading styles', () => {
  it('labels each level in the margin and rules H1', () => {
    const css = headingStyleCss('labeled', 'editor')
    for (let n = 1; n <= 6; n++) expect(css).toContain(`.cm-lp-heading.cm-lp-h${n}::before`)
    expect(css).toContain('content: "H2"')
    expect(css).toContain(':root[data-headings="labeled"]')
  })

  it('apply to exported h1-h6 too', () => {
    const css = headingStyleCss('labeled', 'export')
    expect(css).toMatch(/(^|\n)h3::before \{[^}]*content: "H3"/)
    expect(css).not.toContain('cm-lp')
  })

  it('keep the accent style as the base rules', () => {
    expect(headingStyleCss('accent', 'editor')).toBe('')
  })
})

describe('制图 Drafting look', () => {
  it('scopes the editor rules to the theme: grain, ruler rules, framed images', () => {
    const css = draftingCss('editor')
    expect(css).toContain(':root[data-theme="drafting"]')
    expect(css).toMatch(/\.cm-editor \{[^}]*feTurbulence/)
    expect(css).toMatch(/\.cm-lp-hr \{[^}]*repeating-linear-gradient/)
    expect(css).toMatch(/\.cm-lp-image img \{[^}]*border-radius: 16px/)
  })

  it('exports the same rules on plain elements, without the screen-only grain', () => {
    const css = draftingCss('export')
    expect(css).not.toContain('cm-lp')
    expect(css).not.toContain('feTurbulence')
    expect(css).toMatch(/(^|\s)hr \{[^}]*repeating-linear-gradient/)
  })
})

describe('code block styles', () => {
  it('offer card, paper, terminal, minimal and grid paper', () => {
    expect(CODE_STYLES).toEqual(['card', 'paper', 'terminal', 'minimal', 'grid'])
  })

  it('follow the theme by default (制图 uses grid paper), else the user choice', () => {
    expect(resolveCodeStyle('theme', findTheme('sage', false))).toBe('card')
    expect(resolveCodeStyle('theme', findTheme('drafting', true))).toBe('grid')
    expect(resolveCodeStyle('paper', findTheme('drafting', true))).toBe('paper')
  })

  it('scope each style to the editor and mirror it on exported pre.code', () => {
    expect(codeStyleCss('card', 'editor')).toBe('')
    for (const style of CODE_STYLES.filter((s) => s !== 'card')) {
      expect(codeStyleCss(style, 'editor'), style).toContain(`:root[data-code="${style}"] .cm-lp-code`)
      const exported = codeStyleCss(style, 'export')
      expect(exported, style).toContain('pre.code')
      expect(exported, style).not.toContain('cm-lp')
    }
    expect(codeStyleCss('grid', 'editor')).toMatch(/background-size: 1\.6em 1\.6em/)
  })

  it('gives the terminal a dark face with its own syntax colors, even in light themes', () => {
    const css = codeStyleCss('terminal', 'export')
    expect(css).toMatch(/pre\.code \{[^}]*--code-keyword: #/)
    // Every syntax variable the highlighter reads, by its real name.
    for (const name of ['keyword', 'string', 'number', 'comment', 'function', 'type', 'property', 'tag', 'operator']) expect(css).toContain(`--code-${name}: #`)
    expect(css).toMatch(/pre\.code \{[^}]*background(-color)?: #1/)
  })
})
