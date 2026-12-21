/**
 * Notes, after Notes on the Mac: the ribbon's Notes button turns the sidebar
 * into a list of notes (pinned, then by date); a note opens in the editor
 * like any Markdown file and saves itself. Storage: see src/main/notes.ts.
 */
import { notePreview, noteTitle, type NoteSummary } from '../../../shared/notes'
import { tick } from 'svelte'
import { call, errorMessage } from '../lib/api'
import { basename, samePath } from '../lib/paths'
import { app } from './app.svelte'
import { tabs } from './tabs.svelte'
import { ui, type MenuEntry } from './ui.svelte'

class NotesStore {
  list = $state.raw<NoteSummary[]>([])
  query = $state('')
  loaded = $state(false)

  /** The open note in front, if any. */
  get activePath(): string | null {
    const path = tabs.active?.path ?? null
    return tabs.isNote(path) ? path : null
  }

  async refresh(): Promise<void> {
    try {
      app.notesDir = await call('notes:dir')
      this.list = await call('notes:list')
      this.loaded = true
    } catch (error) {
      ui.toast(`无法读取备忘录：${errorMessage(error)}`, 'error')
    }
  }

  /** Shows or hides the notes in the sidebar. */
  async toggle(): Promise<void> {
    if (app.sidebarVisible && app.sidebarView === 'notes') {
      app.sidebarView = 'files'
      return
    }
    app.sidebarView = 'notes'
    app.sidebarVisible = true
    await this.refresh()
  }

  /** Notes open ready for typing, as in Notes on the Mac. */
  async open(path: string): Promise<void> {
    const id = await tabs.openPath(path)
    if (id) tabs.setMode(id, 'edit')
  }

  /** A new note, ready for typing. An empty note in front is reused, so blank notes don't pile up. */
  async create(): Promise<void> {
    const current = this.activePath
    if (current && !(tabs.textOf(tabs.active!.id) ?? '').trim()) {
      tabs.setMode(tabs.active!.id, 'edit')
      return
    }
    try {
      if (!app.notesDir) app.notesDir = await call('notes:dir')
      const path = await call('notes:create')
      await this.refresh()
      this.query = ''
      await this.open(path)
    } catch (error) {
      ui.toast(`无法新建备忘录：${errorMessage(error)}`, 'error')
    }
  }

  async setPinned(path: string, pinned: boolean): Promise<void> {
    try {
      await call('notes:pin', path, pinned)
      await this.refresh()
      await tick()
      if (document.activeElement === document.body || document.activeElement?.closest('.notes-panel, [role=menu]')) {
        document.querySelector<HTMLElement>(`.note[data-path="${CSS.escape(path)}"]`)?.focus()
      }
    } catch (error) {
      ui.toast('无法更新置顶状态：' + errorMessage(error), 'error')
    }
  }

  private async restore(path: string, text: string, bom: boolean, pinned: boolean): Promise<void> {
    try {
      await call('notes:restore', path, text, bom)
      await this.refresh()
      if (pinned) await this.setPinned(path, true)
      ui.toast('备忘录已还原。', 'success')
    } catch (error) {
      ui.toast('未能还原备忘录：' + errorMessage(error), 'error')
    }
  }

  async remove(path: string): Promise<void> {
    const note = this.shown.find(item => samePath(item.path, path))
    const title = note?.title || basename(path)
    if (!await ui.confirm({
      message: `将“${title}”移到回收站？`,
      detail: '删除后可通过通知撤销，也可以从系统回收站还原。',
      confirmLabel: '移到回收站',
      danger: true
    })) return
    const tab = tabs.findByPath(path)
    if (tab && !(await tabs.close(tab.id))) return
    try {
      const { text, bom } = await call('fs:read', path)
      await call('fs:trash', path)
      ui.toast(`已将“${title}”移到回收站。`, 'success', 8000, {
        label: '撤销', run: () => void this.restore(path, text, bom, note?.pinned ?? false)
      })
    } catch (error) {
      ui.toast(`无法删除备忘录：${errorMessage(error)}`, 'error')
    }
    await this.refresh()
  }

  /** The list as shown: open notes use their current text, so titles follow typing. */
  get shown(): NoteSummary[] {
    void tabs.stats
    return this.list.map((note) => {
      const tab = tabs.findByPath(note.path)
      const text = tab ? tabs.textOf(tab.id) : null
      if (text === null || !tab?.dirty) return note
      return { ...note, title: noteTitle(text), preview: notePreview(text), text, mtimeMs: Date.now() }
    })
  }

  menu(note: NoteSummary): MenuEntry[] {
    return [
      { label: '打开', run: () => void this.open(note.path) },
      { label: note.pinned ? '取消置顶' : '置顶备忘录', run: () => void this.setPinned(note.path, !note.pinned) },
      'separator',
      { label: '在文件资源管理器中显示', run: () => void call('shell:reveal', note.path) },
      { label: '删除', danger: true, run: () => void this.remove(note.path) }
    ]
  }

  isActive(path: string): boolean {
    return samePath(path, this.activePath)
  }
}

export const notes = new NotesStore()
