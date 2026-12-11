import type { MenuEntry } from '../state/ui.svelte'
import { basename, isInside, relativeTo } from './paths'

/** What the right-click menu needs to know about the clicked tab. */
export interface TabMenuContext {
  index: number
  count: number
  /** File on disk the tab shows (document, PDF or HTML), if any. */
  file: string | null
  /** Page address of a web tab, if any. */
  url: string | null
  /** Folder open in the sidebar, if any. */
  root: string | null
  canReopen: boolean
  fileManager: string
}

export interface TabMenuActions {
  close(): void
  closeOthers(): void
  closeRight(): void
  closeAll(): void
  openInWindow?(): void
  reveal(path: string): void
  revealInSidebar(path: string): void
  copyText(text: string, done: string): void
  reopenClosed(): void
}

/** Drops leading, trailing and doubled separators left by hidden groups. */
function tidy(entries: MenuEntry[]): MenuEntry[] {
  const out: MenuEntry[] = []
  for (const entry of entries) {
    if (entry === 'separator' && (out.length === 0 || out.at(-1) === 'separator')) continue
    out.push(entry)
  }
  if (out.at(-1) === 'separator') out.pop()
  return out
}

export function tabMenu(ctx: TabMenuContext, act: TabMenuActions): MenuEntry[] {
  const { file, url, root } = ctx
  const entries: MenuEntry[] = [{ label: '关闭', run: act.close }]
  if (ctx.count > 1) entries.push({ label: '关闭其他标签页', run: act.closeOthers })
  if (ctx.index < ctx.count - 1) entries.push({ label: '关闭右侧标签页', run: act.closeRight })
  entries.push({ label: '关闭所有标签页', run: act.closeAll }, 'separator')

  if (file) {
    if (act.openInWindow) entries.push({ label: '在新窗口打开', run: act.openInWindow })
    const inFolder = root !== null && isInside(file, root)
    entries.push({ label: `在 ${ctx.fileManager} 中显示`, run: () => act.reveal(file) })
    if (inFolder) entries.push({ label: '在侧栏中定位', run: () => act.revealInSidebar(file) })
    entries.push('separator', { label: '复制文件路径', run: () => act.copyText(file, '已复制文件路径') })
    if (inFolder) {
      const relative = relativeTo(root, file).replace(/\\/g, '/')
      entries.push({ label: '复制相对路径', run: () => act.copyText(relative, '已复制相对路径') })
    }
    entries.push({ label: '复制文件名', run: () => act.copyText(basename(file), '已复制文件名') })
  } else if (url) {
    entries.push({ label: '复制网址', run: () => act.copyText(url, '已复制网址') })
  }

  if (ctx.canReopen) entries.push('separator', { label: '重新打开关闭的标签页', run: act.reopenClosed })
  return tidy(entries)
}
