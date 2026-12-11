import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, normalizeSettings } from './settings'

describe('normalizeSettings', () => {
  it('returns defaults for empty or non-object input', () => {
    expect(normalizeSettings(null)).toEqual(DEFAULT_SETTINGS)
    expect(normalizeSettings('nonsense')).toEqual(DEFAULT_SETTINGS)
  })

  it('keeps valid fields and repairs only the invalid ones', () => {
    const settings = normalizeSettings({
      appearance: 'dark',
      fontSize: 'big',
      lineHeight: 9,
      autoSave: 'yes',
      darkTheme: '  ink  ',
      editorWidth: 900
    })
    expect(settings).toMatchObject({
      appearance: 'dark',
      fontSize: DEFAULT_SETTINGS.fontSize,
      lineHeight: 3,
      autoSave: DEFAULT_SETTINGS.autoSave,
      darkTheme: 'ink',
      editorWidth: 900
    })
  })

  it('accepts only imported background names and clamps glass values', () => {
    const settings = normalizeSettings({
      backgroundImage: '../../secret.png',
      backgroundFit: 'stretch',
      glassOpacity: 0.1,
      glassBlur: 99
    })
    expect(settings).toMatchObject({ backgroundImage: '', backgroundFit: 'cover', glassOpacity: 0.3, glassBlur: 40 })
    expect(normalizeSettings({ backgroundImage: 'bg-1a2b3c.webp' }).backgroundImage).toBe('bg-1a2b3c.webp')
  })

  it('reads the document mode, migrating the old livePreview flag', () => {
    expect(normalizeSettings({ defaultMode: 'reading' }).defaultMode).toBe('reading')
    expect(normalizeSettings({ livePreview: false }).defaultMode).toBe('source')
    expect(normalizeSettings({ defaultMode: 'bogus' }).defaultMode).toBe('reading')
  })

  it('reads plugin switches and the search engine', () => {
    expect(normalizeSettings({})).toMatchObject({
      pluginWebView: true,
      pluginPdf: true,
      webSearchEngine: 'duckduckgo',
      webLinkTarget: 'tab'
    })
    expect(
      normalizeSettings({ pluginWebView: false, pluginPdf: 'yes', webSearchEngine: 'baidu', webLinkTarget: 'browser' })
    ).toMatchObject({ pluginWebView: false, pluginPdf: true, webSearchEngine: 'baidu', webLinkTarget: 'browser' })
    expect(normalizeSettings({ webLinkTarget: 'window' }).webLinkTarget).toBe('tab')
    expect(normalizeSettings({ webSearchEngine: 'yahoo' }).webSearchEngine).toBe('duckduckgo')
  })
})

describe('shortcuts', () => {
  it('keeps valid command shortcuts and the window shortcut, else falls back', () => {
    expect(normalizeSettings({}).shortcuts).toEqual({})
    expect(normalizeSettings({}).toggleWindowShortcut).toBe('Mod-Alt-x')
    expect(normalizeSettings({ shortcuts: { 'format.highlight': 'Mod-Alt-h', 'format.underline': 'Shift' } }).shortcuts).toEqual({ 'format.highlight': 'Mod-Alt-h' })
    expect(normalizeSettings({ toggleWindowShortcut: '' }).toggleWindowShortcut).toBe('')
    expect(normalizeSettings({ toggleWindowShortcut: 'Mod-Shift-w' }).toggleWindowShortcut).toBe('Mod-Shift-w')
    expect(normalizeSettings({ toggleWindowShortcut: 'nope-' }).toggleWindowShortcut).toBe('Mod-Alt-x')
  })
})

describe('notesDir', () => {
  it('keeps an absolute folder and falls back to the default (empty) otherwise', () => {
    expect(normalizeSettings({}).notesDir).toBe('')
    expect(normalizeSettings({ notesDir: '  E:\\TOOL\\xpang\\xxpang Notes  ' }).notesDir).toBe('E:\\TOOL\\xpang\\xxpang Notes')
    expect(normalizeSettings({ notesDir: '/home/me/notes' }).notesDir).toBe('/home/me/notes')
    expect(normalizeSettings({ notesDir: 'relative/notes' }).notesDir).toBe('')
    expect(normalizeSettings({ notesDir: 42 }).notesDir).toBe('')
  })
  it('keeps a valid table style and falls back to following the theme', () => {
    expect(DEFAULT_SETTINGS.tableStyle).toBe('theme')
    expect(normalizeSettings({ tableStyle: 'grid' }).tableStyle).toBe('grid')
    expect(normalizeSettings({ tableStyle: 'minimal' }).tableStyle).toBe('minimal')
    expect(normalizeSettings({ tableStyle: 'fancy' }).tableStyle).toBe('theme')
  })
})
