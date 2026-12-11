import { describe, expect, it } from 'vitest'
import { ACCENTS } from '../../../shared/accents'
import { contrastRatio, oklabDistance, oklchChroma } from './color'
import { withAccent } from './accent'
import { THEMES } from './themes'
import { deriveTokens } from './tokens'

describe('accent colors', () => {
  it('offers six soft, clearly different accents', () => {
    expect(ACCENTS).toHaveLength(6)
    for (const accent of ACCENTS) {
      expect(oklchChroma(accent.light), accent.id).toBeLessThanOrEqual(0.11)
      expect(oklchChroma(accent.dark), accent.id).toBeLessThanOrEqual(0.11)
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
      expect(contrastRatio(spec.markdown?.link ?? spec.accent, theme.background), accent.id).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(tokens['--text-on-accent'], spec.accent), accent.id).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(tokens['--sidebar-active-text'], tokens['--sidebar-active']), accent.id).toBeGreaterThanOrEqual(4.5)
    }
  })
})
