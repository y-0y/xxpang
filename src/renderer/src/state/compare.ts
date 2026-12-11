/**
 * Comparing versions: the active document against another file, or against
 * one of its saved snapshots (local version history), which can be restored.
 */
import { isSearchablePath } from '../../../shared/text-search'
import { call, errorMessage } from '../lib/api'
import { minimalChange } from '../lib/diff'
import { basename, dirname, relativeTo, samePath } from '../lib/paths'
import { tabs } from './tabs.svelte'
import { ui, type PickerItem } from './ui.svelte'
import { workspace } from './workspace.svelte'

/** "2026-11-21 14:03（3 分钟前）" */
export function describeTime(time: number, now = Date.now()): string {
  const d = new Date(time)
  const pad = (n: number) => String(n).padStart(2, '0')
  const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
  const minutes = Math.round((now - time) / 60000)
  const ago =
    minutes < 1 ? '刚刚' : minutes < 60 ? `${minutes} 分钟前` : minutes < 60 * 24 ? `${Math.round(minutes / 60)} 小时前` : `${Math.round(minutes / 1440)} 天前`
  return `${stamp}（${ago}）`
}

function activeText(): { id: string; title: string; path: string | null; text: string } | null {
  const tab = tabs.active
  if (!tab || tab.viewer) return null
  const text = tabs.textOf(tab.id)
  return text === null ? null : { id: tab.id, title: tab.title, path: tab.path, text }
}

/** Compares the active document with another text file of the folder. */
export function compareWithFile(): void {
  const current = activeText()
  const root = workspace.root
  if (!current) return
  if (!root) {
    ui.toast('请先打开一个文件夹，才能选择要比较的文件。', 'info')
    return
  }
  ui.openPicker({
    placeholder: `选择与“${current.title}”比较的文件…`,
    matchPaths: true,
    emptyText: '没有可比较的文本文件',
    items: async (): Promise<PickerItem[]> => {
      const { files } = await workspace.allFiles()
      return files
        .filter((path) => isSearchablePath(path) && !samePath(path, current.path))
        .map((path) => ({ id: path, label: basename(path), detail: relativeTo(root, dirname(path)) }))
    },
    onPick: (item) => void compareFileWithActive(item.id)
  })
}

/** Compares a file (left) with the active document (right); open files are read from the editor. */
export async function compareFileWithActive(path: string): Promise<void> {
  const current = activeText()
  if (!current) return
  try {
    const other = tabs.findByPath(path)
    const text = other ? (tabs.textOf(other.id) ?? '') : (await call('fs:read', path)).text.replace(/\r\n?/g, '\n')
    ui.compare = { leftTitle: basename(path), rightTitle: `${current.title}（当前）`, left: text, right: current.text }
  } catch (error) {
    ui.toast(`无法读取 ${basename(path)}：${errorMessage(error)}`, 'error')
  }
}

/** Whether the sidebar can offer "compare with the current file" for `path`. */
export function canCompareWithActive(path: string): boolean {
  const current = activeText()
  return current !== null && isSearchablePath(path) && !samePath(path, current.path)
}

/** Lists the active document's snapshots; picking one compares it with the current text. */
export function showHistory(): void {
  const current = activeText()
  if (!current) return
  if (!current.path) {
    ui.toast('文档还没有保存过，暂无历史版本。', 'info')
    return
  }
  const path = current.path
  ui.openPicker({
    placeholder: `“${current.title}”的历史版本`,
    emptyText: '还没有历史版本：保存文档后会自动记录（10 分钟内的连续保存合并为一个版本）',
    items: async (): Promise<PickerItem[]> => {
      const entries = await call('history:list', path)
      return entries.map((entry) => ({ id: entry.id, label: describeTime(entry.time), detail: `${entry.size} 字符` }))
    },
    onPick: async (item) => {
      try {
        const snapshot = await call('history:read', path, item.id)
        const live = tabs.textOf(current.id) ?? current.text
        ui.compare = {
          leftTitle: `历史版本 ${item.label}`,
          rightTitle: `${current.title}（当前）`,
          left: snapshot,
          right: live,
          restore: { label: '恢复此版本', run: () => restore(current.id, snapshot, item.label) }
        }
      } catch (error) {
        ui.toast(`无法读取历史版本：${errorMessage(error)}`, 'error')
      }
    }
  })
}

/** Makes a snapshot the document's text, as one undoable edit. */
function restore(tabId: string, text: string, label: string): void {
  tabs.activate(tabId)
  const view = tabs.view
  if (!view) return
  const change = minimalChange(view.state.doc.toString(), text)
  if (change) view.dispatch({ changes: change, userEvent: 'input.restore' })
  ui.compare = null
  ui.toast(`已恢复到 ${label} 的版本，可用 Ctrl+Z 撤销。`, 'success')
}
