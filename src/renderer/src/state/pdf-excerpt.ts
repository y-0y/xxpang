import { call, errorMessage } from '../lib/api'
import { basename, isInside, isMarkdownPath, joinPath, relativeTo, samePath } from '../lib/paths'
import { formatExcerpt, insertExcerpt, MAX_EXCERPT_CHARS, sourceLabel, type ExcerptSource, type PdfExcerpt } from '../lib/pdf-excerpt'
import { tabs } from './tabs.svelte'
import { ui, type PickerItem } from './ui.svelte'
import { workspace } from './workspace.svelte'

export function chooseExcerptTarget(pdf: string, selection: PdfExcerpt): void {
  pickTarget({ kind: 'pdf', path: pdf, page: selection.page }, selection.text, null,
    () => tabs.active?.viewer?.type === 'pdf' && samePath(tabs.active.viewer.path, pdf))
}

/** Use the editor selection (including in reading mode), not the currently focused menu/input. */
function selectedMarkdown() {
  const tab = tabs.active
  const state = tabs.view?.state
  if (!tab?.markdown || tab.viewer || !state || state.selection.ranges.length !== 1) return null
  const { from, to } = state.selection.main
  if (from === to || to - from > MAX_EXCERPT_CHARS) return null
  const text = state.sliceDoc(from, to).trim()
  return text ? { id: tab.id, path: tab.path, text } : null
}

export const canExcerptMarkdown = () => Boolean(selectedMarkdown())
export function excerptSelection(): void {
  const selected = selectedMarkdown()
  if (!selected) { ui.toast('请先选中一段正文（最多 32,768 个字符）。'); return }
  const { id, path, text } = selected
  pickTarget({ kind: 'markdown', path }, text, id, () => tabs.activeId === id && tabs.active?.path === path)
}

function pickTarget(source: ExcerptSource, text: string, sourceId: string | null, isSourceActive: () => boolean): void {
  const root = workspace.root
  const currentContext = () => (root === null ? workspace.root === null : samePath(root, workspace.root)) && isSourceActive()
  const isSource = (path: string | null) => source.kind === 'markdown' && samePath(path, source.path)
  const pageHint = source.kind === 'pdf' ? '与页码' : ''
  ui.openPicker({
    placeholder: '摘录到哪篇 Markdown 笔记？',
    matchPaths: true,
    items: async () => {
      const items: PickerItem[] = []
      const open = tabs.list.filter((t) => !t.viewer && t.markdown && t.id !== sourceId && !isSource(t.path))
      for (const t of open) items.push({ id: 'tab:' + t.id, label: t.title, detail: t.path && root && isInside(t.path, root) ? relativeTo(root, t.path) : '已打开的笔记' })
      if (root) items.push({ id: 'new', label: '在工作区新建摘录笔记…', detail: '保存为 .md，可链接到同一工作区的来源文件' })
      items.push({ id: 'scratch', label: '新建未命名草稿', detail: '仅记录文件名' + pageHint + '，不写绝对路径' })
      if (root) {
        const files = await workspace.allFiles().catch(() => ({ files: [] as string[] }))
        for (const file of files.files) {
          if (isSource(file) || !isMarkdownPath(file) || !isInside(file, root) || open.some((t) => samePath(t.path, file))) continue
          items.push({ id: 'file:' + file, label: basename(file), detail: relativeTo(root, file) })
        }
      }
      return items
    },
    onPick: (item) => void finish(item).catch((error) => ui.toast('摘录未完成：' + errorMessage(error), 'error'))
  })

  async function finish(item: PickerItem): Promise<void> {
    if (!currentContext()) return
    let id: string | null = null
    let target: string | null = null
    let name = '未命名草稿'
    let newName: string | null = null
    if (item.id === 'new' && root) {
      const picked = await ui.ask({ title: '新笔记名称（工作区根目录）', value: '阅读摘录.md', confirmLabel: '预览摘录' })
      if (!picked || !currentContext()) return
      newName = picked.trim()
      if (!newName || /[\\/]/.test(newName) || newName === '.' || newName === '..') throw new Error('请输入不含路径的 Markdown 文件名。')
      if (!isMarkdownPath(newName)) newName += '.md'
      target = joinPath(root, newName)
      name = newName
    } else if (item.id.startsWith('tab:')) {
      id = item.id.slice(4)
      const tab = tabs.meta(id)
      if (!tab?.markdown || tab.viewer) throw new Error('目标笔记已关闭。')
      target = tab.path
      name = tab.title
    } else if (item.id.startsWith('file:') && root) {
      target = item.id.slice(5)
      if (!isInside(target, root) || !isMarkdownPath(target)) throw new Error('目标不在当前工作区。')
      name = basename(target)
    } else if (item.id !== 'scratch') return
    if ((id !== null && id === sourceId) || isSource(target)) throw new Error('请选择另一篇笔记，来源文稿不会被更改。')
    const quote = formatExcerpt(source, target, root, text)
    const excerptPreview = text.length > 360 ? text.slice(0, 360) + '…（共 ' + text.length + ' 字符）' : text
    const position = await ui.alert({
      message: '摘录到「' + name + '」？',
      detail: excerptPreview,
      items: [sourceLabel(source), quote.linked ? (source.kind === 'pdf' ? '插入可点击的相对页码链接' : '插入返回原文的相对链接') : '仅记录来源名称' + pageHint + '：两份文件都保存在同一工作区时才生成链接'],
      defaultId: 'end', cancelId: 'cancel',
      buttons: [
        { id: 'end', label: '追加到文末', style: 'primary' },
        ...(id ? [{ id: 'cursor', label: '插入到笔记光标处' }] : []),
        { id: 'cancel', label: '取消' }
      ]
    })
    if ((position !== 'end' && position !== 'cursor') || !currentContext()) return
    if (newName && root) target = await call('fs:create-file', root, newName) // Exclusive create; never overwrites.
    if (!currentContext()) return
    if (!id && target) {
      id = await tabs.openPath(target, { activate: false })
      if (!currentContext()) return
    } else if (!id) id = tabs.newUntitled()
    if (!id) return
    const tab = tabs.meta(id), state = tabs.stateOf(id)
    if (id === sourceId || !state || !tab?.markdown || tab.viewer || tab.path !== target) throw new Error('目标笔记已关闭或改名，请重新选择。')
    const next = insertExcerpt(state.doc.toString(), position === 'cursor' ? state.selection.main.head : state.doc.length, quote.body)
    if (!tabs.applyUserEdit(id, next, source.kind === 'pdf' ? 'input.pdfExcerpt' : 'input.markdownExcerpt')) throw new Error('无法插入摘录。')
    tabs.activate(id)
    ui.toast('摘录已插入，可撤销。', 'success')
  }
}
