/**
 * `settings.yaml` is the user's file: it is created with comments on first run,
 * edits made by the app keep those comments, and a file that fails to parse is
 * never overwritten. `sessions.yaml` belongs to the app and is written through
 * a coalescing writer so bursts of updates produce one write.
 */
import { promises as fs, watch, type FSWatcher } from 'node:fs'
import { normalizeFolderIcons } from '../shared/folder-icons'
import { isAbsolute, join } from 'node:path'
import YAML from 'yaml'
import type { Session, SessionFile, SessionUpdate, SettingsLoad, WindowBounds } from '../shared/ipc'
import { DEFAULT_SETTINGS, normalizeSettings, type Settings } from '../shared/settings'
import { atomicWrite, errorCode } from './fs-service'

export const SESSION_VERSION = 1
const SESSION_WRITE_DELAY_MS = 300
const THEME_OPTIONS = '# Light themes: sage, wasp-light, retroma-light, sujian-light, sakura-cream. Dark themes: slate, wasp, retroma, sujian.'

/** A single-line YAML scalar (lineWidth 0: never fold long values). */
function yamlValue(value: unknown): string {
  return YAML.stringify(value, { lineWidth: 0 }).trim()
}

export function settingsTemplate(): string {
  const d = DEFAULT_SETTINGS
  return [
    '# xxpang settings. Edit and save this file; the app applies changes automatically.',
    '',
    '# auto follows the system; light or dark forces one appearance.',
    `appearance: ${yamlValue(d.appearance)}`,
    '# Size of the whole interface: auto (follows the monitor) or a factor such as 1.25 for 125% (0.8-2).',
    `uiScale: ${yamlValue(d.uiScale)}`,
    THEME_OPTIONS,
    `lightTheme: ${yamlValue(d.lightTheme)}`,
    `darkTheme: ${yamlValue(d.darkTheme)}`,
    '# Accent color: empty follows the theme; or sage, mist, lavender, rose, amber, graphite.',
    `accentColor: ${yamlValue(d.accentColor)}`,
    '',
    `fontFamily: ${yamlValue(d.fontFamily)}`,
    `codeFontFamily: ${yamlValue(d.codeFontFamily)}`,
    '# Editor font size in pixels (10-40) and line height multiplier (1-3).',
    `fontSize: ${yamlValue(d.fontSize)}`,
    `lineHeight: ${yamlValue(d.lineHeight)}`,
    '# Width of the centered text column in pixels; alignLeft fills the window instead.',
    `editorWidth: ${yamlValue(d.editorWidth)}`,
    `alignLeft: ${yamlValue(d.alignLeft)}`,
    '# Tables: theme (each theme picks its own style), card, grid, minimal, zebra or lined.',
    `tableStyle: ${yamlValue(d.tableStyle)}`,
    '# Code blocks: theme, card, paper, terminal, minimal or grid.',
    `codeStyle: ${yamlValue(d.codeStyle)}`,
    '',
    '# Mode for opened documents: reading, edit (live preview) or source. New blank documents start in edit.',
    `defaultMode: ${yamlValue(d.defaultMode)}`,
    '# Pure WYSIWYG: hide Markdown marks even under the cursor in edit mode.',
    `wysiwygStrict: ${yamlValue(d.wysiwygStrict)}`,
    '# Save files with a path automatically after you stop typing.',
    `autoSave: ${yamlValue(d.autoSave)}`,
    `autoSaveDelayMs: ${yamlValue(d.autoSaveDelayMs)}`,
    '# Local plaintext snapshots of unsaved text. Independent from autoSave.',
    `draftRecovery: ${yamlValue(d.draftRecovery)}`,
    '# With a folder open, copy files dragged in from outside into it (false: just open them).',
    `importOnDrop: ${yamlValue(d.importOnDrop)}`,
    '# File tree order (folders first): name-asc, name-desc, mtime-desc / mtime-asc (edited) or birth-desc / birth-asc (created); desc = newest first.',
    `fileSort: ${yamlValue(d.fileSort)}`,
    '',
    '# Background image (imported through Settings; stored in the backgrounds folder).',
    `backgroundImage: ${yamlValue(d.backgroundImage)}`,
    '# cover, contain or tile.',
    `backgroundFit: ${yamlValue(d.backgroundFit)}`,
    '# Image strength (0-1) and blur (px); frosted panel opacity (0.3-1) and blur (px).',
    `backgroundOpacity: ${yamlValue(d.backgroundOpacity)}`,
    `backgroundBlur: ${yamlValue(d.backgroundBlur)}`,
    `glassOpacity: ${yamlValue(d.glassOpacity)}`,
    `glassBlur: ${yamlValue(d.glassBlur)}`,
    '',
    '# Plugins (Settings > Plugins). Web view: open web pages in a tab.',
    `pluginWebView: ${yamlValue(d.pluginWebView)}`,
    '# Search engine for text that is not a URL: duckduckgo, google, bing or baidu.',
    `webSearchEngine: ${yamlValue(d.webSearchEngine)}`,
    '# Clicked web links open in a tab beside the note (tab) or in the browser (browser). Shift-click always uses the browser.',
    `webLinkTarget: ${yamlValue(d.webLinkTarget)}`,
    '# PDF reader: open PDFs in a tab.',
    `pluginPdf: ${yamlValue(d.pluginPdf)}`,
    '# HTML viewer: show .html files as read-only pages in a tab (scripts sandboxed, no network).',
    `pluginHtml: ${yamlValue(d.pluginHtml)}`,
    '# Data viewer: show .csv / .tsv files as a table and .json files as a tree (read only).',
    `pluginData: ${yamlValue(d.pluginData)}`,
    '# Graph view: notes as nodes, links as lines.',
    `pluginGraph: ${yamlValue(d.pluginGraph)}`,
    '# Markdown anchor cleaner: hide <a id="…"></a> tags and convert TOC links to native heading anchors.',
    `pluginAnchor: ${yamlValue(d.pluginAnchor)}`,
    '# Reading status: show manual reading marks alongside files.',
    `pluginReadingStatus: ${yamlValue(d.pluginReadingStatus)}`,
    '# Document checklist: show tasks from the current Markdown buffer in the outline panel.',
    `pluginDocumentTasks: ${yamlValue(d.pluginDocumentTasks)}`,
    '# Notes folder (one Markdown file per note). Empty: Documents\\xxpang Notes.',
    `notesDir: ${yamlValue(d.notesDir)}`,
    '',
    '# Shortcuts (Settings > Shortcuts): own keys for commands by id, e.g. format.highlight: Mod-Alt-h ("" = none).',
    '# Mod is Ctrl on Windows (Cmd on macOS); other modifiers: Alt, Shift.',
    `shortcuts: ${yamlValue(d.shortcuts)}`,
    '# System-wide key that shows or hides the window ("" = none).',
    `toggleWindowShortcut: ${yamlValue(d.toggleWindowShortcut)}`,
    ''
  ].join('\n')
}

/** Defaults written by version 0.1's template. */
const LEGACY_DEFAULTS = {
  lightTheme: 'paper',
  darkTheme: 'night',
  fontFamily: '"Segoe UI", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif',
  codeFontFamily: '"Cascadia Code", "JetBrains Mono", Consolas, "Microsoft YaHei", monospace',
  lineHeight: 1.7,
  editorWidth: 760
} as const

/**
 * Settings files from version 0.1 carry its defaults verbatim. Values the
 * user never changed move to the new defaults; anything edited stays. Runs
 * once: migrated files gain a `defaultMode` key.
 */
export function migrateLegacySettings(text: string): string {
  if (!text.startsWith('# xxpang settings.') || /^defaultMode:/m.test(text)) return text
  const d = DEFAULT_SETTINGS
  let out = text.replace(
    /^# Light themes: paper, mist, sage\. Dark themes: night, ink, ember\.$/m,
    THEME_OPTIONS
  )
  for (const [key, legacy] of Object.entries(LEGACY_DEFAULTS)) {
    const current = d[key as keyof typeof LEGACY_DEFAULTS]
    out = out.replace(`\n${key}: ${yamlValue(legacy)}\n`, `\n${key}: ${yamlValue(current)}\n`)
  }
  out = out.replace(
    '# Maximum width of the text column in pixels.\n',
    '# Width of the centered text column in pixels; alignLeft fills the window instead.\n'
  )
  out = out.replace(/\neditorWidth: (.*)\n(?!alignLeft:)/, `\neditorWidth: $1\nalignLeft: ${yamlValue(d.alignLeft)}\n`)
  const legacyPreview = /^# Hide Markdown syntax except where the cursor is\.\nlivePreview: (true|false)\n/m
  const mode = legacyPreview.exec(out)?.[1] === 'false' ? 'source' : d.defaultMode
  const modeLines = `# Mode for opened documents: reading, edit (live preview) or source. New blank documents start in edit.\ndefaultMode: ${mode}\n`
  out = legacyPreview.test(out) ? out.replace(legacyPreview, modeLines) : `${out.trimEnd()}\n\n${modeLines}`
  return out
}

export function defaultSession(): Session {
  return {
    workspace: null,
    lastWorkspace: null,
    openFiles: [],
    activeFile: null,
    expandedDirs: [],
    sidebarVisible: true,
    sidebarWidth: 260,
    outlineVisible: false,
    outlineWidth: 240,
    recentWorkspaces: [],
    starredFiles: [],
    folderIcons: {},
    background: null,
    window: null
  }
}

function absoluteOrNull(value: unknown): string | null {
  return typeof value === 'string' && isAbsolute(value) ? value : null
}

function absoluteList(value: unknown, limit: number): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === 'string' && isAbsolute(item)).slice(0, limit)
}

function normalizeSessionFile(value: unknown): SessionFile | null {
  if (value && typeof value === 'object' && 'path' in value && 'asText' in value && value.asText === true) {
    const path = absoluteOrNull(value.path)
    return path ? { path, asText: true } : null
  }
  return absoluteOrNull(value)
}

function normalizeWindow(value: unknown): WindowBounds | null {
  if (!value || typeof value !== 'object') return null
  const w = value as Record<string, unknown>
  const nums = [w.x, w.y, w.width, w.height]
  if (!nums.every((n) => typeof n === 'number' && Number.isFinite(n))) return null
  const [x, y, width, height] = nums as number[]
  if (width < 200 || height < 150) return null
  return { x, y, width, height, maximized: w.maximized === true }
}

export function normalizeSessionUpdate(raw: unknown): SessionUpdate {
  const input = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const fallback = defaultSession()
  const width = input.sidebarWidth
  const background = input.background
  return {
    workspace: absoluteOrNull(input.workspace),
    lastWorkspace: absoluteOrNull(input.lastWorkspace),
    openFiles: (Array.isArray(input.openFiles) ? input.openFiles : []).map(normalizeSessionFile).filter((file) => file !== null).slice(0, 200),
    activeFile: normalizeSessionFile(input.activeFile),
    expandedDirs: absoluteList(input.expandedDirs, 2000),
    sidebarVisible: typeof input.sidebarVisible === 'boolean' ? input.sidebarVisible : fallback.sidebarVisible,
    sidebarWidth:
      typeof width === 'number' && Number.isFinite(width)
        ? Math.min(600, Math.max(160, Math.round(width)))
        : fallback.sidebarWidth,
    outlineVisible: input.outlineVisible === true,
    outlineWidth:
      typeof input.outlineWidth === 'number' && Number.isFinite(input.outlineWidth)
        ? Math.min(600, Math.max(160, Math.round(input.outlineWidth)))
        : fallback.outlineWidth,
    recentWorkspaces: absoluteList(input.recentWorkspaces, 20),
    starredFiles: absoluteList(input.starredFiles, 200),
    folderIcons: normalizeFolderIcons(input.folderIcons),
    background: typeof background === 'string' && /^#[0-9a-f]{6}$/i.test(background) ? background : null
  }
}

export function normalizeSession(raw: unknown): Session {
  const input = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  return { ...normalizeSessionUpdate(input), window: normalizeWindow(input.window) }
}

export class ConfigStore {
  readonly settingsPath: string
  readonly sessionPath: string
  /** Last settings text read or written by the app, to ignore our own writes. */
  private lastSettingsText: string | null = null
  private settingsWrite = Promise.resolve<Settings | undefined>(undefined)
  private session: Session = defaultSession()
  private sessionDirty = false
  private sessionTimer: ReturnType<typeof setTimeout> | null = null
  private sessionWriting: Promise<void> | null = null
  private settingsWatcher: FSWatcher | null = null

  constructor(readonly dir: string) {
    this.settingsPath = join(dir, 'settings.yaml')
    this.sessionPath = join(dir, 'sessions.yaml')
  }

  private async ensureDir(): Promise<void> {
    await fs.mkdir(this.dir, { recursive: true })
  }

  async loadSettings(): Promise<SettingsLoad> {
    await this.settingsWrite
    let text: string
    try {
      text = await fs.readFile(this.settingsPath, 'utf8')
    } catch (error) {
      if (errorCode(error) !== 'ENOENT') {
        return { settings: normalizeSettings({}), error: `Could not read settings.yaml: ${String(error)}` }
      }
      text = settingsTemplate()
      try {
        await this.ensureDir()
        await atomicWrite(this.settingsPath, text)
      } catch (writeError) {
        return { settings: normalizeSettings({}), error: `Could not create settings.yaml: ${String(writeError)}` }
      }
    }
    const migrated = migrateLegacySettings(text)
    if (migrated !== text && YAML.parseDocument(migrated).errors.length === 0) {
      try {
        await atomicWrite(this.settingsPath, migrated)
        text = migrated
      } catch {
        // Keep reading the old file; migration is retried next start.
      }
    }
    this.lastSettingsText = text
    return this.parseSettings(text)
  }

  private parseSettings(text: string): SettingsLoad {
    const doc = YAML.parseDocument(text)
    if (doc.errors.length > 0) {
      return { settings: normalizeSettings({}), error: `settings.yaml has an error: ${doc.errors[0].message}` }
    }
    return { settings: normalizeSettings(doc.toJS()) }
  }

  /** Applies a partial update while preserving the file's comments and order. */
  updateSettings(patch: Partial<Settings>): Promise<Settings> {
    const write = this.settingsWrite.then(() => this.writeSettings(patch))
    this.settingsWrite = write.catch(() => undefined)
    return write
  }

  private async writeSettings(patch: Partial<Settings>): Promise<Settings> {
    let text: string
    try {
      text = await fs.readFile(this.settingsPath, 'utf8')
    } catch (error) {
      if (errorCode(error) !== 'ENOENT') throw error
      text = settingsTemplate()
    }
    const doc = YAML.parseDocument(text)
    if (doc.errors.length > 0) {
      throw new Error(`settings.yaml has an error, so it was left unchanged: ${doc.errors[0].message}`)
    }
    const current = normalizeSettings(doc.toJS())
    const next = normalizeSettings({ ...current, ...patch })
    for (const key of Object.keys(patch) as (keyof Settings)[]) {
      if (key in next) doc.set(key, next[key])
    }
    const output = doc.toString({ lineWidth: 0 })
    await this.ensureDir()
    await atomicWrite(this.settingsPath, output)
    this.lastSettingsText = output
    return next
  }

  /** Re-reads settings.yaml; returns null when the content is unchanged. */
  async reloadSettingsIfChanged(): Promise<SettingsLoad | null> {
    await this.settingsWrite
    let text: string
    try {
      text = await fs.readFile(this.settingsPath, 'utf8')
    } catch {
      return null // Deleted or mid-write; keep the current settings.
    }
    if (text === this.lastSettingsText) return null
    this.lastSettingsText = text
    return this.parseSettings(text)
  }

  watchSettings(onChange: (load: SettingsLoad) => void): void {
    let timer: ReturnType<typeof setTimeout> | null = null
    try {
      this.settingsWatcher = watch(this.dir, (_event, filename) => {
        if (filename && filename.toString() !== 'settings.yaml') return
        if (timer) clearTimeout(timer)
        timer = setTimeout(() => {
          void this.reloadSettingsIfChanged().then((load) => load && onChange(load))
        }, 150)
      })
    } catch (error) {
      console.error('Cannot watch settings.yaml:', error)
    }
  }

  close(): void {
    this.settingsWatcher?.close()
    this.settingsWatcher = null
  }

  async loadSession(): Promise<Session> {
    try {
      const text = await fs.readFile(this.sessionPath, 'utf8')
      this.session = normalizeSession(YAML.parse(text))
    } catch {
      this.session = defaultSession()
    }
    return this.session
  }

  saveSession(update: SessionUpdate): void {
    this.session = { ...this.session, ...normalizeSessionUpdate(update) }
    this.scheduleSessionWrite()
  }

  saveWindowState(window: WindowBounds): void {
    this.session = { ...this.session, window: normalizeWindow(window) }
    this.scheduleSessionWrite()
  }

  private scheduleSessionWrite(): void {
    this.sessionDirty = true
    if (this.sessionTimer) return
    this.sessionTimer = setTimeout(() => {
      this.sessionTimer = null
      void this.drainSessionWrites()
    }, SESSION_WRITE_DELAY_MS)
  }

  private drainSessionWrites(): Promise<void> {
    if (this.sessionWriting) return this.sessionWriting
    this.sessionWriting = (async () => {
      try {
        while (this.sessionDirty) {
          this.sessionDirty = false
          // lineWidth 0: never fold long paths across lines.
          const text = YAML.stringify({ version: SESSION_VERSION, ...this.session }, { lineWidth: 0 })
          try {
            await this.ensureDir()
            await atomicWrite(this.sessionPath, text)
          } catch (error) {
            console.error('Could not save sessions.yaml:', error)
          }
        }
      } finally {
        this.sessionWriting = null
      }
    })()
    return this.sessionWriting
  }

  /** Writes any pending session state now. */
  async flushSession(): Promise<void> {
    if (this.sessionTimer) {
      clearTimeout(this.sessionTimer)
      this.sessionTimer = null
    }
    await this.drainSessionWrites()
  }
}
