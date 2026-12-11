/**
 * Theme "looks" beyond colors, including tables, headings and ornaments. Each look is
 * defined once and emitted for two targets, so the editor and HTML/PDF
 * exports always match:
 *   - editor: scoped by `data-table` / `data-headings` on <html>, set from the
 *     theme and the user's settings (see App.svelte, applyTokens);
 *   - export: plain `table` / `th` / `h1` selectors after the base styles.
 * The base styles (card tables, accent headings) live in editor/tables.ts,
 * editor/live-preview.ts and lib/export-html.ts; looks only override them.
 */
import type { CodeStyleSetting, TableStyleSetting } from '../../../shared/settings'
import { DARK_CODE, type ThemeSpec } from './themes'
import { codeTokens } from './tokens'

export type TableStyle = 'card' | 'grid' | 'minimal' | 'zebra' | 'lined'
export type HeadingStyle = 'accent' | 'labeled'

export const TABLE_STYLES: readonly TableStyle[] = ['card', 'grid', 'minimal', 'zebra', 'lined']

export type LookTarget = 'editor' | 'export'

export function resolveTableStyle(setting: TableStyleSetting, theme: ThemeSpec): TableStyle {
  return setting === 'theme' ? (theme.tableStyle ?? 'card') : setting
}

/** One rule: the part of the table it styles ('' is the table's frame) and its declarations. */
type Rule = readonly [part: string, declarations: string]

const TABLE_RULES: Record<TableStyle, readonly Rule[]> = {
  card: [],
  // A full thin grid on the page color, a light header strip with small accent captions.
  grid: [
    ['', 'border: 1px solid var(--border-primary); border-radius: 6px; box-shadow: none; background: var(--bg-primary);'],
    [
      'th',
      'padding: 6px 12px; font-size: 0.85em; letter-spacing: 0.02em; color: var(--accent); background: color-mix(in srgb, var(--text-primary) 5%, var(--bg-primary)); border-bottom: 1px solid var(--border-primary);'
    ],
    ['td', 'padding: 6px 12px; border-bottom: 1px solid var(--border-primary);'],
    ['th + th', 'box-shadow: none; border-left: 1px solid var(--border-primary);'],
    ['td + td', 'border-left: 1px solid var(--border-primary);'],
    ['td:first-child', 'font-weight: 400; color: var(--text-primary);']
  ],
  // Academic "booktabs": rules above, below and under the header; nothing else.
  minimal: [
    [
      '',
      'border: none; border-top: 2px solid var(--text-primary); border-bottom: 2px solid var(--text-primary); border-radius: 0; box-shadow: none; background: transparent;'
    ],
    ['th', 'color: var(--text-bright); background: none; border-bottom: 1px solid var(--text-primary);'],
    ['th + th', 'box-shadow: none;'],
    ['td', 'border-bottom: none;']
  ],
  // Frameless, soft alternate rows, an accent rule under the header.
  zebra: [
    ['', 'border: none; border-radius: 8px; box-shadow: none; background: transparent;'],
    ['th', 'color: var(--text-bright); background: none; border-bottom: 2px solid color-mix(in srgb, var(--accent) 45%, transparent);'],
    ['th + th', 'box-shadow: none;'],
    ['td', 'border-bottom: none;'],
    ['tbody tr:nth-child(even) td', 'background: color-mix(in srgb, var(--text-primary) 5%, transparent);'],
    ['td:first-child', 'font-weight: 400; color: var(--text-primary);']
  ],
  // Only hairlines between rows, roomy, the first column as row titles.
  lined: [
    ['', 'border: none; border-radius: 0; box-shadow: none; background: transparent;'],
    ['th', 'padding-left: 4px; color: var(--text-secondary); background: none; border-bottom: 1px solid var(--border-strong);'],
    ['th + th', 'box-shadow: none;'],
    ['td', 'padding: 11px 16px 11px 4px; border-bottom: 1px solid var(--separator);'],
    ['td:first-child', 'font-weight: 600; color: var(--text-bright);']
  ]
}

export function tableStyleCss(style: TableStyle, target: LookTarget): string {
  const scope = `:root[data-table="${style}"] .cm-lp-table-wrap`
  return TABLE_RULES[style]
    .map(([part, declarations]) => {
      const selector = target === 'editor' ? (part ? `${scope} ${part}` : scope) : part || 'table'
      return `${selector} { ${declarations} }`
    })
    .join('\n')
}

export type CodeStyle = 'card' | 'paper' | 'terminal' | 'minimal' | 'grid'

export const CODE_STYLES: readonly CodeStyle[] = ['card', 'paper', 'terminal', 'minimal', 'grid']

export function resolveCodeStyle(setting: CodeStyleSetting, theme: ThemeSpec): CodeStyle {
  return setting === 'theme' ? (theme.codeStyle ?? 'card') : setting
}

/** Terminal face: one dark palette, whatever the theme. */
const TERMINAL_BG = '#1c1e22'
const TERMINAL_HEAD = '#26292e'
const terminalVars = Object.entries(codeTokens(DARK_CODE))
  .map(([name, color]) => `${name}: ${color};`)
  .join(' ')
const GRID_PAPER =
  'background-image: linear-gradient(color-mix(in srgb, var(--text-primary) 6%, transparent) 1px, transparent 1px), linear-gradient(90deg, color-mix(in srgb, var(--text-primary) 6%, transparent) 1px, transparent 1px); background-size: 1.6em 1.6em;'

/**
 * Code block looks. The editor draws a block as one decorated line per row
 * (first, head, last), the export as a single pre.code; each rule names the
 * part for both. Card is the base look (editor/live-preview.ts, export-html.ts).
 */
type CodeRule = readonly [editor: string, exported: string, declarations: string]

const CODE_RULES: Record<CodeStyle, readonly CodeRule[]> = {
  card: [],
  // The page itself with a thin outline: the lightest look.
  paper: [
    ['.cm-lp-code', 'pre.code', '--code-edge: var(--border-primary); background-color: var(--bg-primary);'],
    ['.cm-lp-code-head', '.code-label', 'background: none;']
  ],
  terminal: [
    ['.cm-lp-code', 'pre.code', `--code-edge: ${TERMINAL_BG}; ${terminalVars} color: #e4e6ea; background-color: ${TERMINAL_BG};`],
    ['.cm-lp-code', 'pre.code code', 'color: #e4e6ea;'],
    ['.cm-lp-code-head', '.code-label', `color: #aab0ba; background: ${TERMINAL_HEAD};`],
    ['.cm-lp-code-lang, .cm-lp-code-copy', '.code-label', 'color: #aab0ba;']
  ],
  // No box: an accent bar down the left edge.
  minimal: [
    ['.cm-lp-code', 'pre.code', '--code-edge: transparent; background-color: transparent; border-radius: 0 !important;'],
    ['.cm-lp-code, .cm-lp-code-first, .cm-lp-code-last, .cm-lp-code-head, .cm-lp-code-first.cm-lp-code-last', 'pre.code', 'box-shadow: inset 3px 0 0 color-mix(in srgb, var(--accent) 50%, transparent); border: none;'],
    ['.cm-lp-code-head', '.code-label', 'background: none;']
  ],
  // Grid paper whose squares match the line height.
  grid: [['.cm-lp-code', 'pre.code', GRID_PAPER]]
}

export function codeStyleCss(style: CodeStyle, target: LookTarget): string {
  const scope = `:root[data-code="${style}"] `
  return CODE_RULES[style]
    .map(([editor, exported, declarations]) => {
      const selector = target === 'editor' ? editor.split(', ').map((part) => scope + part).join(', ') : exported
      return `${selector} { ${declarations} }`
    })
    .join('\n')
}

const LEVELS = [1, 2, 3, 4, 5, 6] as const

/**
 * Labeled headings: a small "H1".."H6" in the left margin on the heading's
 * baseline (an inline block with a negative margin, so it never shifts the
 * text), plain headings without accent ornaments, and a rule under H1.
 */
function labeledRules(): Rule[] {
  return [
    [
      'h1',
      'background-image: none; padding-bottom: 0.3em !important; margin-bottom: 0.35em; border-bottom: 1px solid var(--heading-1, var(--heading));'
    ],
    ...LEVELS.map(
      (n): Rule => [
        `h${n}::before`,
        `content: "H${n}"; display: inline-block; position: static; box-sizing: border-box; width: 28px; height: auto; margin-left: -28px; padding-right: 5px; text-align: right; vertical-align: baseline; font-size: 11px; font-weight: 600; letter-spacing: 0; line-height: 1; color: var(--text-tertiary); background: none; border-radius: 0;`
      ]
    )
  ]
}

export function headingStyleCss(style: HeadingStyle, target: LookTarget): string {
  if (style === 'accent') return ''
  return labeledRules()
    .map(([part, declarations]) => {
      const selector =
        target === 'editor'
          ? `:root[data-headings="${style}"] ${part.replace(/^h(\d)/, '.cm-lp-heading.cm-lp-h$1')}`
          : part
      return `${selector} { ${declarations} }`
    })
    .join('\n')
}

export function sakuraCreamCss(target: LookTarget): string {
  const editor = target === 'editor'
  const scope = editor ? ':root[data-theme="sakura-cream"] ' : ''
  const rule = scope + (editor ? '.cm-lp-hr' : 'hr')
  const quoteTop = scope + (editor ? '.cm-lp-quote-first' : 'blockquote')
  const quoteBottom = scope + (editor ? '.cm-lp-quote-last' : 'blockquote')
  const inlineCode = scope + (editor ? '.cm-lp-inline-code' : ':not(pre) > code')
  return `
    ${quoteTop} { border-top-left-radius: 18px; border-top-right-radius: 18px; }
    ${quoteBottom} { border-bottom-left-radius: 18px; border-bottom-right-radius: 18px; }
    ${inlineCode} { border-radius: 999px; padding-inline: 0.45em; }
    ${rule} { background: none; }
    ${rule}::after {
      width: min(100%, 144px);
      height: 10px;
      /* Pair two half-height arcs to draw one wave every 24px. */
      background:
        radial-gradient(circle at 6px 9.5px, transparent 6.5px, var(--hr) 7px 8px, transparent 8.5px) left top / 24px 5px repeat-x,
        radial-gradient(circle at 18px -4.5px, transparent 6.5px, var(--hr) 7px 8px, transparent 8.5px) left bottom / 24px 5px repeat-x;
      box-shadow: none;
      transform: translate(-50%, -50%);
      mask-image: linear-gradient(90deg, transparent, black 16%, black 84%, transparent);
    }
  `
}

/** Film grain: sparse light specks from SVG noise, tiled over the page. */
const GRAIN =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='180' height='180'%3E%3Cfilter id='g'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 7 -4.2'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23g)' opacity='0.11'/%3E%3C/svg%3E\")"

/**
 * 制图 Drafting, a drafting table at night: grain on the page (screen only),
 * rules drawn as ruler ticks and figures framed like mounted cards. Its grid
 * paper code is the "grid" code style (theme.codeStyle).
 */
export function draftingCss(target: LookTarget): string {
  const editor = target === 'editor'
  const scope = editor ? ':root[data-theme="drafting"] ' : ''
  const rule = scope + (editor ? '.cm-lp-hr' : 'hr')
  const image = scope + (editor ? '.cm-lp-image img' : 'img:not(figure.diagram img)')
  const minor = 'var(--hr)'
  const major = 'color-mix(in srgb, var(--text-primary) 55%, var(--hr))'
  const band = 'color-mix(in srgb, var(--hr) 18%, transparent)'
  return `
    ${editor ? `${scope}.main .cm-editor { background-image: ${GRAIN}; background-size: 180px 180px; }` : ''}
    ${rule} {
      height: 22px;
      background:
        repeating-linear-gradient(90deg, ${major} 0 1px, transparent 1px 50px) left 5px center / 100% 12px no-repeat,
        repeating-linear-gradient(90deg, ${minor} 0 1px, transparent 1px 10px) left 5px center / 100% 7px no-repeat,
        linear-gradient(${band}, ${band}) center / 100% 22px no-repeat;
      border-radius: 6px;
      mask-image: linear-gradient(90deg, transparent, black 4%, black 96%, transparent);
    }
    ${rule}::after { content: none; display: none; }
    ${editor ? `${scope}.cm-lp-image { padding: 10px 7px; }` : ''}
    ${image} {
      border-radius: 16px;
      box-shadow: 0 0 0 5px var(--bg-primary), 0 0 0 6px color-mix(in srgb, var(--text-primary) 16%, transparent), 0 18px 40px -18px rgba(0, 0, 0, 0.7);
      ${editor ? '' : 'margin: 7px;'}
    }
  `
}

/** Every look for the editor, each inert until <html> carries its data attribute. */
export function editorLooksCss(): string {
  return [
    ...TABLE_STYLES.map((s) => tableStyleCss(s, 'editor')),
    ...CODE_STYLES.map((s) => codeStyleCss(s, 'editor')),
    headingStyleCss('labeled', 'editor'),
    sakuraCreamCss('editor'),
    draftingCss('editor')
  ].filter(Boolean).join('\n')
}
