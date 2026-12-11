/**
 * Background image + frosted glass. With an image set, the window draws the
 * picture behind everything and the chrome (sidebar, toolbar, editor, status
 * bar, outline) becomes translucent panels with a backdrop blur, the way
 * macOS vibrancy works. Without an image nothing changes.
 */
import type { Settings } from '../../../shared/settings'
import { mix, withAlpha } from './color'
import type { ThemeSpec } from './themes'
import { deriveTokens } from './tokens'

export function backgroundUrl(name: string): string {
  return `xxpang-bg://image/${encodeURIComponent(name)}`
}

export interface BackdropVars {
  active: boolean
  glassContent: boolean
  vars: Record<string, string>
}

/** Pure: the CSS variables for a theme and the background settings. */
export function backdropVars(theme: ThemeSpec, settings: Settings): BackdropVars {
  if (!settings.backgroundImage) return { active: false, glassContent: false, vars: {} }
  const glass = settings.glassOpacity
  const glassContent = settings.glassContent
  const clamp = (value: number) => Math.min(1, Math.max(0, value))
  const tokens = deriveTokens(theme)
  /** A theme token made translucent so the glass shows through it too. */
  const glassy = (name: string, strength: number) =>
    `color-mix(in srgb, ${tokens[name]} ${Math.round(clamp(strength) * 100)}%, transparent)`
  return {
    active: true,
    glassContent,
    vars: {
      '--backdrop-base': theme.background,
      '--backdrop-image': `url("${backgroundUrl(settings.backgroundImage)}")`,
      '--backdrop-size': settings.backgroundFit === 'tile' ? 'auto' : settings.backgroundFit,
      '--backdrop-repeat': settings.backgroundFit === 'tile' ? 'repeat' : 'no-repeat',
      '--backdrop-opacity': String(settings.backgroundOpacity),
      '--backdrop-blur': `${settings.backgroundBlur}px`,
      '--glass-blur': `${settings.glassBlur}px`,
      // Functional layer (sidebar, toolbar) stays translucent glass; the content
      // layer (editor document) stays opaque unless the user opts into glassContent.
      '--bg-primary': glassContent ? withAlpha(theme.background, clamp(glass)) : theme.background,
      // Dark panels over a bright picture wash out, so dark themes keep the
      // sidebar as opaque as the document instead of clearer.
      '--bg-sidebar': withAlpha(theme.sidebar, clamp(theme.dark ? glass : glass * 0.86)),
      // Faded text tuned for opaque panels is too faint on glass: lift it.
      '--text-secondary': mix(theme.text, theme.muted, 0.35),
      '--text-tertiary': theme.muted,
      '--glass-text-shadow': theme.dark ? '0 1px 2px rgba(0, 0, 0, 0.45)' : 'none',
      '--bg-toolbar': withAlpha(theme.toolbar, clamp(glass * 0.92)),
      ...(glassContent
        ? {
            '--bg-code': withAlpha(theme.codeBackground, clamp(glass + 0.15)),
            '--bg-table-head': glassy('--bg-table-head', glass + 0.1),
            '--bg-table-stripe': glassy('--bg-table-stripe', glass * 0.6),
            '--bg-inline-code': glassy('--bg-inline-code', glass + 0.1)
          }
        : {}),
      '--line-highlight': withAlpha(theme.accent, theme.dark ? 0.14 : 0.1)
    }
  }
}

const applied = new Set<string>()

/** Applies (or removes) the backdrop variables on :root after the theme tokens. */
export function applyBackdrop(theme: ThemeSpec, settings: Settings): void {
  const root = document.documentElement
  const { active, glassContent, vars } = backdropVars(theme, settings)
  // Variables owned only by the backdrop are cleared when it turns off; the
  // overridden theme tokens are re-set by applyTokens before this runs.
  for (const name of applied) if (!(name in vars) && name.startsWith('--backdrop')) root.style.removeProperty(name)
  applied.clear()
  for (const [name, value] of Object.entries(vars)) {
    root.style.setProperty(name, value)
    applied.add(name)
  }
  root.classList.toggle('has-backdrop', active)
  root.classList.toggle('has-glass-content', active && glassContent)
}
