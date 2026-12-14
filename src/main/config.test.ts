import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import YAML from 'yaml'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '../shared/settings'
import { ConfigStore, normalizeSession } from './config'

let dir: string
let store: ConfigStore

beforeEach(async () => {
  dir = await fs.mkdtemp(join(tmpdir(), 'xxpang-config-'))
  store = new ConfigStore(join(dir, 'config'))
})

afterEach(async () => {
  store.close()
  await fs.rm(dir, { recursive: true, force: true })
})

describe('settings.yaml', () => {
  it('creates a commented template on first load', async () => {
    const load = await store.loadSettings()
    expect(load).toEqual({ settings: { ...DEFAULT_SETTINGS } })
    const text = await fs.readFile(store.settingsPath, 'utf8')
    expect(text).toContain('# xxpang settings')
    expect(YAML.parse(text).fontSize).toBe(DEFAULT_SETTINGS.fontSize)
  })

  it('remembers the local draft opt-out independently of normal autosave', async () => {
    expect((await store.loadSettings()).settings.draftRecovery).toBe(true)
    await store.updateSettings({ draftRecovery: false, autoSave: true })
    const reopened = new ConfigStore(store.dir)
    try {
      expect((await reopened.loadSettings()).settings).toMatchObject({ draftRecovery: false, autoSave: true })
    } finally { reopened.close() }
  })

  it('updates values while keeping the user comments', async () => {
    await store.loadSettings()
    await fs.appendFile(store.settingsPath, '# my own note\n')
    const next = await store.updateSettings({ fontSize: 99, appearance: 'dark' })
    expect(next.fontSize).toBe(40) // Clamped to the allowed range.
    expect(next.appearance).toBe('dark')
    const text = await fs.readFile(store.settingsPath, 'utf8')
    expect(text).toContain('# my own note')
    expect(text).toContain('# Mode for opened documents')
    expect(YAML.parse(text)).toMatchObject({ fontSize: 40, appearance: 'dark' })
  })

  it('preserves different fields from overlapping settings writes', async () => {
    await store.loadSettings()
    const [, last] = await Promise.all([
      store.updateSettings({ fontSize: 20, appearance: 'dark' }),
      store.updateSettings({ editorWidth: 1000, appearance: 'light' })
    ])
    const expected = { fontSize: 20, editorWidth: 1000, appearance: 'light' }
    expect(last).toMatchObject(expected)
    expect((await store.loadSettings()).settings).toMatchObject(expected)
  })

  it('never overwrites a file it cannot parse', async () => {
    await fs.mkdir(store.dir, { recursive: true })
    const broken = 'fontSize: [unclosed\n'
    await fs.writeFile(store.settingsPath, broken)
    const load = await store.loadSettings()
    expect(load.error).toMatch(/settings.yaml has an error/)
    expect(load.settings).toEqual({ ...DEFAULT_SETTINGS })
    await expect(store.updateSettings({ fontSize: 20 })).rejects.toThrow(/left unchanged/)
    expect(await fs.readFile(store.settingsPath, 'utf8')).toBe(broken)
  })

  it('reports external edits but ignores its own writes', async () => {
    await store.loadSettings()
    await store.updateSettings({ lineHeight: 2 })
    expect(await store.reloadSettingsIfChanged()).toBeNull()
    await fs.writeFile(store.settingsPath, 'fontSize: 22\nautoSave: false\n')
    const reloaded = await store.reloadSettingsIfChanged()
    expect(reloaded?.settings).toMatchObject({ fontSize: 22, autoSave: false, lineHeight: DEFAULT_SETTINGS.lineHeight })
  })
})

describe('migrating 0.1 settings files', () => {
  const legacy = [
    '# xxpang settings. Edit and save this file; the app applies changes automatically.',
    '',
    '# auto follows the system; light or dark forces one appearance.',
    'appearance: dark',
    '# Light themes: paper, mist, sage. Dark themes: night, ink, ember.',
    'lightTheme: paper',
    'darkTheme: ink',
    '',
    `fontFamily: '"Segoe UI", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif'`,
    `codeFontFamily: '"Cascadia Code", "JetBrains Mono", Consolas, "Microsoft YaHei", monospace'`,
    '# Editor font size in pixels (10-40) and line height multiplier (1-3).',
    'fontSize: 18',
    'lineHeight: 1.7',
    '# Maximum width of the text column in pixels.',
    'editorWidth: 760',
    '',
    '# Hide Markdown syntax except where the cursor is.',
    'livePreview: false',
    '# Save files with a path automatically after you stop typing.',
    'autoSave: true',
    'autoSaveDelayMs: 2000',
    ''
  ].join('\n')

  it('moves untouched defaults forward and keeps the user’s own choices', async () => {
    await fs.mkdir(store.dir, { recursive: true })
    await fs.writeFile(store.settingsPath, legacy)
    const { settings } = await store.loadSettings()
    expect(settings).toMatchObject({
      appearance: 'dark',
      lightTheme: DEFAULT_SETTINGS.lightTheme,
      darkTheme: 'ink', // Chosen by the user: kept.
      fontSize: 18,
      lineHeight: DEFAULT_SETTINGS.lineHeight,
      editorWidth: DEFAULT_SETTINGS.editorWidth,
      fontFamily: DEFAULT_SETTINGS.fontFamily,
      defaultMode: 'source' // livePreview: false meant "show source".
    })
    const text = await fs.readFile(store.settingsPath, 'utf8')
    expect(text).toContain('# Light themes: sage, wasp-light, retroma-light, sujian-light, sakura-cream. Dark themes: slate, wasp, retroma, sujian.')
    expect(text).not.toContain('livePreview')
    // A second load leaves the migrated file alone.
    await store.loadSettings()
    expect(await fs.readFile(store.settingsPath, 'utf8')).toBe(text)
  })
})

describe('sessions.yaml', () => {
  it('keeps the outline width within its limits', () => {
    expect(normalizeSession({ outlineWidth: 50 }).outlineWidth).toBe(160)
    expect(normalizeSession({ outlineWidth: 9000 }).outlineWidth).toBe(600)
  })

  it('keeps saved folder icons and drops invalid entries', () => {
    expect(normalizeSession({ folderIcons: { 'C:\\v\\Notes': 'book', x: 'book', 'C:\\v\\b': 'zzz' } }).folderIcons).toEqual({ 'c:\\v\\notes': 'book' })
    expect(normalizeSession({}).folderIcons).toEqual({})
    expect(normalizeSession({}).outlineWidth).toBe(240)
  })

  it('coalesces updates and restores them', async () => {
    const root = join(dir, 'notes')
    store.saveSession({
      workspace: root,
      lastWorkspace: root,
      openFiles: [join(root, 'a.md')],
      activeFile: join(root, 'a.md'),
      expandedDirs: [],
      sidebarVisible: false,
      sidebarWidth: 300,
      outlineVisible: true,
      outlineWidth: 320,
      recentWorkspaces: [root, 'not/absolute'],
      starredFiles: [join(root, 'a.md')],
      folderIcons: { [join(root, 'Sub')]: 'book' },
      background: '#112233'
    })
    store.saveWindowState({ x: 10, y: 20, width: 900, height: 700, maximized: true })
    await store.flushSession()
    const restored = await new ConfigStore(store.dir).loadSession()
    // Folder icons survive a save and reload (keys are case-normalized).
    expect(Object.values(restored.folderIcons)).toEqual(['book'])
    expect(restored).toMatchObject({
      workspace: root,
      lastWorkspace: root,
      openFiles: [join(root, 'a.md')],
      sidebarVisible: false,
      sidebarWidth: 300,
      outlineWidth: 320,
      recentWorkspaces: [root],
      starredFiles: [join(root, 'a.md')],
      background: '#112233',
      window: { x: 10, y: 20, width: 900, height: 700, maximized: true }
    })
  })

  it('drops invalid entries instead of failing', () => {
    const session = normalizeSession({
      workspace: 'relative/path',
      lastWorkspace: 'relative/previous',
      openFiles: ['also/relative', 42, join(dir, 'ok.md')],
      sidebarWidth: 5000,
      outlineWidth: 'wide',
      background: 'red',
      window: { x: 0, y: 0, width: 50, height: 50 }
    })
    expect(session).toMatchObject({
      workspace: null,
      lastWorkspace: null,
      openFiles: [join(dir, 'ok.md')],
      sidebarWidth: 600,
      outlineWidth: 240,
      background: null,
      window: null
    })
  })

  it('round-trips separate viewer and source tabs for the same file', async () => {
    const path = join(dir, 'table.csv')
    const source = { path, asText: true } as const
    store.saveSession({ ...normalizeSession({}), openFiles: [path, source], activeFile: source })
    await store.flushSession()
    const restored = await new ConfigStore(store.dir).loadSession()
    expect(restored.openFiles).toEqual([path, source])
    expect(restored.activeFile).toEqual(source)
  })
})
