import { describe, expect, it, vi } from 'vitest'
import { tabMenu, type TabMenuActions, type TabMenuContext } from './tab-menu'

function actions(): TabMenuActions {
  return {
    close: vi.fn(),
    closeOthers: vi.fn(),
    closeRight: vi.fn(),
    closeAll: vi.fn(),
    reveal: vi.fn(),
    revealInSidebar: vi.fn(),
    copyText: vi.fn(),
    reopenClosed: vi.fn()
  }
}

const base: TabMenuContext = {
  index: 0,
  count: 3,
  file: 'E:\\notes\\web\\02-路由与请求.md',
  url: null,
  root: 'E:\\notes',
  canReopen: true,
  fileManager: 'File Explorer'
}

const labels = (ctx: TabMenuContext) => tabMenu(ctx, actions()).map((item) => (item === 'separator' ? '-' : item.label))

function find(ctx: TabMenuContext, acts: TabMenuActions, label: string) {
  const item = tabMenu(ctx, acts).find((entry) => entry !== 'separator' && entry.label === label)
  if (!item || item === 'separator' || !('run' in item)) throw new Error(`no item ${label}`)
  return item
}

describe('tab context menu', () => {
  it('offers close, reveal, copy and reopen entries for a file tab inside the folder', () => {
    expect(labels(base)).toEqual([
      '关闭',
      '关闭其他标签页',
      '关闭右侧标签页',
      '关闭所有标签页',
      '-',
      '在 File Explorer 中显示',
      '在侧栏中定位',
      '-',
      '复制文件路径',
      '复制相对路径',
      '复制文件名',
      '-',
      '重新打开关闭的标签页'
    ])
  })

  it('hides “close others” for a lone tab and “close right” for the last tab', () => {
    const lone = labels({ ...base, count: 1 })
    expect(lone).not.toContain('关闭其他标签页')
    expect(lone).not.toContain('关闭右侧标签页')
    expect(labels({ ...base, index: 2 })).not.toContain('关闭右侧标签页')
    expect(labels({ ...base, index: 2 })).toContain('关闭其他标签页')
  })

  it('omits sidebar and relative-path entries for files outside the open folder', () => {
    const out = labels({ ...base, file: 'D:\\other\\a.md' })
    expect(out).toContain('在 File Explorer 中显示')
    expect(out).not.toContain('在侧栏中定位')
    expect(out).not.toContain('复制相对路径')
    expect(labels({ ...base, root: null })).not.toContain('在侧栏中定位')
  })

  it('shows no file entries for untitled tabs and offers the URL for web tabs', () => {
    const untitled = labels({ ...base, file: null })
    expect(untitled.some((l) => l.includes('显示') || l.startsWith('复制'))).toBe(false)
    expect(labels({ ...base, file: null, url: 'https://example.com/' })).toContain('复制网址')
  })

  it('hides reopen when nothing was closed and never ends on a separator', () => {
    for (const ctx of [{ ...base, canReopen: false }, { ...base, file: null, canReopen: false, count: 1 }]) {
      const out = labels(ctx)
      expect(out).not.toContain('重新打开关闭的标签页')
      expect(out.at(-1)).not.toBe('-')
      expect(out.join(',')).not.toContain('-,-')
    }
  })

  it('wires each entry to the right action and payload', () => {
    const acts = actions()
    find(base, acts, '关闭').run()
    find(base, acts, '关闭其他标签页').run()
    find(base, acts, '关闭右侧标签页').run()
    find(base, acts, '关闭所有标签页').run()
    find(base, acts, '在 File Explorer 中显示').run()
    find(base, acts, '在侧栏中定位').run()
    find(base, acts, '复制文件路径').run()
    find(base, acts, '复制相对路径').run()
    find(base, acts, '复制文件名').run()
    find(base, acts, '重新打开关闭的标签页').run()
    expect(acts.close).toHaveBeenCalledOnce()
    expect(acts.closeOthers).toHaveBeenCalledOnce()
    expect(acts.closeRight).toHaveBeenCalledOnce()
    expect(acts.closeAll).toHaveBeenCalledOnce()
    expect(acts.reveal).toHaveBeenCalledWith(base.file)
    expect(acts.revealInSidebar).toHaveBeenCalledWith(base.file)
    expect(acts.reopenClosed).toHaveBeenCalledOnce()
    expect(vi.mocked(acts.copyText).mock.calls).toEqual([
      [base.file, '已复制文件路径'],
      ['web/02-路由与请求.md', '已复制相对路径'],
      ['02-路由与请求.md', '已复制文件名']
    ])
  })

  it('copies the web URL', () => {
    const acts = actions()
    find({ ...base, file: null, url: 'https://example.com/' }, acts, '复制网址').run()
    expect(acts.copyText).toHaveBeenCalledWith('https://example.com/', '已复制网址')
  })
})
