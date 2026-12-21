import { describe, expect, it } from 'vitest'
import { contrastRatio, mix, oklab, oklabDistance, oklchChroma } from './color'
import { findTheme, THEMES } from './themes'
import { deriveTokens } from './tokens'

describe('themes', () => {
  it('offers the curated light and dark themes', () => {
    expect(THEMES.filter((theme) => !theme.dark).map((theme) => theme.id)).toEqual([
      'sage', 'wasp-light', 'retroma-light', 'sujian-light', 'sakura-cream', 'soft-white'
    ])
    expect(THEMES.filter((theme) => theme.dark).map((theme) => theme.id)).toEqual([
      'slate', 'wasp', 'retroma', 'sujian', 'drafting'
    ])
  })

  it('制图 Drafting: warm charcoal page, soft lavender accent, amber bullets, grid tables', () => {
    const theme = findTheme('drafting', true)
    const [lightness, , yellow] = oklab(theme.background)
    expect(theme.id).toBe('drafting')
    expect(lightness).toBeGreaterThan(0.25)
    expect(lightness).toBeLessThan(0.33)
    expect(yellow).toBeGreaterThanOrEqual(0)
    expect(oklchChroma(theme.background)).toBeLessThan(0.012)
    // Soft, low-saturation colors that still stand apart.
    expect(oklchChroma(theme.accent)).toBeLessThanOrEqual(0.1)
    expect(oklchChroma(theme.markdown!.listMarker)).toBeLessThanOrEqual(0.13)
    expect(oklabDistance(theme.accent, theme.markdown!.listMarker)).toBeGreaterThan(0.15)
    expect(theme.tableStyle).toBe('grid')
  })

  it('keeps Sakura Cream muted on a warm off-white background', () => {
    const theme = findTheme('sakura-cream', false)
    const [lightness, , yellow] = oklab(theme.background)
    expect(theme.id).toBe('sakura-cream')
    expect(lightness).toBeGreaterThan(0.96)
    expect(yellow).toBeGreaterThan(0)
    for (const color of [theme.accent, theme.markdown!.heading, theme.markdown!.bold, theme.rule!]) {
      expect(oklchChroma(color), color).toBeLessThanOrEqual(0.1)
    }
  })

  it('derive the same token set', () => {
    const keys = Object.keys(deriveTokens(THEMES[0])).sort()
    for (const theme of THEMES) expect(Object.keys(deriveTokens(theme)).sort()).toEqual(keys)
  })

  it.each(THEMES.map((theme) => [theme.id, theme] as const))('%s keeps text readable', (_id, theme) => {
    expect(contrastRatio(theme.text, theme.background)).toBeGreaterThanOrEqual(7)
    expect(contrastRatio(theme.muted, theme.background)).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(theme.muted, theme.sidebar)).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(theme.text, theme.toolbar)).toBeGreaterThanOrEqual(7)
    // Solid primary and destructive actions need readable labels.
    const tokens = deriveTokens(theme)
    expect(contrastRatio(tokens['--text-on-accent'], theme.accent)).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(tokens['--text-on-danger'], tokens['--danger-fill'])).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(tokens['--star'], theme.sidebar)).toBeGreaterThanOrEqual(3)
    expect(contrastRatio(theme.accent, theme.background)).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(theme.code.comment, theme.codeBackground)).toBeGreaterThanOrEqual(3)
  })

  it('falls back to a theme of the requested kind', () => {
    expect(findTheme('missing', true).dark).toBe(true)
    expect(findTheme('slate', false).id).toBe('sage')
    expect(findTheme('night', true).id).toBe('slate')
    expect(findTheme('retroma', true).id).toBe('retroma')
    expect(findTheme('retroma-light', false).id).toBe('retroma-light')
    // Removed themes fall back to the first theme of their kind.
    for (const id of ['aqua', 'skyline', 'latte', 'porcelain', 'paper', 'sakura', 'lavender']) {
      expect(findTheme(id, false).id).toBe('sage')
    }
    for (const id of ['onedark', 'graphite', 'midnight', 'ember', 'deepsea', 'forest', 'dusk']) {
      expect(findTheme(id, true).id).toBe('slate')
    }
  })

  it.each(THEMES.filter((t) => t.retro).map((t) => [t.id, t] as const))('%s keeps retro chrome readable', (_id, theme) => {
    const retro = theme.retro!
    const tokens = deriveTokens(theme)
    expect(tokens['--retro-frame']).toBe(retro.frame)
    const statusBg = tokens['--retro-status-bg']
    const statusText = tokens['--retro-status-text']
    expect(oklabDistance(statusBg, retro.frame)).toBeLessThan(0.06)
    expect(contrastRatio(statusText, statusBg)).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(statusText, mix(statusText, statusBg, 0.07))).toBeGreaterThanOrEqual(4.5)
    // Ribbon and toolbar icons sit on the frame and on button faces.
    expect(contrastRatio(theme.text, retro.frame)).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(theme.text, retro.button)).toBeGreaterThanOrEqual(7)
    expect(contrastRatio(theme.text, retro.buttonHover)).toBeGreaterThanOrEqual(4.5)
  })

  it('includes 素笺 in light and dark, with grid tables and labeled headings', () => {
    for (const [id, dark] of [['sujian-light', false], ['sujian', true]] as const) {
      const theme = findTheme(id, dark)
      expect(theme.id).toBe(id)
      expect(theme).toMatchObject({ tableStyle: 'grid', headingStyle: 'labeled' })
      // Inline code is an outlined chip.
      expect(deriveTokens(theme)['--inline-code-border']).not.toBe('transparent')
    }
    expect(deriveTokens(findTheme('sage', false))['--inline-code-border']).toBe('transparent')
  })

  it('素笺 light is cream white: white first, only a faint cream hint, neutral text', () => {
    const theme = findTheme('sujian-light', false)
    for (const surface of [theme.background, theme.sidebar, theme.toolbar]) {
      const [l, , b] = oklab(surface)
      expect(l, surface).toBeGreaterThan(0.96)
      // A hint of cream (slightly toward yellow), but no visible warm cast.
      expect(b, surface).toBeGreaterThan(0.002)
      expect(oklchChroma(surface), surface).toBeLessThan(0.008)
    }
    for (const ink of [theme.text, theme.muted, theme.markdown!.heading]) expect(oklchChroma(ink), ink).toBeLessThan(0.01)
    // The file tree sits on the same cream white as the page.
    expect(theme.sidebar).toBe(theme.background)
  })

  it('flat themes derive retro tokens from their own chrome', () => {
    const sage = findTheme('sage', false)
    expect(deriveTokens(sage)['--retro-frame']).toBe(sage.toolbar)
  })

  // The user's taste: Retroma's accent and text colors stay soft, never vivid.
  it.each(['retroma-light', 'retroma', 'sujian-light', 'sujian'])('%s keeps accent and Markdown colors muted', (id) => {
    const theme = THEMES.find((t) => t.id === id)!
    const md = theme.markdown!
    for (const color of [theme.accent, md.heading, ...(md.headings ?? []), md.bold, md.italic, md.link, md.inlineCode]) {
      expect(oklchChroma(color), color).toBeLessThanOrEqual(0.1)
    }
  })

  // Soft colors must still read as different: emphasis apart from body text
  // and from each other, neighbouring heading levels apart (OKLab distance).
  it.each(['retroma-light', 'retroma'])('%s keeps emphasis colors distinguishable', (id) => {
    const theme = THEMES.find((t) => t.id === id)!
    const md = theme.markdown!
    const emphasis = { bold: md.bold, italic: md.italic, link: md.link, code: md.inlineCode }
    for (const [role, color] of Object.entries(emphasis)) {
      expect(oklabDistance(color, theme.text), `${role} vs text`).toBeGreaterThanOrEqual(0.1)
    }
    const pairs = [['bold', 'italic'], ['bold', 'link'], ['italic', 'link']] as const
    for (const [a, b] of pairs) expect(oklabDistance(emphasis[a], emphasis[b]), `${a} vs ${b}`).toBeGreaterThanOrEqual(0.08)
    const headings = md.headings!
    for (let n = 1; n < headings.length; n++) {
      expect(oklabDistance(headings[n], headings[n - 1]), `H${n} vs H${n + 1}`).toBeGreaterThanOrEqual(0.05)
      expect(oklabDistance(headings[n], theme.text), `H${n + 1} vs text`).toBeGreaterThanOrEqual(0.09)
    }
  })

  it('measures OKLab distance', () => {
    expect(oklabDistance('#123456', '#123456')).toBe(0)
    expect(oklabDistance('#000000', '#ffffff')).toBeCloseTo(1, 2)
  })

  it('measures chroma in OKLCH', () => {
    expect(oklchChroma('#808080')).toBeLessThan(0.001)
    expect(oklchChroma('#ff0000')).toBeCloseTo(0.258, 2)
  })

  it('mixes colors linearly', () => {
    expect(mix('#ffffff', '#000000', 0.5)).toBe('#808080')
    expect(mix('#123456', '#abcdef', 0)).toBe('#abcdef')
  })
})

describe('readable chrome in every theme', () => {
  /** An rgba() token painted over a solid background. */
  const over = (token: string, base: string) => {
    const m = /^rgba\((\d+), (\d+), (\d+), ([\d.]+)\)$/.exec(token)!
    const hex = `#${[m[1], m[2], m[3]].map((n) => Number(n).toString(16).padStart(2, '0')).join('')}`
    return mix(hex, base, Number(m[4]))
  }

  it.each(THEMES.map((t) => [t.id, t] as const))('%s: faint hint text stays readable on every panel', (_id, theme) => {
    const tokens = deriveTokens(theme)
    for (const bg of [theme.background, theme.sidebar, theme.toolbar, theme.elevated]) {
      expect(contrastRatio(tokens['--text-tertiary'], bg)).toBeGreaterThanOrEqual(4.5)
    }
  })

  it.each(THEMES.map((t) => [t.id, t] as const))('%s: every syntax role remains readable on code blocks', (_id, theme) => {
    for (const [role, color] of Object.entries(theme.code)) {
      expect(contrastRatio(color, theme.codeBackground), role).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('黄蜂 dark keeps every heading level warm, none a cold neutral gray', () => {
    for (const color of findTheme('wasp', true).markdown!.headings!) expect(oklchChroma(color), color).toBeGreaterThanOrEqual(0.008)
  })

  it.each(THEMES.map((t) => [t.id, t] as const))('%s: text on the current search match stays readable', (_id, theme) => {
    const tokens = deriveTokens(theme)
    expect(contrastRatio(theme.text, over(tokens['--search-match-current'], theme.background))).toBeGreaterThanOrEqual(4.5)
    // Other matches stay visible on the page.
    expect(contrastRatio(over(tokens['--search-match'], theme.background), theme.background)).toBeGreaterThanOrEqual(1.1)
  })
})
