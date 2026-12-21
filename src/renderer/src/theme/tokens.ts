/**
 * Theme palette -> semantic CSS variables. Components only ever reference
 * these variables (never raw colors), mirroring Moeka's theme -> style split.
 */
import { contrastRatio, mix, readableOn, withAlpha } from './color'
import type { CodePalette, ThemeSpec } from './themes'

export type ThemeTokens = Record<string, string>

/** Highlight colors before tinting into the page background. */
const HIGHLIGHT_HUES = { yellow: '#ffd60a', green: '#34c759', blue: '#3d8bff', red: '#ff5a4f' } as const

/** Syntax color variables of a code palette (also set by the terminal code style). */
export function codeTokens(code: CodePalette): ThemeTokens {
  return {
    '--code-keyword': code.keyword,
    '--code-string': code.string,
    '--code-number': code.number,
    '--code-comment': code.comment,
    '--code-function': code.func,
    '--code-type': code.type,
    '--code-property': code.property,
    '--code-tag': code.tag,
    '--code-operator': code.operator
  }
}

export function deriveTokens(spec: ThemeSpec): ThemeTokens {
  const { background: bg, text, dark, retro } = spec
  const accent = spec.accentInk ?? spec.accent
  const ink = dark ? '#ffffff' : '#000000'
  // Keep small labels muted while meeting 4.5:1 on all standard panels.
  const surfaces = [bg, spec.sidebar, spec.toolbar, spec.elevated]
  const faint = mix(spec.muted, bg, dark ? 0.7 : 0.78)
  let tertiary = faint
  for (let step = 1; step <= 20 && surfaces.some((surface) => contrastRatio(tertiary, surface) < 4.5); step++) {
    tertiary = mix(text, faint, step / 20)
  }
  // Solid destructive button/menu-item fill: white text stays >= 4.5:1 in both
  // light and dark themes (dark themes use pastel danger text that is too light
  // for a white label on top of it).
  let dangerFill = spec.danger
  for (let step = 1; step <= 20 && contrastRatio('#ffffff', dangerFill) < 4.5; step++) {
    dangerFill = mix('#1a0808', spec.danger, step / 20)
  }
  // Starred icon color: warm amber that meets >= 3:1 non-text contrast on every sidebar.
  let star = dark ? '#e6b44c' : '#b87d00'
  for (let step = 1; step <= 20 && contrastRatio(star, spec.sidebar) < 3.2; step++) {
    star = mix(dark ? '#fff4d4' : '#5c3c00', star, step / 20)
  }
  const md = spec.markdown ?? {
    heading: spec.bright,
    bold: spec.bright,
    italic: text,
    strikethrough: spec.muted,
    inlineCode: text,
    inlineCodeBackground: withAlpha(text, dark ? 0.12 : 0.07),
    link: accent,
    listMarker: mix(spec.muted, bg, 0.85)
  }
  // Keep selection on the same surface, not a second primary button. A quiet
  // fill plus readable ink works for both theme-owned and user-chosen accents.
  const selected = spec.sidebarActive ?? mix(accent, spec.sidebar, dark ? 0.17 : 0.12)
  let selectedText = mix(accent, text, 0.36)
  if (contrastRatio(selectedText, selected) < 4.5) selectedText = readableOn(selected)
  // Focus must survive every panel, including Retroma's frame, rather than
  // disappearing as a low-alpha wash where two adjacent surfaces meet.
  const focusSurfaces = [...surfaces, selected, ...(retro ? [retro.frame, retro.button] : [])]
  const softFocus = mix(accent, bg, 0.56)
  let focus = softFocus
  for (let step = 1; step <= 20 && focusSurfaces.some((surface) => contrastRatio(focus, surface) < 3); step++) {
    focus = mix(accent, softFocus, step / 20)
  }
  if (focusSurfaces.some((surface) => contrastRatio(focus, surface) < 3)) focus = text
  return {
    '--bg-primary': bg,
    '--bg-primary-solid': bg,
    '--bg-sidebar': spec.sidebar,
    '--bg-sidebar-solid': spec.sidebar,
    '--bg-toolbar': spec.toolbar,
    '--bg-toolbar-solid': spec.toolbar,
    '--bg-elevated': spec.elevated,
    // Translucent material for popovers, menus and sheets (with backdrop blur).
    '--bg-popover': spec.elevated,
    '--bg-hover': withAlpha(ink, dark ? 0.08 : 0.05),
    '--bg-active': withAlpha(ink, dark ? 0.13 : 0.08),
    '--bg-selected-muted': withAlpha(ink, dark ? 0.16 : 0.1),
    '--bg-code': spec.codeBackground,
    '--bg-inline-code': md.inlineCodeBackground,
    '--inline-code-border': md.inlineCodeBorder ?? 'transparent',
    '--bg-input': mix(spec.elevated, spec.sidebar, dark ? 0.78 : 0.85),
    '--bg-table-head': mix(text, bg, dark ? 0.06 : 0.035),
    '--bg-table-stripe': mix(text, bg, dark ? 0.025 : 0.015),

    '--separator': withAlpha(ink, dark ? 0.14 : 0.1),
    '--border-primary': spec.border,
    '--border-subtle': mix(spec.border, bg, 0.6),
    '--border-strong': mix(text, spec.border, 0.3),
    '--border-control': withAlpha(ink, dark ? 0.2 : 0.14),

    '--text-primary': text,
    '--text-secondary': spec.muted,
    '--text-tertiary': tertiary,
    '--text-bright': spec.bright,
    '--text-accent': accent,
    '--text-on-accent': readableOn(spec.accent),
    '--accent-fill': spec.accent,
    '--accent-edge': spec.accentInk ? '#929597' : 'transparent',

    '--accent': accent,
    '--accent-hover': mix(ink, spec.accent, 0.1),
    '--accent-soft': withAlpha(accent, dark ? 0.22 : 0.12),
    '--danger': spec.danger,
    '--danger-fill': dangerFill,
    '--text-on-danger': readableOn(dangerFill),
    '--danger-soft': withAlpha(spec.danger, 0.14),
    '--warning': spec.warning,
    '--warning-soft': withAlpha(spec.warning, 0.15),
    '--success': spec.success,
    '--star': star,

    // Reading highlights (==text==, <mark class>): solid tints of the page, so
    // they look the same in the editor, exports and print.
    ...Object.fromEntries(
      Object.entries(HIGHLIGHT_HUES).map(([name, hue]) => [`--hl-${name}`, mix(hue, bg, dark ? 0.3 : 0.34)])
    ),

    '--cursor': accent,
    '--selection': spec.selection ?? withAlpha(accent, dark ? 0.36 : 0.22),
    '--sidebar-active': selected,
    '--sidebar-active-text': selectedText,
    '--focus-ring': focus,
    '--search-match': withAlpha(spec.warning, 0.2),
    // Light enough for the text on it to stay readable; an outline (editor/setup.ts) marks it as current.
    '--search-match-current': withAlpha(spec.warning, 0.38),

    '--heading': md.heading,
    // H6 keeps its quieter secondary color unless the theme sets levels.
    ...Object.fromEntries(
      [1, 2, 3, 4, 5, 6].map((n) => [`--heading-${n}`, md.headings?.[n - 1] ?? (n === 6 ? spec.muted : md.heading)])
    ),
    '--md-bold': md.bold,
    '--md-italic': md.italic,
    '--md-strike': md.strikethrough,
    '--md-code': md.inlineCode,
    '--link': md.link,
    '--marker': mix(spec.muted, bg, 0.7),
    '--list-marker': md.listMarker,
    '--quote-bar': mix(spec.muted, bg, dark ? 0.45 : 0.35),
    '--checkbox': spec.success,
    '--checkbox-check': readableOn(spec.success),
    '--line-highlight': withAlpha(accent, dark ? 0.09 : 0.06),
    '--hr': spec.rule ?? spec.border,

    '--scrollbar': withAlpha(text, dark ? 0.24 : 0.2),
    '--scrollbar-hover': withAlpha(text, dark ? 0.4 : 0.36),
    '--shadow-popover': dark
      ? '0 0 0 0.5px rgba(255, 255, 255, 0.12), 0 8px 28px rgba(0, 0, 0, 0.34), 0 2px 6px rgba(0, 0, 0, 0.18)'
      : '0 0 0 0.5px rgba(0, 0, 0, 0.12), 0 8px 28px rgba(0, 0, 0, 0.11), 0 2px 6px rgba(0, 0, 0, 0.05)',
    '--shadow-control': dark ? '0 0.5px 1px rgba(0, 0, 0, 0.4)' : '0 0.5px 1px rgba(0, 0, 0, 0.12)',
    '--overlay': dark ? 'rgba(0, 0, 0, 0.35)' : 'rgba(0, 0, 0, 0.12)',

    ...codeTokens(spec.code),

    // Raised retro chrome (only drawn under data-look="retro"); flat themes
    // fall back to their own chrome so the token set stays the same.
    '--retro-frame': retro?.frame ?? spec.toolbar,
    '--retro-groove': retro?.groove ?? spec.border,
    '--retro-status-bg': retro ? mix(bg, retro.frame, 0.24) : spec.toolbar,
    '--retro-status-text': retro ? text : spec.muted,
    '--retro-outline': retro?.outline ?? spec.border,
    '--retro-button': retro?.button ?? spec.elevated,
    '--retro-button-hover': retro?.buttonHover ?? spec.elevated,
    '--retro-button-pressed': retro?.buttonPressed ?? spec.sidebar,
    '--retro-shade': retro?.shade ?? 'transparent',
    '--retro-shine': retro?.shine ?? 'transparent'
  }
}

/** Applies tokens to :root at once (theme/transition.ts handles any cross-fade). */
export function applyTokens(spec: ThemeSpec, tokens: ThemeTokens): void {
  const root = document.documentElement
  for (const [name, value] of Object.entries(tokens)) root.style.setProperty(name, value)
  root.style.colorScheme = spec.dark ? 'dark' : 'light'
  root.dataset.theme = spec.id
  root.dataset.appearance = spec.dark ? 'dark' : 'light'
  root.dataset.look = spec.retro ? 'retro' : 'flat'
  root.dataset.headings = spec.headingStyle ?? 'accent'
}
