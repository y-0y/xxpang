/** User preferences. Persisted to `settings.yaml`, which users may hand-edit. */
import { findAccent } from './accents'
import { FILE_SORTS, type FileSort } from './file-sort'
import { codeStack, textStack } from './fonts'
import { isKeySpec, normalizeShortcuts } from './shortcuts'

export type Appearance = 'auto' | 'light' | 'dark'

/** Edit: live preview. Reading: rendered, read-only. Source: raw Markdown. */
export type DocumentMode = 'edit' | 'reading' | 'source'

export const DOCUMENT_MODES: readonly DocumentMode[] = ['edit', 'reading', 'source']

/** How a background image fills the window. */
export type BackgroundFit = 'cover' | 'contain' | 'tile'

/** Search engine the web view plugin uses for text that is not a URL. */
export type SearchEngine = 'duckduckgo' | 'google' | 'bing' | 'baidu'

export const SEARCH_ENGINES: readonly SearchEngine[] = ['duckduckgo', 'google', 'bing', 'baidu']

/** Where a clicked web link opens while the web view plugin is on. */
export type WebLinkTarget = 'tab' | 'browser'

/** Table look: follow the theme, or always one style. */
export type TableStyleSetting = 'theme' | 'card' | 'grid' | 'minimal' | 'zebra' | 'lined'

export const TABLE_STYLE_SETTINGS: readonly TableStyleSetting[] = ['theme', 'card', 'grid', 'minimal', 'zebra', 'lined']

/** Code block look: follow the theme, or always one style. */
export type CodeStyleSetting = 'theme' | 'card' | 'paper' | 'terminal' | 'minimal' | 'grid'

export const CODE_STYLE_SETTINGS: readonly CodeStyleSetting[] = ['theme', 'card', 'paper', 'terminal', 'minimal', 'grid']

/** Zoom of the whole interface: 'auto' follows the monitor, or a fixed factor (1 = 100%). */
export type UiScale = 'auto' | number

/** Imported background images live in <config>/backgrounds under these names. */
export const BACKGROUND_NAME = /^[a-z0-9][a-z0-9_-]{0,63}\.(png|jpe?g|webp|gif|bmp|avif)$/i

export interface Settings {
  appearance: Appearance
  /** Size of the whole interface (text, buttons, panels). */
  uiScale: UiScale
  lightTheme: string
  darkTheme: string
  /** Accent color preset (shared/accents.ts); '' follows the theme. */
  accentColor: string
  fontFamily: string
  codeFontFamily: string
  fontSize: number
  lineHeight: number
  /** Maximum width of the text column, in pixels. */
  editorWidth: number
  /** Left-aligned, full-width text instead of a centered column. */
  alignLeft: boolean
  /** How tables are drawn: the theme's own style, or one style everywhere. */
  tableStyle: TableStyleSetting
  /** How code blocks are drawn: the theme's own style, or one style everywhere. */
  codeStyle: CodeStyleSetting
  /** Mode for newly opened Markdown documents. */
  defaultMode: DocumentMode
  /** Edit mode hides Markdown marks even under the cursor (pure WYSIWYG). */
  wysiwygStrict: boolean
  autoSave: boolean
  rememberReadingPosition: boolean
  draftRecovery: boolean
  autoSaveDelayMs: number
  /** With a folder open, files dragged in from outside are copied into it (else just opened). */
  importOnDrop: boolean
  /** Order of the file tree; folders always come first. */
  fileSort: FileSort
  /** File name of an imported background image; empty for none. */
  backgroundImage: string
  backgroundFit: BackgroundFit
  /** How strongly the image shows, 0-1. */
  backgroundOpacity: number
  /** Blur applied to the image itself, in pixels. */
  backgroundBlur: number
  /** Opacity of the frosted panels above the image, 0.3-1. */
  glassOpacity: number
  /** Frosted-glass (backdrop) blur of those panels, in pixels. */
  glassBlur: number
  /** Apply frosted glass to the document editor layer too (off by default for reading clarity). */
  glassContent: boolean
  /** Give each sidebar folder a colorful decorative icon (off: unified semantic folder icon). */
  folderIcons: boolean
  /** Plugin: open web pages in a tab beside your notes. */
  pluginWebView: boolean
  webSearchEngine: SearchEngine
  /** Clicked web links open in a tab beside the note, or in the browser. Shift-click always uses the browser. */
  webLinkTarget: WebLinkTarget
  /** Plugin: open PDFs in a tab. */
  pluginPdf: boolean
  /** Plugin: show .html files as pages in a tab. */
  pluginHtml: boolean
  /** Plugin: show .csv / .tsv as a table and .json as a tree (read only). */
  pluginData: boolean
  /** Plugin: graph view of the links between notes. */
  pluginGraph: boolean
  /** Plugin: hide and clean HTML <a id="…"></a> anchors and repair TOC links. */
  pluginAnchor: boolean
  /** Plugin: manually mark the reading status of local files. */
  pluginReadingStatus: boolean
  pluginDocumentTasks: boolean
  /** Folder for Notes; empty: `Documents\xxpang Notes`. */
  notesDir: string
  /** Own shortcuts for commands, by command id ('' = none); unlisted commands keep their default. */
  shortcuts: Record<string, string>
  /** System-wide shortcut that shows or hides the window ('' = none). */
  toggleWindowShortcut: string
}

/** An absolute folder (`E:\notes`, `\\server\share`, `/home/me`), else '' for the default. */
function absoluteDir(value: unknown): string {
  const dir = typeof value === 'string' ? value.trim() : ''
  return /^(?:[a-zA-Z]:[\\/]|[\\/])/.test(dir) ? dir : ''
}

export const DEFAULT_SETTINGS: Readonly<Settings> = Object.freeze({
  appearance: 'auto',
  uiScale: 'auto',
  lightTheme: 'soft-white',
  darkTheme: 'slate',
  accentColor: '',
  fontFamily: textStack('system', 'system'),
  codeFontFamily: codeStack('system', 'system'),
  fontSize: 16,
  lineHeight: 1.7,
  editorWidth: 880,
  alignLeft: false,
  tableStyle: 'theme',
  codeStyle: 'theme',
  defaultMode: 'reading',
  wysiwygStrict: false,
  autoSave: true,
  rememberReadingPosition: true,
  draftRecovery: true,
  autoSaveDelayMs: 2000,
  importOnDrop: true,
  fileSort: 'name-asc',
  backgroundImage: '',
  backgroundFit: 'cover',
  backgroundOpacity: 1,
  backgroundBlur: 0,
  glassOpacity: 0.74,
  glassBlur: 18,
  glassContent: false,
  folderIcons: true,
  pluginWebView: true,
  webSearchEngine: 'duckduckgo',
  webLinkTarget: 'tab',
  pluginPdf: true,
  pluginHtml: true,
  pluginData: true,
  pluginGraph: true,
  pluginAnchor: true,
  pluginReadingStatus: true,
  pluginDocumentTasks: true,
  notesDir: '',
  shortcuts: Object.freeze({}) as Record<string, string>,
  toggleWindowShortcut: 'Mod-Alt-x'
})

export const SETTINGS_LIMITS = {
  uiScale: [0.8, 2],
  fontSize: [10, 40],
  lineHeight: [1, 3],
  editorWidth: [400, 2400],
  autoSaveDelayMs: [300, 60000],
  backgroundOpacity: [0, 1],
  backgroundBlur: [0, 40],
  glassOpacity: [0.3, 1],
  glassBlur: [0, 40]
} as const

type NumericKey = Exclude<keyof typeof SETTINGS_LIMITS, 'uiScale'>

function numberIn(value: unknown, key: NumericKey): number {
  const [min, max] = SETTINGS_LIMITS[key]
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_SETTINGS[key]
  return Math.min(max, Math.max(min, value))
}

function nonEmptyString(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback
}

function uiScale(value: unknown): UiScale {
  if (value === 'auto') return 'auto'
  // Also accepts "125%" typed by hand into settings.yaml.
  const n = typeof value === 'string' && /^\s*\d+(\.\d+)?\s*%\s*$/.test(value) ? parseFloat(value) / 100 : value
  if (typeof n !== 'number' || !Number.isFinite(n)) return DEFAULT_SETTINGS.uiScale
  const [min, max] = SETTINGS_LIMITS.uiScale
  return Math.round(Math.min(max, Math.max(min, n)) * 100) / 100
}

function documentMode(value: unknown, legacyLivePreview: unknown): DocumentMode {
  if (value === 'edit' || value === 'reading' || value === 'source') return value
  // Older settings files had `livePreview: false` meaning "show the source".
  if (legacyLivePreview === false) return 'source'
  return DEFAULT_SETTINGS.defaultMode
}

/**
 * Turns arbitrary parsed YAML into valid settings. Each invalid or missing
 * field falls back to its default on its own, so one typo never resets the
 * rest of the user's preferences.
 */
export function normalizeSettings(raw: unknown): Settings {
  const input = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const appearance = input.appearance
  return {
    appearance:
      appearance === 'auto' || appearance === 'light' || appearance === 'dark'
        ? appearance
        : DEFAULT_SETTINGS.appearance,
    uiScale: uiScale(input.uiScale),
    lightTheme: nonEmptyString(input.lightTheme, DEFAULT_SETTINGS.lightTheme),
    darkTheme: nonEmptyString(input.darkTheme, DEFAULT_SETTINGS.darkTheme),
    accentColor: typeof input.accentColor === 'string' && findAccent(input.accentColor) ? input.accentColor : '',
    fontFamily: nonEmptyString(input.fontFamily, DEFAULT_SETTINGS.fontFamily),
    codeFontFamily: nonEmptyString(input.codeFontFamily, DEFAULT_SETTINGS.codeFontFamily),
    fontSize: numberIn(input.fontSize, 'fontSize'),
    lineHeight: numberIn(input.lineHeight, 'lineHeight'),
    editorWidth: numberIn(input.editorWidth, 'editorWidth'),
    alignLeft: bool(input.alignLeft, DEFAULT_SETTINGS.alignLeft),
    tableStyle: TABLE_STYLE_SETTINGS.includes(input.tableStyle as TableStyleSetting)
      ? (input.tableStyle as TableStyleSetting)
      : DEFAULT_SETTINGS.tableStyle,
    codeStyle: CODE_STYLE_SETTINGS.includes(input.codeStyle as CodeStyleSetting)
      ? (input.codeStyle as CodeStyleSetting)
      : DEFAULT_SETTINGS.codeStyle,
    defaultMode: documentMode(input.defaultMode, input.livePreview),
    wysiwygStrict: bool(input.wysiwygStrict, DEFAULT_SETTINGS.wysiwygStrict),
    autoSave: bool(input.autoSave, DEFAULT_SETTINGS.autoSave),
    rememberReadingPosition: bool(input.rememberReadingPosition, DEFAULT_SETTINGS.rememberReadingPosition),
    draftRecovery: bool(input.draftRecovery, DEFAULT_SETTINGS.draftRecovery),
    autoSaveDelayMs: numberIn(input.autoSaveDelayMs, 'autoSaveDelayMs'),
    importOnDrop: bool(input.importOnDrop, DEFAULT_SETTINGS.importOnDrop),
    fileSort: FILE_SORTS.includes(input.fileSort as FileSort) ? (input.fileSort as FileSort) : DEFAULT_SETTINGS.fileSort,
    backgroundImage:
      typeof input.backgroundImage === 'string' && BACKGROUND_NAME.test(input.backgroundImage)
        ? input.backgroundImage
        : '',
    backgroundFit:
      input.backgroundFit === 'contain' || input.backgroundFit === 'tile' || input.backgroundFit === 'cover'
        ? input.backgroundFit
        : DEFAULT_SETTINGS.backgroundFit,
    backgroundOpacity: numberIn(input.backgroundOpacity, 'backgroundOpacity'),
    backgroundBlur: numberIn(input.backgroundBlur, 'backgroundBlur'),
    glassOpacity: numberIn(input.glassOpacity, 'glassOpacity'),
    glassBlur: numberIn(input.glassBlur, 'glassBlur'),
    glassContent: bool(input.glassContent, DEFAULT_SETTINGS.glassContent),
    folderIcons: bool(input.folderIcons, DEFAULT_SETTINGS.folderIcons),
    pluginWebView: bool(input.pluginWebView, DEFAULT_SETTINGS.pluginWebView),
    webSearchEngine: SEARCH_ENGINES.includes(input.webSearchEngine as SearchEngine)
      ? (input.webSearchEngine as SearchEngine)
      : DEFAULT_SETTINGS.webSearchEngine,
    webLinkTarget:
      input.webLinkTarget === 'tab' || input.webLinkTarget === 'browser'
        ? input.webLinkTarget
        : DEFAULT_SETTINGS.webLinkTarget,
    pluginPdf: bool(input.pluginPdf, DEFAULT_SETTINGS.pluginPdf),
    pluginHtml: bool(input.pluginHtml, DEFAULT_SETTINGS.pluginHtml),
    pluginData: bool(input.pluginData, DEFAULT_SETTINGS.pluginData),
    pluginGraph: bool(input.pluginGraph, DEFAULT_SETTINGS.pluginGraph),
    pluginAnchor: bool(input.pluginAnchor, DEFAULT_SETTINGS.pluginAnchor),
    pluginDocumentTasks: bool(input.pluginDocumentTasks, DEFAULT_SETTINGS.pluginDocumentTasks),
    pluginReadingStatus: bool(input.pluginReadingStatus, DEFAULT_SETTINGS.pluginReadingStatus),
    notesDir: absoluteDir(input.notesDir),
    shortcuts: normalizeShortcuts(input.shortcuts),
    toggleWindowShortcut:
      input.toggleWindowShortcut === '' || (typeof input.toggleWindowShortcut === 'string' && isKeySpec(input.toggleWindowShortcut))
        ? input.toggleWindowShortcut
        : DEFAULT_SETTINGS.toggleWindowShortcut
  }
}
