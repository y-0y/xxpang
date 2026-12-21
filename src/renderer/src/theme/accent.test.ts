import { describe, expect, it } from 'vitest'
import { ACCENTS } from '../../../shared/accents'
import { contrastRatio, oklabDistance, oklchChroma } from './color'
import { withAccent } from './accent'
import { THEMES } from './themes'
import { deriveTokens } from './tokens'

describe('accent colors', () => {
  it('offers seven soft, clearly different accents', () => {
    // Labels may evolve; saved selections keep working across upgrades.
    expect(ACCENTS.map((item) => item.id)).toEqual(['sage', 'mist', 'lavender', 'rose', 'amber', 'graphite', 'soft-white'])
    for (const accent of ACCENTS) {
      expect(oklchChroma(accent.light), accent.id).toBeLessThanOrEqual(0.065)
      expect(oklchChroma(accent.dark), accent.id).toBeLessThanOrEqual(0.065)
    }
    for (const a of ACCENTS) {
      for (const b of ACCENTS) {
        if (a === b) continue
        expect(oklabDistance(a.light, b.light), `${a.id}/${b.id}`).toBeGreaterThan(0.075)
        expect(oklabDistance(a.dark, b.dark), `${a.id}/${b.id} dark`).toBeGreaterThan(0.075)
      }
    }
  })

  it('leaves the theme alone when following it', () => {
    for (const theme of THEMES) expect(withAccent(theme, '')).toBe(theme)
    expect(withAccent(THEMES[0], 'no-such-accent')).toBe(THEMES[0])
  })

  it.each(THEMES.map((t) => [t.id, t] as const))('%s keeps links and accent buttons readable with every accent', (_id, theme) => {
    for (const accent of ACCENTS) {
      const spec = withAccent(theme, accent.id)
      const tokens = deriveTokens(spec)
      expect(spec.accent).toBe(theme.dark ? accent.dark : accent.light)
      for (const surface of [theme.background, theme.sidebar, theme.toolbar, theme.elevated, tokens['--bg-input']]) {
        expect(contrastRatio(tokens['--text-accent'], surface), accent.id).toBeGreaterThanOrEqual(4.5)
        expect(contrastRatio(tokens['--link'], surface), accent.id).toBeGreaterThanOrEqual(4.5)
      }
      expect(contrastRatio(tokens['--text-on-accent'], spec.accent), accent.id).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(tokens['--sidebar-active-text'], tokens['--sidebar-active']), accent.id).toBeGreaterThanOrEqual(4.5)
    }
  })
})

describe('workbench surface contrast', () => {
  it.each(THEMES.map((t) => [t.id, t] as const))('%s: controls, focus and selection work with all seven accent choices', (_id, base) => {
    for (const choice of ['', ...ACCENTS.map((item) => item.id)]) {
      const theme = withAccent(base, choice)
      const tokens = deriveTokens(theme)
      const surfaces = [theme.background, theme.sidebar, theme.toolbar, theme.elevated, tokens['--bg-input']]
      if (theme.retro) surfaces.push(theme.retro.frame, theme.retro.button)
      for (const bg of surfaces) {
        expect(contrastRatio(tokens['--focus-ring'], bg), 'keyboard focus').toBeGreaterThanOrEqual(3)
        expect(contrastRatio(tokens['--text-primary'], bg), 'body text').toBeGreaterThanOrEqual(4.5)
      }
      expect(contrastRatio(tokens['--focus-ring'], tokens['--sidebar-active']), 'focused menu row').toBeGreaterThanOrEqual(3)
      expect(contrastRatio(tokens['--sidebar-active-text'], tokens['--sidebar-active']), 'selected row').toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(tokens['--text-on-accent'], tokens['--accent-hover']), 'pressed button').toBeGreaterThanOrEqual(4.5)
      // The selected file is a tint on the navigation surface, not a primary button.
      expect(oklabDistance(theme.sidebar, tokens['--sidebar-active']), 'soft selected surface').toBeLessThan(0.18)
    }
  })
})
