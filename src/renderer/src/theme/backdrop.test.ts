import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '../../../shared/settings'
import { backdropVars, backgroundUrl } from './backdrop'
import { THEMES } from './themes'

describe('backdropVars', () => {
  const theme = THEMES[0]

  it('does nothing without an image', () => {
    expect(backdropVars(theme, { ...DEFAULT_SETTINGS })).toEqual({ active: false, glassContent: false, vars: {} })
  })

  it('keeps the content layer opaque by default while frosting chrome panels', () => {
    const { active, glassContent, vars } = backdropVars(theme, {
      ...DEFAULT_SETTINGS,
      backgroundImage: 'bg-abc.png',
      backgroundFit: 'tile',
      glassOpacity: 0.5,
      glassBlur: 12
    })
    expect(active).toBe(true)
    expect(glassContent).toBe(false)
    expect(vars['--backdrop-image']).toBe(`url("${backgroundUrl('bg-abc.png')}")`)
    expect(vars['--backdrop-repeat']).toBe('repeat')
    expect(vars['--glass-blur']).toBe('12px')
    expect(vars['--bg-primary']).toBe(theme.background)
    expect(vars['--bg-sidebar']).toMatch(/, 0\.43\)$/)
  })

  it('frosts the content layer too when glassContent is enabled', () => {
    const { active, glassContent, vars } = backdropVars(theme, {
      ...DEFAULT_SETTINGS,
      backgroundImage: 'bg-abc.png',
      glassOpacity: 0.5,
      glassContent: true
    })
    expect(active).toBe(true)
    expect(glassContent).toBe(true)
    expect(vars['--bg-primary']).toMatch(/^rgba\(.*, 0\.5\)$/)
  })
})
