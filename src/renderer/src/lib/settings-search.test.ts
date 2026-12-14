import { describe, expect, it } from 'vitest'
import { searchSettings } from './settings-search'
import { SETTINGS_CATALOG } from './settings-catalog'

const catalog = [
  { section: 'files', anchor: 'recovery', label: '本地草稿恢复', aliases: ['自动备份', 'draft recovery'] },
  { section: 'files', anchor: 'save', label: '自动保存', aliases: ['autosave', '保存延迟'] },
  { section: 'editor', anchor: 'continue', label: '重新打开时续读', aliases: ['阅读位置', 'resume reading', '上次阅读'] },
  { section: 'layout', anchor: 'tables', label: '表格样式', aliases: ['简约', 'grid', 'Markdown'] }
] as const

describe('settings search', () => {
  it('prefers the displayed setting name to related synonyms', () => {
    expect(searchSettings('自动保存', catalog).map(hit => hit.anchor)).toEqual(['save'])
    expect(searchSettings('自动', catalog).map(hit => hit.anchor)).toEqual(['save', 'recovery'])
  })
  it('supports Chinese wording, English aliases, fullwidth text, and multiple parts of a query', () => {
    expect(searchSettings('阅读位置', catalog)[0]?.anchor).toBe('continue')
    expect(searchSettings('ＲＥＳＵＭＥ reading', catalog)[0]?.anchor).toBe('continue')
    expect(searchSettings('Markdown，表格', catalog)[0]?.anchor).toBe('tables')
    expect(searchSettings('草稿；备份', catalog)[0]?.anchor).toBe('recovery')
  })
  it('keeps empty/unknown searches empty and caps the returned list', () => {
    for (const query of ['', '／！？', '同步服务器']) expect(searchSettings(query, catalog)).toEqual([])
    expect(searchSettings('自动', catalog, 1).map(hit => hit.anchor)).toEqual(['save'])
    expect(searchSettings('自动', catalog, 0)).toEqual([])
  })
})

describe('settings catalog', () => {
  it('spans the complete navigation and points common searches to the intended groups', () => {
    expect(new Set(SETTINGS_CATALOG.map(entry => entry.section)).size).toBe(8)
    for (const [query, section, anchor] of [
      ['表格样式', 'typography', 'tables'], ['Markdown 表格', 'typography', 'tables'], ['代码块样式', 'typography', 'code'],
      ['上次位置', 'editor', 'opening'], ['备份', 'files', 'recovery'],
      ['壁纸', 'background', 'wallpaper'], ['DPI', 'appearance', 'scale'],
      ['待办', 'plugins', 'plugin-document-tasks'], ['PDF', 'plugins', 'plugin-pdf'], ['配置目录', 'advanced', 'config']
    ]) {
      const result = searchSettings(query, SETTINGS_CATALOG)[0]
      expect([result?.section, result?.anchor], query).toEqual([section, anchor])
    }
  })
})
