/** Workflows that span several stores (workspace + tabs + dialogs). */
import { entryNameError } from '../../../shared/entry-name'
import type { KeyBinding } from '@codemirror/view'
import { EditorSelection } from '@codemirror/state'
import { markCellInput, selectedCellRange } from '../editor/tables'
import type { DirEntry, OpenPaths } from '../../../shared/ipc'
import { offerDraftRecovery } from './draft-recovery'
import { ApiError, call, errorMessage, isNotFound, listen, pathForFile, send } from '../lib/api'
import { chooseImportDir } from '../lib/drop'
import { tabMenu } from '../lib/tab-menu'
import { IMAGE_FILE } from '../editor/images'
import { toggleBlock } from '../editor/formatting'
import { HIGHLIGHT_COLORS, HIGHLIGHT_LABELS, marksAt, removeMarks, toggleMark, type HighlightColor, type MarkStyle } from '../lib/highlight-mark'
import { formulaAt } from '../editor/math'
import { shortcutHint } from '../lib/shortcut-hints'
import { MARK_COMMANDS } from '../editor/mark-bar'
import { basename, dirname, isInside, isMarkdownPath, joinPath, markdownLink, relativeTo, resolveLinkPath, samePath } from '../lib/paths'
import { THEMES } from '../theme/themes'
import { app } from './app.svelte'
import { extractHeadings, findHeading, findHtmlAnchorOffset, headingSlug } from '../lib/outline'
import { resolveWikiTarget } from '../editor/wikilinks'
import { parseWikiLink } from '../../../shared/link-resolve'
import { openInWebTab, pluginEnabled } from './plugins'
import { flushSession } from './session'
import { canCompareWithActive, compareFileWithActive } from './compare'
import { tabs } from './tabs.svelte'
import { ui, type MenuEntry, type PickerItem } from './ui.svelte'
import { workspace } from './workspace.svelte'
import { notes } from './notes.svelte'
import { initializeReadingStatus, readingStatusMenu } from './reading-status.svelte'

export const trashName = (): string => (app.info.platform === 'win32' ? 'Recycle Bin' : 'Trash')
export const fileManagerName = (): string =>
  app.info.platform === 'win32' ? '文件资源管理器' : app.info.platform === 'darwin' ? 'Finder' : '文件管理器'

/** Restores settings and the last session. `keymap` comes from the command registry. */
export async function initialize(keymap: readonly KeyBinding[], runCommand: (id: string) => void): Promise<void> {
  try {
    const [info, settings, session, notesDir] = await Promise.all([
      call('app:info'),
      call('settings:load'),
      call('session:load'),
      // Known before tabs restore, so open notes get their titles and autosave.
      call('notes:dir').catch(() => null)
    ])
    app.info = info
    app.notesDir = notesDir
    app.settings = settings.settings
    initializeReadingStatus()
    if (settings.error) ui.toast(`${settings.error} Using defaults for now.`, 'warning', 12000)
    app.sidebarPinned = session.sidebarVisible
    app.sidebarWidth = session.sidebarWidth
    app.outlinePinned = session.outlineVisible
    app.outlineWidth = session.outlineWidth
    workspace.recent = session.recentWorkspaces
    workspace.lastOpened = session.lastWorkspace
    workspace.starred = session.starredFiles
    workspace.folderIcons = session.folderIcons ?? {}

    tabs.configure({
      keymap,
      onOpenLink: (target, external) => void openLink(target, external),
      onCommand: runCommand,
      onImages: (files, pos) => void insertImages(files.map((file) => ({ file, path: pathForFile(file) || null })), pos)
    })
    listen('history:move-warning', () => ui.toast('文件已改名或移动，但部分版本历史未能迁移。', 'warning', 10000))
    listen('fs:events', (events) => {
      workspace.handleFsEvents(events)
      tabs.handleFsEvents(events)
    })
    listen('settings:changed', (load) => {
      if (load.error) ui.toast(`${load.error} Keeping the current settings.`, 'warning', 12000)
      else {
        const movedNotes = load.settings.notesDir !== app.settings.notesDir
        app.settings = load.settings
        if (movedNotes) void notes.refresh()
      }
    })
    window.addEventListener('paste', onWindowPaste)
    listen('window:ui-scale', (state) => (app.uiScale = state))
    void call('window:ui-scale').then((state) => (app.uiScale = state), () => undefined)
    listen('app:open-paths', (paths) => void openPaths(paths))
    listen('app:close-requested', () => void requestClose())
    listen('app:run-command', (id) => runCommand(id))
    listen('tab:drag-active', (active) => (app.tabDropZones = active))
    listen('tab:prepare-transfer', ({ token, tabId }) => {
      if (app.tabDragToken === token) app.tabDragToken = null
      void tabs.transferToWindow(tabId, token)
    })
    listen('tab:receive', async ({ token, before, snapshot }) => {
      let ok = false
      try {
        ok = await tabs.receiveTransfer(snapshot, before)
        if (!ok) ui.toast('这个窗口已打开同一文件，原来的标签页仍在。', 'info')
      } catch (error) {
        ui.toast('无法接收标签页：' + errorMessage(error), 'error')
      } finally {
        send('tab:received', { token, ok })
      }
    })
    // Shortcuts pressed while a web page has focus.
    listen('webview:key', (key) =>
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: key.key,
          ctrlKey: key.ctrl,
          metaKey: key.meta,
          shiftKey: key.shift,
          altKey: key.alt,
          bubbles: true,
          cancelable: true
        })
      )
    )

    if (session.workspace) {
      try {
        await workspace.open(session.workspace, session.expandedDirs)
      } catch (error) {
        workspace.close()
        if (!isNotFound(error)) ui.toast(`Couldn't reopen the last folder: ${errorMessage(error)}`, 'warning')
      }
    }
    const active = session.activeFile
    const activePath = typeof active === 'string' ? active : active?.path
    const activeAsText = typeof active !== 'string' && active?.asText === true
    let activeId: string | null = null
    for (const file of session.openFiles) {
      const { path, asText } = typeof file === 'string' ? { path: file, asText: false } : file
      const id = await tabs.openPath(path, { activate: false, quiet: true, asText })
      if (id && asText === activeAsText && samePath(path, activePath)) activeId = id
    }
    tabs.activate(activeId ?? tabs.list[0]?.id ?? null)
    tabs.syncWatchedFiles()

    await openPaths(await call('app:take-launch-paths'))
  } catch (error) {
    ui.toast(`Startup problem: ${errorMessage(error)}`, 'error')
  } finally {
    app.ready = true
    send('app:ready', undefined)
    void offerDraftRecovery(true)
  }
}

export async function openPaths(paths: OpenPaths): Promise<void> {
  const dir = paths.dirs.at(-1)
  if (dir) await openFolder(dir)
  let lastTab: string | null = null
  for (const file of paths.files) lastTab = (await tabs.openPath(file, { activate: false })) ?? lastTab
  if (lastTab) tabs.activate(lastTab)
}

export async function openFolder(root: string): Promise<void> {
  try {
    await workspace.open(root)
    app.sidebarVisible = true
    tabs.syncWatchedFiles()
  } catch (error) {
    workspace.close()
    if (isNotFound(error)) workspace.forget(root)
    ui.toast(`Couldn't open ${basename(root)}: ${errorMessage(error)}`, 'error')
  }
}

/** Menu for a starred file. */
export function starMenu(path: string): MenuEntry[] {
  return [
    { label: '打开', run: () => void tabs.openPath(path) },
    { label: '在文件资源管理器中显示', run: () => void call('shell:reveal', path) },
    { label: '复制路径', run: () => void copyPath(path) },
    ...readingStatusMenu(path),
    'separator',
    { label: '取消星标', run: () => workspace.toggleStar(path) }
  ]
}

/** The sidebar's folder switcher: recent folders, open another, close. */
export function workspaceMenu(): MenuEntry[] {
  const items: MenuEntry[] = workspace.recent.map((path) => ({
    label: basename(path),
    hint: samePath(path, workspace.root) ? '当前' : relativeHome(path),
    run: () => {
      if (!samePath(path, workspace.root)) void openFolder(path)
    }
  }))
  if (items.length > 0) items.push('separator')
  items.push({ label: '打开文件夹…', hint: 'Ctrl+Shift+O', run: () => void openFolderDialog() })
  if (workspace.root) {
    items.push({ label: '在文件资源管理器中显示', run: () => void call('shell:reveal', workspace.root!) })
    items.push({
      label: '关闭文件夹',
      run: () => {
        workspace.close()
        tabs.syncWatchedFiles()
      }
    })
  }
  if (workspace.recent.length > 0) {
    items.push('separator', { label: '清除最近记录', run: () => workspace.clearRecent() })
  }
  return items
}

/** Parent folder for menu hints, shortened. */
function relativeHome(path: string): string {
  const parent = dirname(path)
  return parent.length > 32 ? '…' + parent.slice(-31) : parent
}

export async function openFolderDialog(): Promise<void> {
  const root = await call('dialog:open-folder').catch(() => null)
  if (root) await openFolder(root)
}

export async function openFileDialog(): Promise<void> {
  const files = await call('dialog:open-files', workspace.root).catch(() => [] as string[])
  await openPaths({ dirs: [], files })
}

/** Opens the saved file in an independent editor window. */
export async function openMarkdownWindow(path: string): Promise<void> {
  try {
    await call('window:open-markdown', path)
  } catch (error) {
    ui.toast('无法在新窗口打开：' + errorMessage(error), 'error')
  }
}

/** Where files dragged in from outside would be copied (see lib/drop.ts). */
export function importDir(pointerDir: string | null = null): string | null {
  const root = workspace.root
  if (!root || !app.settings.importOnDrop) return null
  const path = workspace.selected
  const row = path ? workspace.rows.find((r) => samePath(r.entry.path, path)) : undefined
  return chooseImportDir(root, pointerDir, path ? { path, isDir: row?.entry.kind === 'dir' } : null)
}

/**
 * Opens a dropped set of files/folders, ignoring anything without a path.
 * With a workspace open, files from outside it are copied in first (the
 * originals stay untouched) and the copies are opened. A dropped folder
 * still becomes the workspace.
 */
export async function openDropped(files: FileList, pointerDir: string | null = null): Promise<void> {
  const paths = [...files].map(pathForFile).filter(Boolean)
  if (paths.length === 0) return
  const dropped = await call('fs:classify', paths)
  const root = workspace.root
  const target = importDir(pointerDir)
  if (!root || !target || dropped.dirs.length > 0) {
    await openPaths(dropped)
    return
  }
  const outside = dropped.files.filter((file) => !isInside(file, root))
  let copies: string[] = []
  if (outside.length > 0) {
    try {
      copies = await call('fs:import', outside, target)
    } catch (error) {
      // Still open what was dropped, just without copying it.
      ui.toast(`没能复制到工作区：${errorMessage(error)}`, 'error')
      copies = outside
    }
  }
  const imported = copies.filter((file) => isInside(file, root))
  if (imported.length > 0) {
    if (!samePath(target, root)) await workspace.expand(target)
    await workspace.refresh([target])
    const where = samePath(target, root) ? basename(root) : relativeTo(root, target)
    const what = imported.length === 1 ? `“${basename(imported[0])}”` : `${imported.length} 个文件`
    ui.toast(`已将 ${what} 复制到 ${where}`, 'success', 6000, { label: '撤销', run: () => void undoImport(imported) })
  }
  const opened = [...dropped.files.filter((file) => isInside(file, root)), ...copies]
  await openPaths({ dirs: [], files: opened })
}

/** Closes the copies' tabs and moves the copies to the Recycle Bin. */
async function undoImport(copies: string[]): Promise<void> {
  for (const copy of copies) {
    const tab = tabs.findFileTab(copy)
    if (tab && !(await tabs.close(tab.id))) return
  }
  try {
    for (const copy of copies) await call('fs:trash', copy)
    await workspace.refresh([...new Set(copies.map(dirname))])
    ui.toast('已撤销复制，副本已移到回收站。')
  } catch (error) {
    ui.toast(`撤销失败：${errorMessage(error)}`, 'error')
  }
}

/**
 * Opens a [[wikilink]]: the note by name (nearest first), at its heading
 * for [[note#heading]]. A note that does not exist yet is created after
 * asking, at the workspace root like Obsidian.
 */
export async function openWikiLink(body: string): Promise<void> {
  const { target, heading } = parseWikiLink(body)
  if (!target) {
    if (heading && tabs.activeId) jumpToHeading(tabs.activeId, headingSlug(heading))
    return
  }
  const resolved = resolveWikiTarget(body)
  if (!resolved) {
    ui.toast(`“${target}”不是有效的笔记名。`, 'warning')
    return
  }
  if (resolved.exists) {
    const id = await tabs.openPath(resolved.path)
    if (id && heading) jumpToHeading(id, headingSlug(heading))
    return
  }
  const name = basename(resolved.path)
  const ok = await ui.confirm({
    message: `创建笔记“${name}”？`,
    detail: `这条链接指向的笔记还不存在。将创建在 ${workspace.root && samePath(dirname(resolved.path), workspace.root) ? basename(workspace.root) : dirname(resolved.path)} 中。`,
    confirmLabel: '创建'
  })
  if (!ok) return
  try {
    const path = await call('fs:create-file', dirname(resolved.path), name)
    await workspace.refresh([dirname(path)])
    await tabs.openPath(path)
  } catch (error) {
    ui.toast(`没能创建“${name}”：${errorMessage(error)}`, 'error')
  }
}

export async function openLink(target: string, external = false): Promise<void> {
  const wiki = /^!?\[\[([\s\S]*)\]\]$/.exec(target)
  if (wiki) {
    await openWikiLink(wiki[1])
    return
  }
  // Web view plugin: web links open in a tab beside the note (Shift: browser).
  if (/^https?:/i.test(target) && !external && pluginEnabled('webview') && app.settings.webLinkTarget === 'tab') {
    openInWebTab(target)
    return
  }
  if (/^(https?:|mailto:)/i.test(target)) {
    await call('shell:open-external', target).catch((error) => ui.toast(errorMessage(error), 'error'))
    return
  }
  const trimmed = target.trim().replace(/^<|>$/g, '')
  const hash = trimmed.indexOf('#')
  const fragment = hash === -1 ? '' : trimmed.slice(hash + 1)
  // [目录项](#标题): a heading in this same document.
  if (hash === 0) {
    if (tabs.activeId) jumpToHeading(tabs.activeId, fragment)
    return
  }
  const base = tabs.active?.path ? dirname(tabs.active.path) : workspace.root
  if (!base) return
  const resolved = resolveLinkPath(base, target)
  if (!resolved) return
  // paper.pdf#page=3 opens the PDF at that page.
  const page = /^page=(\d+)/i.exec(fragment)
  if (page && /\.pdf$/i.test(resolved)) {
    tabs.openPdf(resolved, { page: Number(page[1]) })
    return
  }
  const id = await tabs.openPath(resolved)
  // other.md#标题 opens the file at that heading.
  if (id && fragment) jumpToHeading(id, fragment)
}

/** Scrolls a document to the heading a `#fragment` names. */
function jumpToHeading(id: string, fragment: string): void {
  const text = tabs.textOf(id)
  if (text === null || tabs.meta(id)?.viewer) return
  const heading = findHeading(extractHeadings(text), fragment)
  const offset = heading ? heading.from : findHtmlAnchorOffset(text, fragment)
  if (offset === null) {
    ui.toast(`找不到标题“${decodeFragment(fragment)}”。`, 'warning')
    return
  }
  if (tabs.activeId !== id) tabs.activate(id)
  tabs.revealOffset(offset)
}

function decodeFragment(fragment: string): string {
  try {
    return decodeURIComponent(fragment)
  } catch {
    return fragment
  }
}

export async function requestClose(): Promise<void> {
  tabs.commitCellEdit()
  await tabs.flushNoteAutosaves()
  const dirty = tabs.list.filter((tab) => tab.dirty)
  const discardable = new Map(dirty.map(tab => [tab.id, tabs.stateOf(tab.id)?.doc]))
  let discard = false
  if (dirty.length > 0) {
    const choice = await ui.confirmUnsaved(dirty.map((tab) => tab.title))
    if (choice === 'cancel') return
    discard = choice === 'discard'
    if (choice === 'save') {
      for (const tab of dirty) {
        tabs.activate(tab.id)
        if (!(await tabs.save(tab.id)) || tab.dirty) return
      }
    }
  }
  await app.flushSettings()
  // Closing dialogs and saves are asynchronous. Refuse to discard new edits.
  const freshEdits = () => tabs.list.some(t => t.dirty &&
    (!discard || !discardable.has(t.id) || discardable.get(t.id) !== tabs.stateOf(t.id)?.doc))
  if (freshEdits()) {
    ui.toast('关闭期间文档有新修改，窗口已保留。', 'info')
    return
  }
  try {
    await tabs.clearWindowDrafts()
    if (freshEdits()) {
      await tabs.checkpointDirtyWindow()
      ui.toast('关闭期间文档有新修改，窗口已保留。', 'info')
      return
    }
  }
  catch (error) {
    // Do not report a clean discard when a private recovery copy still exists.
    ui.toast('恢复副本清理失败，窗口尚未关闭：' + errorMessage(error), 'error')
    return
  }
  tabs.flushReadingPosition()
  flushSession()
  send('app:confirm-close', undefined)
}

// ── Pickers ────────────────────────────────────────────────────────────────

export function quickOpen(): void {
  const root = workspace.root
  if (!root) {
    void openFileDialog()
    return
  }
  ui.openPicker({
    placeholder: 'Go to file…',
    matchPaths: true,
    emptyText: 'No matching files',
    items: async (): Promise<PickerItem[]> => {
      const { files, truncated } = await workspace.allFiles()
      if (truncated) ui.toast('This folder is very large; only the first 20,000 files are listed.', 'info')
      return files
        .map((path) => ({ id: path, label: basename(path), detail: relativeTo(root, dirname(path)) }))
        .sort((a, b) => {
          const md = Number(isMarkdownPath(b.id)) - Number(isMarkdownPath(a.id))
          return md || a.detail.localeCompare(b.detail) || a.label.localeCompare(b.label)
        })
    },
    onPick: (item) => void tabs.openPath(item.id)
  })
}

export function selectTheme(): void {
  const current = app.theme.id
  ui.openPicker({
    placeholder: 'Select a theme',
    initialId: current,
    items: THEMES.map((theme) => ({ id: theme.id, label: theme.name, detail: theme.dark ? 'Dark' : 'Light' })),
    onHighlight: (item) => {
      app.previewThemeId = item?.id ?? null
    },
    onCancel: () => {
      app.previewThemeId = null
    },
    onPick: (item) => {
      app.previewThemeId = null
      const theme = THEMES.find((t) => t.id === item.id)
      if (!theme) return
      const keepAuto = app.settings.appearance === 'auto' && theme.dark === app.systemDark
      void app.updateSettings({
        ...(theme.dark ? { darkTheme: theme.id } : { lightTheme: theme.id }),
        appearance: keepAuto ? 'auto' : theme.dark ? 'dark' : 'light'
      })
    }
  })
}

export function toggleAppearance(): void {
  void app.updateSettings({ appearance: app.isDark ? 'light' : 'dark' })
}

export function changeFontSize(delta: number | null): void {
  const size = delta === null ? 16 : app.settings.fontSize + delta
  void app.updateSettings({ fontSize: Math.min(40, Math.max(10, size)) })
}

export async function openSettingsFile(): Promise<void> {
  const path = await call('settings:path')
  await tabs.openPath(path)
}

// ── Reading highlights ─────────────────────────────────────────────────────

/** The editor of the active Markdown document (also in reading mode). */
function markdownView() {
  const view = tabs.view
  return view && tabs.active?.markdown && !tabs.active.viewer ? view : null
}

/** Highlights or underlines the selection; the same style again removes it. Undo with Ctrl+Z. */
export function applyMark(style: MarkStyle | 'clear'): void {
  // Editing a table cell: mark the text in its edit box.
  const active = document.activeElement
  if (active instanceof HTMLTextAreaElement && active.classList.contains('cm-lp-table-input')) {
    if (!markCellInput(active, style) && style !== 'clear') ui.toast(style === 'underline' ? '先选中要加下划线的文字。' : '先选中要高亮的文字。', 'info')
    return
  }
  const view = markdownView()
  if (!view) return
  // Text selected in a rendered table cell (a widget) is found in the source.
  const cell = selectedCellRange(view)
  const state = cell ? view.state.update({ selection: EditorSelection.range(cell.from, cell.to) }).state : view.state
  const spec = style === 'clear' ? removeMarks(state) : toggleMark(state, style)
  if (!spec) {
    if (style !== 'clear') ui.toast(style === 'underline' ? '先选中要加下划线的文字。' : '先选中要高亮的文字。', 'info')
    return
  }
  view.dispatch(spec)
}

/**
 * Checklist button, as in Notes on the iPhone: turns the selected lines into
 * `- [ ]` items, or back into plain lines. Also in reading mode, like marks.
 */
export function toggleChecklist(): void {
  const view = markdownView()
  if (!view) return
  view.dispatch(toggleBlock(view.state, 'task'))
  view.focus()
}

/** Removes every highlight and underline around the selection. */
export function clearMarks(): void {
  applyMark('clear')
}

/** Formula menu entry: highlight a rendered formula (inline, block or in a table), or remove its highlight. */
export function formulaHighlightMenu(element: HTMLElement, tex: string): MenuEntry[] {
  const view = markdownView()
  if (!view || !view.dom.contains(element)) return []
  const formula = formulaAt(view.state, view.posAtDOM(element), tex)
  if (!formula) return []
  const state = view.state.update({ selection: EditorSelection.range(formula.from, formula.to) }).state
  const color = marksAt(state).find((m) => m.style !== 'underline')?.style as HighlightColor | undefined
  const run = () => {
    const spec = toggleMark(state, color ?? 'yellow')
    if (spec) view.dispatch(spec)
  }
  return [{ label: color ? '取消公式高亮' : '高亮公式', hint: color ? undefined : shortcutHint(MARK_COMMANDS.yellow), run }]
}

/** Right-click entries for marking the selection or changing the marks under it. */
export function highlightMenu(): MenuEntry[] {
  const view = markdownView()
  if (!view) return []
  const marks = marksAt(view.state)
  const color = marks.find((m) => m.style !== 'underline')?.style
  const underlined = marks.some((m) => m.style === 'underline')
  if (view.state.selection.main.empty && !marks.length) return []
  const items: MenuEntry[] = HIGHLIGHT_COLORS.filter((c) => c !== color).map((c) => ({
    label: `${color ? '改为' : '高亮：'}${HIGHLIGHT_LABELS[c]}`,
    hint: shortcutHint(MARK_COMMANDS[c]),
    run: () => applyMark(c)
  }))
  items.push({ label: underlined ? '取消下划线' : '下划线', hint: shortcutHint(MARK_COMMANDS.underline), run: () => applyMark('underline') })
  if (marks.length) items.push({ label: '清除标记', run: clearMarks })
  return items
}

/** Right-click menu of a tab in the tab strip. */
export function tabContextMenu(id: string): MenuEntry[] {
  const index = tabs.list.findIndex((tab) => tab.id === id)
  const tab = tabs.list[index]
  if (!tab) return []
  const markdownPath = tab.markdown ? tab.path : null
  const ids = () => tabs.list.map((t) => t.id)
  return tabMenu(
    {
      index,
      count: tabs.list.length,
      file: tabs.fileOf(tab),
      url: tab.viewer?.type === 'web' ? tab.viewer.url : null,
      root: workspace.root,
      canReopen: tabs.canReopen,
      fileManager: fileManagerName()
    },
    {
      close: () => void tabs.close(id),
      closeOthers: () => void tabs.closeMany(ids().filter((other) => other !== id)),
      closeRight: () => void tabs.closeMany(ids().slice(ids().indexOf(id) + 1)),
      closeAll: () => void tabs.closeMany(ids()),
      openInWindow: markdownPath ? () => void openMarkdownWindow(markdownPath) : undefined,
      reveal: (path) => void call('shell:reveal', path).catch((error) => ui.toast(`无法打开文件位置：${errorMessage(error)}`, 'error')),
      revealInSidebar: (path) => void workspace.reveal(path).then((ok) => ok && (app.sidebarVisible = true)),
      copyText: (text, done) =>
        void navigator.clipboard.writeText(text).then(
          () => ui.toast(done, 'success'),
          (error) => ui.toast(`复制失败：${errorMessage(error)}`, 'error')
        ),
      reopenClosed: () => void tabs.reopenClosed()
    }
  )
}

export async function revealActiveInSidebar(): Promise<void> {
  const path = tabs.active?.path
  if (!path) return
  if (await workspace.reveal(path)) app.sidebarVisible = true
  else ui.toast('This file is not inside the open folder.', 'info')
}

export async function copyPath(path: string | null | undefined): Promise<void> {
  if (!path) return
  try {
    await navigator.clipboard.writeText(path)
    ui.toast('Path copied.', 'success')
  } catch (error) {
    ui.toast(`Couldn't copy the path: ${errorMessage(error)}`, 'error')
  }
}

// ── File tree operations ───────────────────────────────────────────────────

function validateEntryName(value: string): string {
  return entryNameError(value, app.info.platform === 'win32')
}

export async function createEntry(dir: string, kind: 'file' | 'folder'): Promise<void> {
  const path = await ui.ask({
    title: kind === 'file' ? '新建文件' : '新建文件夹',
    value: '',
    placeholder: kind === 'file' ? '笔记.md' : '文件夹名称',
    confirmLabel: '新建',
    validate: validateEntryName,
    submit: value => kind === 'file' ? call('fs:create-file', dir, value) : call('fs:create-folder', dir, value)
  })
  if (!path) return
  try {
    if (!samePath(dir, workspace.root)) await workspace.expand(dir)
    await workspace.refresh([dir])
    workspace.selected = path
    if (kind === 'file') await tabs.openPath(path)
  } catch (error) {
    ui.toast(`已新建“${basename(path)}”，但无法打开：${errorMessage(error)}`, 'error')
  }
}

export async function renameEntry(entry: DirEntry): Promise<void> {
  const dot = entry.kind === 'file' ? entry.name.lastIndexOf('.') : -1
  const newPath = await ui.ask({
    title: entry.kind === 'dir' ? '重命名文件夹' : '重命名文件',
    value: entry.name,
    selectRange: [0, dot > 0 ? dot : entry.name.length],
    confirmLabel: '重命名',
    validate: validateEntryName,
    submit: async value => value === entry.name ? entry.path : call('fs:rename', entry.path, value)
  })
  if (!newPath || newPath === entry.path) return
  try {
    tabs.retargetPaths(entry.path, newPath)
    await workspace.retargetExpanded(entry.path, newPath)
    workspace.retargetStars(entry.path, newPath)
    await workspace.refresh([dirname(entry.path)])
    workspace.retargetFolderIcons(entry.path, newPath)
    workspace.selected = newPath
  } catch (error) {
    ui.toast(`无法重命名“${entry.name}”：${errorMessage(error)}`, 'error')
  }
}

/** Short folder name for messages: the workspace name or a path inside it. */
function folderLabel(dir: string): string {
  const root = workspace.root
  if (root && samePath(dir, root)) return basename(root)
  return root && isInside(dir, root) ? relativeTo(root, dir).replace(/[\\/]+/g, ' › ') : basename(dir)
}

/** True when `path` may be moved into `dir` (not into itself, not where it already is). */
export function canMoveInto(path: string, dir: string, copy = false): boolean {
  if (isInside(dir, path)) return false
  return copy || !samePath(dirname(path), dir)
}

/**
 * Moves (or copies) a file or folder into `dir`. Never overwrites: a name
 * clash asks whether to keep both (numbered name). Open tabs, stars and
 * expanded folders follow a move. Returns the new path, or null.
 */
export async function moveEntryTo(
  path: string,
  dir: string,
  options: { copy?: boolean; undoable?: boolean; originalName?: string } = {}
): Promise<string | null> {
  const copy = options.copy ?? false
  const name = options.originalName ?? basename(path)
  if (!canMoveInto(path, dir, copy)) {
    if (isInside(dir, path)) ui.toast(`不能把“${name}”移到它自己里面。`, 'warning')
    return null
  }
  let target: string
  try {
    try {
      target = await call('fs:move', path, dir, { copy, keepBoth: false, originalName: options.originalName })
    } catch (error) {
      if (!(error instanceof ApiError && error.code === 'EEXIST')) throw error
      const keep = await ui.confirm({
        message: `“${folderLabel(dir)}”中已有“${name}”`,
        detail: '保留两者会在移入项目的名称后加上编号，例如“(2)”。不会覆盖已有的文件。',
        confirmLabel: '保留两者'
      })
      if (!keep) return null
      target = await call('fs:move', path, dir, { copy, keepBoth: true, originalName: options.originalName })
    }
  } catch (error) {
    ui.toast(`没能${copy ? '复制' : '移动'}“${name}”：${errorMessage(error)}`, 'error')
    return null
  }
  if (!copy) {
    tabs.retargetPaths(path, target)
    await workspace.retargetExpanded(path, target)
    workspace.retargetStars(path, target)
  }
  const root = workspace.root
  if (root && !samePath(dir, root) && isInside(dir, root)) await workspace.expand(dir)
  await workspace.refresh(copy ? [dir] : [dirname(path), dir])
  if (!copy) workspace.retargetFolderIcons(path, target)
  workspace.selected = target
  if (options.undoable !== false) {
    const from = dirname(path)
    const undo = copy
      ? async () => {
          await call('fs:trash', target).catch((error) => ui.toast(`撤销失败：${errorMessage(error)}`, 'error'))
          await workspace.refresh([dir])
        }
      : async () => {
          const restored = await moveEntryTo(target, from, { undoable: false, originalName: name })
          if (restored) ui.toast(`已把“${basename(restored)}”移回 ${folderLabel(from)}。`)
        }
    const verb = copy ? '复制' : '移'
    ui.toast(`已将“${basename(target)}”${verb}到 ${folderLabel(dir)}`, 'success', 6000, { label: '撤销', run: () => void undo() })
  }
  return target
}

/** Every folder in the workspace: loaded tree folders plus folders of indexed files. */
async function workspaceFolders(): Promise<string[]> {
  const root = workspace.root
  if (!root) return []
  const dirs = new Map<string, string>()
  const add = (dir: string) => {
    for (let d = dir; d && isInside(d, root); d = dirname(d)) {
      dirs.set(d.toLowerCase(), d)
      if (samePath(d, root)) break
    }
  }
  add(root)
  for (const row of workspace.rows) if (row.entry.kind === 'dir') add(row.entry.path)
  try {
    for (const file of (await workspace.allFiles()).files) add(dirname(file))
  } catch {
    // The tree's folders are enough.
  }
  return [...dirs.values()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }))
}

/** Picker listing the folders `entry` can move to. */
export function pickMoveTarget(entry: DirEntry): void {
  const root = workspace.root
  if (!root) return
  ui.openPicker({
    placeholder: `把“${entry.name}”移动到…`,
    matchPaths: true,
    emptyText: '没有可移动到的文件夹',
    items: async () =>
      (await workspaceFolders())
        .filter((dir) => canMoveInto(entry.path, dir))
        .map((dir) => ({
          id: dir,
          label: samePath(dir, root) ? basename(root) : basename(dir),
          detail: samePath(dir, root) ? '工作区顶层' : folderLabel(dirname(dir))
        })),
    onPick: (item) => void moveEntryTo(entry.path, item.id)
  })
}

export async function trashEntry(entry: DirEntry): Promise<void> {
  const bin = app.info.platform === 'win32' ? '回收站' : '废纸篓'
  const ok = await ui.confirm({
    message: `将“${entry.name}”移到${bin}？`,
    detail: entry.kind === 'dir' ? '文件夹及其中的所有内容都会被移走，可以从' + bin + '还原。' : '可以从' + bin + '还原。',
    confirmLabel: '移到' + bin,
    danger: true
  })
  if (!ok) return
  try {
    await call('fs:trash', entry.path)
    tabs.markMissingUnder(entry.path)
    workspace.unstarUnder(entry.path)
    await workspace.refresh([dirname(entry.path)])
    workspace.forgetFolderIcons(entry.path)
  } catch (error) {
    ui.toast(`Couldn't move "${entry.name}" to the ${trashName()}: ${errorMessage(error)}`, 'error')
  }
}

export function entryMenu(entry: DirEntry | null): MenuEntry[] {
  const root = workspace.root
  if (!entry) {
    if (!root) return []
    return [
      { label: '新建文件…', run: () => void createEntry(root, 'file') },
      { label: '新建文件夹…', run: () => void createEntry(root, 'folder') },
      'separator',
      { label: '刷新', run: () => void workspace.refresh() },
      { label: (app.isMac ? '在访达中显示' : '在文件资源管理器中显示'), run: () => void call('shell:reveal', root) }
    ]
  }
  const common: MenuEntry[] = [
    'separator',
    { label: '重命名…', hint: 'F2', run: () => void renameEntry(entry) },
    { label: '移动到…', run: () => pickMoveTarget(entry) },
    { label: (app.isMac ? '移到废纸篓' : '移到回收站'), hint: 'Del', danger: true, run: () => void trashEntry(entry) },
    'separator',
    { label: (app.isMac ? '在访达中显示' : '在文件资源管理器中显示'), run: () => void call('shell:reveal', entry.path) },
    { label: '复制路径', run: () => void copyPath(entry.path) }
  ]
  if (entry.kind === 'dir') {
    return [
      { label: '新建文件…', run: () => void createEntry(entry.path, 'file') },
      { label: '新建文件夹…', run: () => void createEntry(entry.path, 'folder') },
      { label: '选择文件夹图标…', run: () => { ui.folderIconTarget = entry.path } },
      ...common
    ]
  }
  const versions: MenuEntry[] = canCompareWithActive(entry.path)
    ? [{ label: `与当前文件比较 · ${tabs.active?.title}`, run: () => void compareFileWithActive(entry.path) }]
    : []
  return [
    { label: '打开', run: () => void tabs.openPath(entry.path) },
    ...(isMarkdownPath(entry.path) ? [{ label: '在新窗口打开', run: () => void openMarkdownWindow(entry.path) }] : []),
    {
      label: workspace.isStarred(entry.path) ? '取消星标' : '添加星标',
      run: () => workspace.toggleStar(entry.path)
    },
    ...versions,
    ...readingStatusMenu(entry.path),
    ...common
  ]
}

// ── Images in notes ─────────────────────────────────────────────────────────

const IMAGE_EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/bmp': 'bmp', 'image/svg+xml': 'svg', 'image/avif': 'avif' }

/** `image-20261120-153012.png` for a pasted picture without a file name. */
function pastedImageName(file: File): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
  return `image-${stamp}.${IMAGE_EXT[file.type] ?? 'png'}`
}

/**
 * Puts images into the note in front, at `pos` (default: the cursor), each
 * on its own line. Pictures already inside the open folder are linked where
 * they are; others are copied into `assets/` next to the note (pasted
 * screenshots are saved there). Never overwrites.
 */
export async function insertImages(items: { file?: File; path: string | null }[], pos?: number): Promise<void> {
  const tab = tabs.active
  const view = tabs.view
  if (!tab?.markdown || !view || items.length === 0) return
  if (!tab.path) {
    ui.toast('先保存这篇笔记，再插入图片：图片会存进笔记旁边的 assets 文件夹。', 'info', 6000)
    return
  }
  const docDir = dirname(tab.path)
  const assets = joinPath(docDir, 'assets')
  const root = workspace.root
  const links: string[] = []
  try {
    for (const item of items) {
      let target: string
      if (item.path && root && isInside(item.path, root)) target = item.path
      else if (item.path) target = (await call('fs:import', [item.path], assets))[0]
      else if (item.file) target = await call('fs:save-image', assets, pastedImageName(item.file), new Uint8Array(await item.file.arrayBuffer()))
      else continue
      if (target) links.push(markdownLink(docDir, target))
    }
  } catch (error) {
    ui.toast(`没能插入图片：${errorMessage(error)}`, 'error')
  }
  if (!links.length || tabs.active !== tab || !tabs.view) return
  const v = tabs.view
  const at = Math.min(pos ?? v.state.selection.main.head, v.state.doc.length)
  const before = at > 0 && v.state.sliceDoc(at - 1, at) !== '\n' ? '\n' : ''
  // Always a line after the pictures, with the cursor on it: the pictures
  // then show without their Markdown, and typing goes on below them.
  const after = v.state.sliceDoc(at, at + 1) === '\n' ? '' : '\n'
  const insert = before + links.join('\n') + after
  v.dispatch({ changes: { from: at, insert }, selection: { anchor: at + before.length + links.join('\n').length + 1 }, scrollIntoView: true, userEvent: 'input.paste' })
  v.focus()
  if (root && isInside(assets, root)) void workspace.refresh([docDir, assets])
}

/** Format › 插入图片…: pick image files. */
export async function insertImageDialog(): Promise<void> {
  const tab = tabs.active
  if (!tab?.markdown) return
  const paths = await call('dialog:open-images', tab.path ? dirname(tab.path) : workspace.root).catch(() => [] as string[])
  if (paths.length) await insertImages(paths.map((path) => ({ path })))
}

/** True when (x, y) is over the Markdown note in front, in any mode. */
export function noteAt(x: number, y: number): boolean {
  const tab = tabs.active
  if (!tab?.markdown || !tabs.view) return false
  return document.elementsFromPoint(x, y).some((el) => el.closest?.('.cm-content') === tabs.view?.contentDOM)
}

/** Pictures among pasted or dropped files (by type, or by name for files from disk). */
export function imageFiles(files: Iterable<File>): File[] {
  return [...files].filter((f) => f.type.startsWith('image/') || IMAGE_FILE.test(f.name))
}

/**
 * Adding a picture is editing: reading mode switches to edit mode, so the
 * picture can be typed around (as a paste in reading mode would expect).
 */
async function insertAndEdit(files: File[], pos?: number): Promise<void> {
  const tab = tabs.active
  await insertImages(files.map((file) => ({ file, path: pathForFile(file) || null })), pos)
  if (tab && tab === tabs.active && tab.mode === 'reading') tabs.setMode(tab.id, 'edit')
}

/** Image files dropped onto the note: inserted where they were dropped. */
export async function dropImagesIntoNote(files: FileList, x: number, y: number): Promise<void> {
  const pos = tabs.view?.posAtCoords({ x, y }) ?? undefined
  await insertAndEdit([...files], pos)
}

/**
 * A screenshot pasted while reading: the editor can't take focus in reading
 * mode, so the paste reaches the window. Edit mode pastes in the editor.
 */
function onWindowPaste(event: ClipboardEvent): void {
  if (event.defaultPrevented || ui.imagePreviewOpen || ui.settingsOpen || tabs.active?.mode !== 'reading' || !tabs.view) return
  const target = event.target as HTMLElement | null
  if (target?.closest?.('input, textarea, [contenteditable="true"]')) return
  const files = imageFiles(event.clipboardData?.files ?? [])
  if (!files.length) return
  event.preventDefault()
  void insertAndEdit(files, tabs.view.state.selection.main.head)
}

/** The toolbar's format menu: every format and insert command. */
