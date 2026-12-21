import { findAccent } from '../../../shared/accents'
import type { ThemeSpec } from './themes'

/**
 * The theme with the user's accent (Settings › 外观 › 强调色) in place of its
 * own: buttons, switches, focus rings and the cursor follow from `accent`;
 * links, the selected sidebar row and text selection are spelled out by some
 * themes, so they are replaced too. '' keeps the theme as it is.
 */
export function withAccent(theme: ThemeSpec, id: string): ThemeSpec {
  const preset = findAccent(id)
  if (!preset) return theme
  const accent = theme.dark ? preset.dark : preset.light
  const accentInk = !theme.dark && id === 'soft-white' ? '#505458' : undefined
  return {
    ...theme,
    accent,
    accentInk,
    selection: undefined,
    sidebarActive: undefined,
    markdown: theme.markdown && { ...theme.markdown, link: accentInk ?? accent }
  }
}
