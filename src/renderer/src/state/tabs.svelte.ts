/**
 * Open documents. One CodeMirror view is shared by all tabs; each tab keeps
 * its own EditorState (text, selection, undo history), swapped in on
 * activation, so nothing about one document can leak into another.
 *
 * Safety rules:
 * - every async result is checked against the tab id and path it started
 *   with before it is applied;
 * - a failed save keeps the buffer dirty; nothing on disk is assumed;
 * - only a confirmed "not found" marks a file as deleted, and its content
 *   stays in the tab;
 * - external changes reload silently only when there are no unsaved edits.
 */
import { availableHistory } from '../editor/history-step'
import { LanguageDescription } from '@codemirror/language'
import { languages } from '@codemirror/language-data'
import { EditorState, Text, type StateEffect } from '@codemirror/state'
import { EditorView, type KeyBinding, type ViewUpdate } from '@codemirror/view'
import { MAX_DRAFT_BYTES, type DraftContent } from '../../../shared/drafts'
import type { Eol, FsEvent, MarkdownTabTransfer, TextFile } from '../../../shared/ipc'
import { DOCUMENT_MODES, type DocumentMode } from '../../../shared/settings'
import {
  createEditorState,
  type EditorHooks,
  kindExtension,
  languageSlot,
  kindSlot,
  markdownExtension,
  modeExtension,
  previewSlot,
  transferableEditorFields
} from '../editor/setup'
import { call, errorMessage, isNotFound, send } from '../lib/api'
import { minimalChange } from '../lib/diff'
import { basename, dirname, isImagePath, isInside, isMarkdownPath, joinPath, rebase, samePath } from '../lib/paths'
import { noteTitle, noteTitleFromLines } from '../../../shared/notes'
import { extractHeadings, type Heading } from '../lib/outline'
import { clearReadingLines, readingLine, rememberReadingLine } from '../lib/reading-position'
import { documentWords } from '../lib/stats'
import { app } from './app.svelte'
import { ui } from './ui.svelte'
import { workspace } from './workspace.svelte'
import { setWikiDocument } from '../editor/wikilinks'

/** Data files the data viewer shows: CSV / TSV as a table, JSON as a tree. */
export type DataFormat = 'csv' | 'json'

export function dataFormatOf(path: string): DataFormat | null {
  if (/\.(csv|tsv)$/i.test(path)) return 'csv'
  if (/\.json$/i.test(path)) return 'json'
  return null
}

/** Plugin tabs: they show a web page or a PDF instead of a text document. */
export type ViewerInfo =
  | { type: 'web'; url: string; loading?: boolean }
  | { type: 'pdf'; path: string; page?: number }
  | { type: 'html'; path: string }
  | { type: 'data'; path: string; format: DataFormat }
  | { type: 'graph' }

export interface TabMeta {
  id: string
  path: string | null
  title: string
  dirty: boolean
  saving: boolean
  /** The file changed on disk while this tab had unsaved edits. */
  conflict: boolean
  /** The file was confirmed deleted; the tab keeps its content. */
  missing: boolean
  markdown: boolean
  language: string
  /** Edit (live preview), reading or source; Markdown documents only. */
  mode: DocumentMode
  eol: Eol
  /**
   * Set for plugin tabs. They keep `path: null`, so saving, autosave, file
   * watching and reloads never touch the PDF or page they show.
   */
  viewer?: ViewerInfo
}

interface TabDoc {
  state: EditorState
  savedDoc: Text
  outline?: { doc: Text; headings: Heading[] }
  mtimeMs: number | null
  bom: boolean
  scroll: StateEffect<unknown> | null
  resumeReadingOnFirstShow?: boolean
  saveChain: Promise<boolean>
  autosaveTimer: ReturnType<typeof setTimeout> | null
}

export interface EditorStats {
  line: number
  column: number
  words: number
  selectedWords: number
  selections: number
}

function normalizeEol(text: string): string {
  return text.replace(/\r\n?/g, '\n')
}

const NOTE_AUTOSAVE_MS = 600

class TabsStore {
  list = $state<TabMeta[]>([])
  /** Invalidate open-buffer search independently of save/dirty transitions. */
  searchRevision = $state(0)
  activeId = $state<string | null>(null)
  stats = $state<EditorStats>({ line: 1, column: 1, words: 0, selectedWords: 0, selections: 1 })
  active: TabMeta | null = $derived(this.list.find((tab) => tab.id === this.activeId) ?? null)
  /** Headings of the active Markdown document, for the outline panel. */
  headings = $state.raw<Heading[]>([])
  /** First line visible at the top of the editor. */
  topLine = $state(1)
  /** Undo / redo steps available in the active document, for the toolbar. */
  history = $state({ undo: 0, redo: 0 })

  private docs = new Map<string, TabDoc>()
  private editor: EditorView | null = null
  private hooks: EditorHooks = {
    onUpdate: (update) => this.onViewUpdate(update),
    onOpenLink: () => undefined,
    onCommand: () => undefined,
    onImages: () => undefined,
    keymap: []
  }
  private nextId = 1
  private untitledCount = 0
  private closedFiles: { path: string; asText: boolean }[] = []
  private pendingOpens = new Map<string, Promise<string | null>>()
  private movingTabs = new Set<string>()
  private readingTimer: ReturnType<typeof setTimeout> | null = null
  private scrolledTab: string | null = null
  private statsTimer: ReturnType<typeof setTimeout> | null = null
  private applyingExternal = false
  private watchTimer: ReturnType<typeof setTimeout> | null = null
  private outlineTimer: ReturnType<typeof setTimeout> | null = null

  // Throttle rather than debounce: continuous typing still reaches disk. Keys are
  // per renderer document, not paths (two windows may edit the same file).
  private draftKeys = new Map<string, string>()
  private draftTimers = new Map<string, ReturnType<typeof setTimeout>>()
  // A recovery origin is only a label, never a save target.
  private recovered = new Map<string, Pick<DraftContent, 'sourcePath' | 'title'>>()
  private warnedDraft = new Map<string, string>()

  private draftKey(id: string): string {
    const existing = this.draftKeys.get(id)
    if (existing) return existing
    const key = crypto.randomUUID()
    this.draftKeys.set(id, key)
    return key
  }

  private cancelDraftTimer(id: string): void {
    clearTimeout(this.draftTimers.get(id))
    this.draftTimers.delete(id)
  }

  private changedDraft(id: string): void {
    if (this.draftTimers.has(id)) return
    this.draftTimers.set(id, setTimeout(() => { void this.checkpointDraft(id) }, 450))
  }

  private async checkpointDraft(id: string): Promise<boolean> {
    this.cancelDraftTimer(id)
    const tab = this.meta(id), doc = this.docs.get(id), state = this.stateOf(id)
    if (!tab || !doc || !state || tab.viewer) return true
    try {
      if (!tab.dirty) {
        const key = this.draftKeys.get(id)
        if (key) await call('drafts:clear', key)
      } else if (app.settings.draftRecovery) {
        if (state.doc.length > MAX_DRAFT_BYTES) throw new Error('草稿超过 4 MiB，未更新恢复副本。')
        await call('drafts:put', this.draftKey(id), {
          title: (this.recovered.get(id)?.title ?? tab.title).slice(0, 1024), sourcePath: tab.path ?? this.recovered.get(id)?.sourcePath ?? null, text: state.doc.toString(),
          markdown: tab.markdown, eol: tab.eol, bom: doc.bom
        })
      }
      this.warnedDraft.delete(id)
      return true
    } catch (error) {
      const message = errorMessage(error)
      if (this.warnedDraft.get(id) !== message) ui.toast('恢复副本未能更新：' + message, 'warning')
      this.warnedDraft.set(id, message)
      return false
    }
  }

  /** A deliberate close or discard removes only this window's journal. */
  async clearWindowDrafts(): Promise<void> {
    for (const id of this.draftTimers.keys()) this.cancelDraftTimer(id)
    await call('drafts:clear-window')
  }

  async checkpointDirtyWindow(): Promise<void> {
    await Promise.all(this.list.filter(t => t.dirty).map(t => this.checkpointDraft(t.id)))
  }

  /** Adopt an old snapshot before showing it in an unbound new tab. */
  async restoreDraft(key: string, value: DraftContent): Promise<void> {
    const id = 't' + this.nextId++
    const targetKey = this.draftKey(id)
    const state = createEditorState(value.text, { markdown: value.markdown, mode: 'edit' }, this.hooks)
    try { await call('drafts:adopt', key, targetKey) }
    catch (error) { this.draftKeys.delete(id); throw error }
    this.recovered.set(id, { sourcePath: value.sourcePath, title: value.title })
    this.insertTab({ id, path: null, title: ('恢复-' + value.title.replace(/[\\/:*?"<>|]/g, '_')).slice(0, 120),
      dirty: true, saving: false, missing: false, conflict: false, markdown: value.markdown,
      language: value.markdown ? 'Markdown' : 'Plain Text', mode: 'edit', eol: value.eol
    }, { state, savedDoc: Text.empty, mtimeMs: null, bom: value.bom, scroll: null,
      saveChain: Promise.resolve(true), autosaveTimer: null })
    this.activate(id)
  }

  /** Must run before the first tab is created. */
  configure(options: {
    keymap: readonly KeyBinding[]
    onOpenLink: (target: string, external: boolean) => void
    onCommand: (id: string) => void
    onImages: (files: File[], pos: number) => void
  }): void {
    this.hooks.keymap = options.keymap
    this.hooks.onOpenLink = options.onOpenLink
    this.hooks.onCommand = options.onCommand
    this.hooks.onImages = options.onImages
    setWikiDocument(() => this.active?.path ?? null)
  }

  get view(): EditorView | null {
    return this.editor
  }

  attachView(view: EditorView): void {
    this.editor = view
    view.scrollDOM.addEventListener('scroll', this.onReadingScroll, { passive: true })
    const doc = this.activeId ? this.docs.get(this.activeId) : undefined
    if (doc) this.showDoc(doc, true)
  }

  detachView(): void {
    this.stash()
    this.editor?.scrollDOM.removeEventListener('scroll', this.onReadingScroll)
    this.editor = null
  }

  meta(id: string): TabMeta | undefined {
    return this.list.find((tab) => tab.id === id)
  }

  findByPath(path: string): TabMeta | undefined {
    return this.list.find((tab) => samePath(tab.path, path))
  }

  /** The live state: the view's for the active tab, the stored one otherwise. */
  stateOf(id: string): EditorState | null {
    if (id === this.activeId && this.editor) return this.editor.state
    return this.docs.get(id)?.state ?? null
  }

  textOf(id: string): string | null {
    return this.stateOf(id)?.doc.toString() ?? null
  }

  private onReadingScroll = (): void => {
    if (!app.settings.rememberReadingPosition || !this.activeId) return
    const tab = this.meta(this.activeId)
    if (!tab?.path || !tab.markdown || tab.mode !== 'reading' || tab.dirty || tab.viewer) return
    this.scrolledTab = tab.id
    // Throttle rather than rewrite metadata on every animation frame.
    if (!this.readingTimer) this.readingTimer = setTimeout(() => this.flushReadingPosition(), 550)
  }

  flushReadingPosition(): void {
    if (this.readingTimer) clearTimeout(this.readingTimer)
    this.readingTimer = null
    const id = this.scrolledTab
    this.scrolledTab = null
    if (!app.settings.rememberReadingPosition || !id || id !== this.activeId) return
    const view = this.editor, tab = this.meta(id), doc = this.docs.get(id)
    if (!view || !tab?.path || !tab.markdown || tab.mode !== 'reading' || tab.dirty ||
        tab.conflict || tab.missing || tab.viewer || !doc || doc.mtimeMs === null ||
        view.state.doc !== doc.savedDoc || view.scrollDOM.clientHeight === 0) return
    const text = view.state.doc
    const block = view.lineBlockAtHeight(Math.max(0, view.scrollDOM.scrollTop - view.documentPadding.top + 1))
    const line = text.lineAt(Math.min(block.from, text.length)).number
    rememberReadingLine(tab.path, { mtimeMs: doc.mtimeMs, length: text.length, lines: text.lines }, line)
  }

  clearReadingPositions(): void {
    this.scrolledTab = null
    if (this.readingTimer) clearTimeout(this.readingTimer)
    this.readingTimer = null
    for (const doc of this.docs.values()) delete doc.resumeReadingOnFirstShow
    clearReadingLines()
  }

  private stash(): void {
    this.flushReadingPosition()
    if (!this.editor || !this.activeId) return
    const doc = this.docs.get(this.activeId)
    if (!doc) return
    doc.state = this.editor.state
    doc.scroll = this.editor.scrollSnapshot()
  }

  private showDoc(doc: TabDoc, focus: boolean): void {
    const view = this.editor
    if (!view) return
    view.setState(doc.state)
    this.syncHistory(doc.state)
    if (doc.scroll) view.dispatch({ effects: doc.scroll })
    else if (doc.resumeReadingOnFirstShow && app.settings.rememberReadingPosition && this.active?.path &&
             this.active.mode === 'reading' && doc.mtimeMs !== null && doc.state.doc === doc.savedDoc) {
      // Check the actual version on first display (a background tab might
      // already have reloaded). No delayed jump may override heading/search links.
      const text = doc.state.doc
      const line = readingLine(this.active.path, { mtimeMs: doc.mtimeMs, length: text.length, lines: text.lines })
      if (line) view.dispatch({ effects: EditorView.scrollIntoView(text.line(line).from, { y: 'start', yMargin: 0 }) })
    }
    delete doc.resumeReadingOnFirstShow
    if (focus) {
      const id = this.activeId
      requestAnimationFrame(() => {
        // A switch queues focus after layout; a subsequent command or tab can
        // already own that focus (e.g. the excerpt picker).
        if (this.editor !== view || this.activeId !== id || ui.picker || ui.menu ||
            ui.prompt || ui.alertRequest || ui.settingsOpen || ui.formatPanel ||
            ui.compare || ui.exportTabId || ui.folderIconTarget) return
        view.focus()
      })
    }
  }

  /** Cell edits reach the document on blur, before a command uses its text. */
  commitCellEdit(id = this.activeId): void {
    if (id !== this.activeId || !this.editor) return
    const input = this.editor.contentDOM.ownerDocument.activeElement
    if (input instanceof HTMLTextAreaElement && input.classList.contains('cm-lp-table-input') &&
      this.editor.contentDOM.contains(input)) input.blur()
  }

  activate(id: string | null, focus = true): void {
    if (id === this.activeId) {
      if (focus) this.editor?.focus()
      return
    }
    this.commitCellEdit()
    this.stash()
    if (this.activeId) void this.flushNoteAutosave(this.meta(this.activeId))
    this.activeId = id
    const doc = id ? this.docs.get(id) : undefined
    // Plugin tabs keep focus for their own view, not the hidden editor.
    const viewer = id ? this.meta(id)?.viewer : undefined
    if (viewer) this.editor?.contentDOM.blur()
    if (doc) this.showDoc(doc, focus && !viewer)
    else {
      this.editor?.setState(EditorState.create())
      this.syncHistory(null)
    }
    this.updateStats()
    this.refreshOutline(0)
  }

  cycle(step: 1 | -1): void {
    if (this.list.length < 2) return
    const index = this.list.findIndex((tab) => tab.id === this.activeId)
    const next = this.list[(index + step + this.list.length) % this.list.length]
    this.activate(next.id)
  }

  private insertTab(meta: TabMeta, doc: TabDoc, before?: string | null): void {
    this.docs.set(meta.id, doc)
    if (before !== undefined) {
      const index = this.list.findIndex((tab) => tab.id === before)
      this.list.splice(index < 0 ? this.list.length : index, 0, meta)
      return
    }
    const activeIndex = this.list.findIndex((tab) => tab.id === this.activeId)
    if (activeIndex === -1) this.list.push(meta)
    else this.list.splice(activeIndex + 1, 0, meta)
  }

  reorder(id: string, before: string | null): void {
    const from = this.list.findIndex((tab) => tab.id === id)
    if (from < 0 || id === before) return
    const [tab] = this.list.splice(from, 1)
    const index = this.list.findIndex((item) => item.id === before)
    this.list.splice(index < 0 ? this.list.length : index, 0, tab)
  }

  async transferToWindow(id: string, token: string): Promise<void> {
    if (this.movingTabs.has(id)) {
      await call('tab:transfer', token, null)
      return
    }
    this.movingTabs.add(id)
    // An autosave during the move would change the file's mtime and leave the
    // tab in both windows; the receiver autosaves the moved text instead.
    this.cancelAutosave(id)
    try {
      this.commitCellEdit(id)
      await this.docs.get(id)?.saveChain
      const tab = this.meta(id)
      const doc = this.docs.get(id)
      const state = this.stateOf(id)
      if (!tab?.markdown || !doc || !state) {
        await call('tab:transfer', token, null)
        return
      }
      const snapshot: MarkdownTabTransfer = {
        recovered: this.recovered.get(id),
        path: tab.path, title: tab.title, mode: tab.mode, eol: tab.eol,
        editor: state.toJSON(transferableEditorFields),
        savedText: doc.savedDoc.toString(), mtimeMs: doc.mtimeMs, bom: doc.bom,
        missing: tab.missing, conflict: tab.conflict
      }
      if (!(await call('tab:transfer', token, snapshot))) {
        ui.toast('标签页没有移出，目标窗口可能已打开同一文件。', 'info')
        return
      }
      if (this.stateOf(id)?.doc !== state.doc || tab.path !== snapshot.path || doc.mtimeMs !== snapshot.mtimeMs) {
        ui.toast('移动期间文档发生了变化，原窗口已保留这份内容。', 'warning')
        return
      }
      this.remove(id, false)
      if (this.list.length === 0) send('tab:window-empty', undefined)
    } catch (error) {
      ui.toast('无法移动标签页：' + errorMessage(error), 'error')
    } finally {
      this.movingTabs.delete(id)
      if (this.meta(id)?.dirty) this.scheduleAutosave(id)
    }
  }

  private cancelAutosave(id: string): void {
    const doc = this.docs.get(id)
    if (doc?.autosaveTimer) clearTimeout(doc.autosaveTimer)
    if (doc) doc.autosaveTimer = null
  }

  async receiveTransfer(snapshot: MarkdownTabTransfer, before: string | null): Promise<boolean> {
    if (snapshot.path && this.findByPath(snapshot.path)) return false
    const id = 't' + this.nextId++
    const state = createEditorState('', { markdown: true, mode: snapshot.mode }, this.hooks, snapshot.editor)
    const savedDoc = Text.of(snapshot.savedText.split('\n'))
    if (snapshot.recovered) this.recovered.set(id, snapshot.recovered)
    const dirty = this.recovered.has(id) || snapshot.missing || !state.doc.eq(savedDoc)
    this.insertTab({
      id, path: snapshot.path, title: snapshot.title, mode: snapshot.mode, eol: snapshot.eol,
      missing: snapshot.missing, conflict: snapshot.conflict, markdown: true,
      language: 'Markdown', dirty, saving: false
    }, {
      state, savedDoc, mtimeMs: snapshot.mtimeMs, bom: snapshot.bom,
      scroll: EditorView.scrollIntoView(state.selection.main.head),
      saveChain: Promise.resolve(true), autosaveTimer: null
    }, before)
    this.activate(id)
    this.syncWatchedFiles()
    if (dirty) {
      // Confirm receipt only once this window owns a durable copy.
      if (!(await this.checkpointDraft(id))) { this.remove(id, false); return false }
      this.scheduleAutosave(id)
    }
    return true
  }

  newUntitled(seed?: { title: string; text: string; selection: { anchor: number; head: number } }): string {
    const id = `t${this.nextId++}`
    // New notes always start editable; opened files use defaultMode.
    const mode: DocumentMode = 'edit'
    const initial = createEditorState(seed?.text ?? '', { markdown: true, mode }, this.hooks)
    const state = seed ? initial.update({ selection: seed.selection }).state : initial
    let title: string
    if (seed) {
      title = seed.title
      const names = new Set(this.list.map(t => t.title.replace(/[.]md$/i, '')))
      for (let n = 2; names.has(title); n++) title = seed.title + ' (' + n + ')'
    } else title = `Untitled-${++this.untitledCount}`
    this.insertTab(
      {
        id,
        path: null,
        title,
        dirty: Boolean(seed?.text),
        saving: false,
        conflict: false,
        missing: false,
        markdown: true,
        mode,
        language: 'Markdown',
        eol: '\n'
      },
      { state, savedDoc: seed ? Text.empty : state.doc, mtimeMs: null, bom: false, scroll: null, saveChain: Promise.resolve(true), autosaveTimer: null }
    )
    this.activate(id)
    if (seed) this.changedDraft(id)
    return id
  }

  // ── Plugin tabs ──────────────────────────────────────────────────────────

  private insertViewer(title: string, language: string, viewer: ViewerInfo, activate: boolean): string {
    const id = `t${this.nextId++}`
    const state = EditorState.create()
    this.insertTab(
      {
        id,
        path: null,
        title,
        dirty: false,
        saving: false,
        conflict: false,
        missing: false,
        markdown: false,
        language,
        mode: 'reading',
        eol: '\n',
        viewer
      },
      { state, savedDoc: state.doc, mtimeMs: null, bom: false, scroll: null, saveChain: Promise.resolve(true), autosaveTimer: null }
    )
    if (activate) this.activate(id)
    return id
  }

  /** A web page in a new tab (or the tab already showing it). */
  openWeb(url: string): string {
    const existing = this.list.find((tab) => tab.viewer?.type === 'web' && tab.viewer.url === url)
    if (existing) {
      this.activate(existing.id)
      return existing.id
    }
    let title = url
    try {
      title = new URL(url).hostname || url
    } catch {
      // Keep the raw text.
    }
    return this.insertViewer(title, '网页', { type: 'web', url, loading: true }, true)
  }

  findPdf(path: string): TabMeta | undefined {
    return this.list.find((tab) => tab.viewer?.type === 'pdf' && samePath(tab.viewer.path, path))
  }

  /** A PDF in a tab; `page` jumps there (also in an already open tab). */
  openPdf(path: string, options: { page?: number; activate?: boolean } = {}): string | null {
    if (!app.settings.pluginPdf) {
      ui.toast('要在应用内打开 PDF，请先在 设置 › 插件 中启用「PDF 阅读器」。', 'info')
      return null
    }
    const activate = options.activate !== false
    const existing = this.findPdf(path)
    if (existing) {
      if (options.page && existing.viewer?.type === 'pdf') existing.viewer = { ...existing.viewer, page: options.page }
      if (activate) this.activate(existing.id)
      return existing.id
    }
    return this.insertViewer(basename(path), 'PDF', { type: 'pdf', path, page: options.page }, activate)
  }

  findHtml(path: string): TabMeta | undefined {
    return this.list.find((tab) => tab.viewer?.type === 'html' && samePath(tab.viewer.path, path))
  }

  /** An .html file shown as a page (HTML viewer plugin). */
  openHtml(path: string, options: { activate?: boolean } = {}): string {
    const activate = options.activate !== false
    const existing = this.findHtml(path)
    if (existing) {
      if (activate) this.activate(existing.id)
      return existing.id
    }
    return this.insertViewer(basename(path), 'HTML', { type: 'html', path }, activate)
  }

  findData(path: string): TabMeta | undefined {
    return this.list.find((tab) => tab.viewer?.type === 'data' && samePath(tab.viewer.path, path))
  }

  /** A .csv / .tsv / .json file shown as a table or tree (data viewer plugin). */
  openData(path: string, format: DataFormat, options: { activate?: boolean } = {}): string {
    const activate = options.activate !== false
    const existing = this.findData(path)
    if (existing) {
      if (activate) this.activate(existing.id)
      return existing.id
    }
    return this.insertViewer(basename(path), format === 'csv' ? 'CSV' : 'JSON', { type: 'data', path, format }, activate)
  }

  /** Any tab showing this file: as text, or in the PDF, HTML or data viewer. */
  findFileTab(path: string): TabMeta | undefined {
    return this.findByPath(path) ?? this.findPdf(path) ?? this.findHtml(path) ?? this.findData(path)
  }

  /** The graph view (one per window). */
  openGraph(): string | null {
    if (!app.settings.pluginGraph) {
      ui.toast('请先在 设置 › 插件 中启用「关系图谱」。', 'info')
      return null
    }
    const existing = this.list.find((tab) => tab.viewer?.type === 'graph')
    if (existing) {
      this.activate(existing.id)
      return existing.id
    }
    return this.insertViewer('关系图谱', '图谱', { type: 'graph' }, true)
  }

  /** The file a tab shows: a document's path or a PDF/HTML viewer's file. */
  fileOf(tab: TabMeta | null | undefined): string | null {
    if (!tab) return null
    if (tab.path) return tab.path
    return tab.viewer && 'path' in tab.viewer ? tab.viewer.path : null
  }

  /** Updates what a plugin tab shows (page title, current URL…). */
  updateViewer(id: string, patch: { title?: string; url?: string; loading?: boolean; page?: number }): void {
    const tab = this.meta(id)
    if (!tab?.viewer) return
    if (patch.title !== undefined && patch.title.trim()) tab.title = patch.title.trim()
    if (tab.viewer.type === 'web') {
      tab.viewer = {
        ...tab.viewer,
        ...(patch.url !== undefined ? { url: patch.url } : {}),
        ...(patch.loading !== undefined ? { loading: patch.loading } : {})
      }
    } else if (tab.viewer.type === 'pdf' && patch.page !== undefined) {
      tab.viewer = { ...tab.viewer, page: patch.page }
    }
  }

  /** Opens (or focuses) a file. Concurrent opens of one path share one read. */
  openPath(path: string, options: { activate?: boolean; quiet?: boolean; asText?: boolean } = {}): Promise<string | null> {
    if (!options.asText) {
      if (/\.pdf$/i.test(path)) return Promise.resolve(this.openPdf(path, options))
      // Pictures go to the system's image viewer; they are not text.
      if (isImagePath(path)) {
        call('shell:open-image', path).catch((error) => ui.toast(`无法打开 ${basename(path)}：${errorMessage(error)}`, 'error'))
        return Promise.resolve(null)
      }
      // With the HTML viewer off, .html files open as text, as before.
      if (/\.html?$/i.test(path) && app.settings.pluginHtml) return Promise.resolve(this.openHtml(path, options))
      // With the data viewer off, .csv / .json open as text, as before.
      const format = dataFormatOf(path)
      if (format && app.settings.pluginData) return Promise.resolve(this.openData(path, format, options))
    }
    const activate = options.activate !== false
    const existing = this.findByPath(path)
    if (existing) {
      if (activate) this.activate(existing.id)
      return Promise.resolve(existing.id)
    }
    const key = path.toLowerCase()
    const pending = this.pendingOpens.get(key)
    if (pending) return pending
    const promise = (async () => {
      try {
        const file = await call('fs:read', path)
        const raced = this.findByPath(file.path)
        const id = raced ? raced.id : this.createTab(file)
        if (activate) this.activate(id)
        return id
      } catch (error) {
        if (!(options.quiet && isNotFound(error))) {
          ui.toast(`无法打开 ${basename(path)}：${errorMessage(error)}`, 'error')
        }
        return null
      } finally {
        this.pendingOpens.delete(key)
      }
    })()
    this.pendingOpens.set(key, promise)
    return promise
  }

  private createTab(file: TextFile): string {
    const id = `t${this.nextId++}`
    const markdown = isMarkdownPath(file.path)
    const mode = app.settings.defaultMode
    const state = createEditorState(file.text, { markdown, mode }, this.hooks)
    this.insertTab(
      {
        id,
        path: file.path,
        title: this.titleFor(file.path, file.text),
        dirty: false,
        saving: false,
        conflict: false,
        missing: false,
        markdown,
        language: markdown ? 'Markdown' : 'Plain Text',
        mode,
        eol: file.eol
      },
      {
        state,
        savedDoc: state.doc,
        mtimeMs: file.mtimeMs,
        bom: file.bom,
        scroll: null,
        resumeReadingOnFirstShow: markdown && mode === 'reading' && app.settings.rememberReadingPosition,
        saveChain: Promise.resolve(true),
        autosaveTimer: null
      }
    )
    if (!markdown) void this.loadLanguage(id, file.path)
    this.syncWatchedFiles()
    return id
  }

  private async loadLanguage(id: string, path: string): Promise<void> {
    const description = LanguageDescription.matchFilename(languages, basename(path))
    if (!description) return
    try {
      const support = await description.load()
      const tab = this.meta(id)
      if (!tab || !samePath(tab.path, path)) return
      tab.language = description.name
      this.applyEffects(id, [languageSlot.reconfigure(support)])
    } catch {
      // Highlighting is optional; the file stays editable as plain text.
    }
  }

  private applyEffects(id: string, effects: StateEffect<unknown>[]): void {
    if (id === this.activeId && this.editor) {
      this.editor.dispatch({ effects })
      return
    }
    const doc = this.docs.get(id)
    if (doc) doc.state = doc.state.update({ effects }).state
  }

  private setKind(id: string, markdown: boolean, path: string | null): void {
    const tab = this.meta(id)
    if (!tab || tab.markdown === markdown) return
    tab.markdown = markdown
    tab.language = markdown ? 'Markdown' : 'Plain Text'
    this.applyEffects(id, [
      languageSlot.reconfigure(markdown ? markdownExtension() : []),
      previewSlot.reconfigure(modeExtension(this.hooks, markdown, tab.mode)),
      kindSlot.reconfigure(kindExtension(markdown, tab.mode))
    ])
    if (!markdown && path) void this.loadLanguage(id, path)
  }

  /** Switches a Markdown tab between edit, reading and source modes. */
  setMode(id: string, mode: DocumentMode): void {
    const tab = this.meta(id)
    if (!tab || !tab.markdown || tab.mode === mode) return
    this.commitCellEdit(id)
    if (id === this.activeId) this.flushReadingPosition()
    tab.mode = mode
    this.applyEffects(id, [
      previewSlot.reconfigure(modeExtension(this.hooks, true, mode)),
      kindSlot.reconfigure(kindExtension(true, mode))
    ])
    if (id === this.activeId) this.editor?.focus()
  }

  /** Steps through edit -> reading -> source (or backwards). */
  cycleMode(id: string, step: 1 | -1): void {
    const tab = this.meta(id)
    if (!tab?.markdown) return
    const index = DOCUMENT_MODES.indexOf(tab.mode)
    this.setMode(id, DOCUMENT_MODES[(index + step + DOCUMENT_MODES.length) % DOCUMENT_MODES.length])
  }

  private syncHistory(state: EditorState | null): void {
    const { undo, redo } = state ? availableHistory(state) : { undo: 0, redo: 0 }
    if (undo !== this.history.undo || redo !== this.history.redo) this.history = { undo, redo }
  }

  private onViewUpdate(update: ViewUpdate): void {
    if (update.transactions.length) this.syncHistory(update.state)
    const id = this.activeId
    if (!id) return
    if (update.docChanged && !this.applyingExternal) {
      const tab = this.meta(id)
      const doc = this.docs.get(id)
      if (tab && doc) {
        const dirty = this.recovered.has(id) || tab.missing || !update.state.doc.eq(doc.savedDoc)
        if (tab.dirty !== dirty) tab.dirty = dirty
        this.changedDraft(id)
        if (dirty) this.scheduleAutosave(id)
        // A note's tab is named after its first line, as it is typed.
        if (this.isNote(tab.path)) {
          const title = noteTitleFromLines(update.state.doc.iterLines())
          if (tab.title !== title) tab.title = title
        }
      }
    }
    if (update.docChanged || update.selectionSet) this.scheduleStats()
    if (update.docChanged) { this.searchRevision++; this.refreshOutline(250) }
  }

  /** Current buffer, not disk. Shared by the debounced outline and immediate heading picker. */
  headingsFor(id: string): Heading[] {
    const buffer = this.meta(id)?.markdown ? this.docs.get(id) : undefined
    const doc = this.stateOf(id)?.doc
    if (!buffer || !doc) return []
    if (buffer.outline?.doc !== doc) buffer.outline = { doc, headings: extractHeadings(doc.toString()) }
    return buffer.outline.headings
  }

  private refreshOutline(delay: number): void {
    if (this.outlineTimer) clearTimeout(this.outlineTimer)
    this.outlineTimer = setTimeout(() => {
      this.outlineTimer = null
      this.headings = this.activeId ? this.headingsFor(this.activeId) : []
      this.updateTopLine()
    }, delay)
  }

  /** Called on scroll; tracks the first visible line for the outline. */
  updateTopLine(): void {
    const view = this.editor
    if (!view || !this.activeId) return
    const block = view.lineBlockAtHeight(view.scrollDOM.scrollTop + 8)
    const line = view.state.doc.lineAt(Math.min(block.from, view.state.doc.length)).number
    if (line !== this.topLine) this.topLine = line
  }

  /** Scrolls the active document so `from` sits near the top. */
  revealOffset(from: number): void {
    const view = this.editor
    if (!view) return
    const pos = Math.min(from, view.state.doc.length)
    view.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: 'start', yMargin: 16 }) })
    view.focus()
  }

  private scheduleStats(): void {
    if (this.statsTimer) clearTimeout(this.statsTimer)
    this.statsTimer = setTimeout(() => this.updateStats(), 120)
  }

  private updateStats(): void {
    if (this.statsTimer) clearTimeout(this.statsTimer)
    this.statsTimer = null
    const state = this.activeId && this.editor ? this.editor.state : null
    if (!state) return
    const main = state.selection.main
    const line = state.doc.lineAt(main.head)
    this.stats = {
      line: line.number,
      column: main.head - line.from + 1,
      words: documentWords(state.doc),
      selectedWords: documentWords(state.doc, main.from, main.to),
      selections: state.selection.ranges.length
    }
  }

  /** A file in the notes folder (see state/notes). */
  isNote(path: string | null): boolean {
    return Boolean(path && app.notesDir && samePath(dirname(path), app.notesDir))
  }

  private titleFor(path: string, text: string | Text): string {
    if (!this.isNote(path)) return basename(path)
    return typeof text === 'string' ? noteTitle(text) : noteTitleFromLines(text.iterLines())
  }

  private scheduleAutosave(id: string): void {
    const doc = this.docs.get(id)
    const tab = this.meta(id)
    if (!doc || !tab?.path || this.movingTabs.has(id)) return
    const note = this.isNote(tab.path)
    if (!note && !app.settings.autoSave) return
    if (doc.autosaveTimer) {
      // Continued typing must not postpone a note's next save.
      if (note) return
      clearTimeout(doc.autosaveTimer)
    }
    doc.autosaveTimer = setTimeout(() => {
      doc.autosaveTimer = null
      void this.save(id, { auto: true })
    }, note ? NOTE_AUTOSAVE_MS : app.settings.autoSaveDelayMs)
  }

  private flushNoteAutosave(tab: TabMeta | undefined): Promise<boolean> | undefined {
    if (!tab?.dirty || !this.isNote(tab.path)) return
    this.cancelAutosave(tab.id)
    return this.save(tab.id, { auto: true })
  }

  async flushNoteAutosaves(): Promise<void> {
    await Promise.all(this.list.map((tab) => this.flushNoteAutosave(tab)))
  }

  /** Saves are serialized per tab, so an autosave never races a manual save. */
  save(id: string, options: { saveAs?: boolean; auto?: boolean } = {}): Promise<boolean> {
    const doc = this.docs.get(id)
    if (!doc) return Promise.resolve(false)
    // Plugin tabs have nothing to save; never write over a PDF.
    if (this.meta(id)?.viewer) return Promise.resolve(true)
    if (!options.auto) this.commitCellEdit(id)
    const run = doc.saveChain.then(
      () => this.performSave(id, options),
      () => this.performSave(id, options)
    )
    doc.saveChain = run
    return run
  }

  async saveAll(): Promise<boolean> {
    this.commitCellEdit()
    let ok = true
    for (const tab of [...this.list]) {
      if (tab.dirty) ok = (await this.save(tab.id)) && ok
    }
    return ok
  }

  private async performSave(id: string, { saveAs = false, auto = false }): Promise<boolean> {
    const tab = this.meta(id)
    const doc = this.docs.get(id)
    if (!tab || !doc) return false
    if (auto && (!tab.dirty || tab.conflict || tab.missing || this.movingTabs.has(id))) return !tab.dirty
    let path = tab.path
    if (!path || saveAs) {
      if (auto) return false
      const ext = tab.markdown ? '.md' : '.txt'
      const name = this.recovered.has(id) && /[.][^./]+$/.test(tab.title) ? tab.title : tab.title + ext
      const suggestion = path ?? (workspace.root ? joinPath(workspace.root, name) : name)
      const chosen = await call('dialog:save-file', suggestion).catch(() => null)
      if (!chosen) return false
      const other = this.findByPath(chosen)
      if (other && other.id !== id) {
        ui.toast(`${basename(chosen)} is already open in another tab.`, 'warning')
        return false
      }
      path = chosen
    }
    const state = this.stateOf(id)
    if (!state) return false
    const snapshot = state.doc
    const newTarget = !samePath(path, tab.path)
    tab.saving = true
    try {
      const request = {
        path,
        text: snapshot.toString(),
        eol: tab.eol,
        bom: doc.bom,
        // The OS dialog already confirmed replacing an existing file.
        expectedMtimeMs: newTarget ? null : doc.mtimeMs,
        overwrite: newTarget
      }
      let result = await call('fs:write', request)
      if (result.status === 'conflict') {
        if (!(await this.confirmConflict(id, path, auto))) return false
        result = await call('fs:write', { ...request, overwrite: true })
      }
      if (result.status !== 'saved') return false
      const live = this.docs.get(id)
      const liveTab = this.meta(id)
      if (!live || !liveTab) return true // Closed meanwhile; the file is saved.
      // Local version history (the text this save replaced is kept too).
      const before = newTarget ? null : live.savedDoc.toString()
      void call('history:record', path, before, request.text).catch(() => undefined)
      live.savedDoc = snapshot
      live.mtimeMs = result.mtimeMs
      liveTab.missing = false
      liveTab.conflict = false
      if (newTarget) {
        this.recovered.delete(id)
        liveTab.path = path
        liveTab.title = this.titleFor(path, this.stateOf(id)?.doc ?? snapshot)
        this.setKind(id, isMarkdownPath(path), path)
        this.syncWatchedFiles()
      }
      const current = this.stateOf(id)
      liveTab.dirty = current ? !current.doc.eq(snapshot) : false
      await this.checkpointDraft(id)
      return true
    } catch (error) {
      ui.toast(`Couldn't save ${tab.title}: ${errorMessage(error)}`, 'error')
      return false
    } finally {
      const current = this.meta(id)
      if (current) current.saving = false
    }
  }

  /**
   * The file's mtime changed since we read it. If its content still matches
   * what we last saved, nothing was really edited and we proceed silently.
   */
  private async confirmConflict(id: string, path: string, auto: boolean): Promise<boolean> {
    const doc = this.docs.get(id)
    const tab = this.meta(id)
    if (!doc || !tab) return false
    try {
      const disk = await call('fs:read', path)
      if (normalizeEol(disk.text) === doc.savedDoc.toString()) return true
    } catch (error) {
      if (isNotFound(error)) return true
    }
    if (auto) {
      if (!tab.conflict) {
        ui.toast(`"${tab.title}" changed on disk. Autosave is paused for it; save manually to choose a version.`, 'warning')
      }
      tab.conflict = true
      return false
    }
    return ui.confirm({
      message: `“${tab.title}”已在磁盘上被修改`,
      detail: '要用你的编辑覆盖磁盘上的版本吗？',
      confirmLabel: '覆盖',
      danger: true
    })
  }

  async close(id: string): Promise<boolean> {
    const tab = this.meta(id)
    if (!tab) return true
    this.commitCellEdit(id)
    const autosave = this.flushNoteAutosave(tab)
    if (autosave) await autosave
    if (tab.dirty) {
      this.activate(id)
      const choice = await ui.confirmUnsaved([tab.title])
      if (choice === 'cancel') return false
      if (choice === 'save' && (!(await this.save(id)) || tab.dirty)) return false
    }
    this.remove(id)
    return true
  }

  /** Resolve the whole batch before removing even the clean tabs. */
  async closeMany(ids: string[]): Promise<boolean> {
    const selected = this.list.filter(tab => ids.includes(tab.id))
    for (const tab of selected) this.commitCellEdit(tab.id)
    await Promise.all(selected.map(tab => this.flushNoteAutosave(tab)))
    const dirty = selected.filter(tab => tab.dirty)
    if (dirty.length) {
      const choice = await ui.confirmUnsaved(dirty.map(tab => tab.title))
      if (choice === 'cancel') return false
      if (choice === 'save') {
        for (const tab of dirty) if (!(await this.save(tab.id))) return false
        if (selected.some(tab => tab.dirty)) return false
      }
    }
    for (const tab of selected) this.remove(tab.id)
    return true
  }

  get canReopen(): boolean {
    return this.closedFiles.length > 0
  }

  private remove(id: string, remember = true): void {
    const index = this.list.findIndex((tab) => tab.id === id)
    if (index === -1) return
    const tab = this.list[index]
    const reopenPath = this.fileOf(tab)
    if (remember && reopenPath) {
      const asText = !tab.viewer
      this.closedFiles = [
        ...this.closedFiles.filter((file) => file.asText !== asText || !samePath(file.path, reopenPath)),
        { path: reopenPath, asText }
      ].slice(-20)
    }
    const doc = this.docs.get(id)
    if (doc?.autosaveTimer) clearTimeout(doc.autosaveTimer)
    const wasActive = id === this.activeId
    if (wasActive) this.flushReadingPosition()
    this.list.splice(index, 1)
    this.docs.delete(id)
    this.cancelDraftTimer(id)
    const key = this.draftKeys.get(id)
    if (key) void call('drafts:clear', key).catch((e) => ui.toast('旧恢复副本未清理：' + errorMessage(e), 'warning'))
    this.draftKeys.delete(id)
    this.warnedDraft.delete(id)
    this.recovered.delete(id)
    if (wasActive) {
      const next = this.list[index] ?? this.list[index - 1] ?? null
      this.activate(next?.id ?? null)
    }
    this.syncWatchedFiles()
  }

  async reopenClosed(): Promise<void> {
    const file = this.closedFiles.pop()
    if (file) await this.openPath(file.path, { asText: file.asText })
  }

  // ── External changes ─────────────────────────────────────────────────────

  handleFsEvents(events: FsEvent[]): void {
    const ids = new Set<string>()
    for (const event of events) {
      if (event.kind !== 'add' && event.kind !== 'change' && event.kind !== 'unlink') continue
      const tab = this.findByPath(event.path)
      if (tab) ids.add(tab.id)
    }
    for (const id of ids) void this.syncFromDisk(id)
  }

  private async syncFromDisk(id: string): Promise<void> {
    const tab = this.meta(id)
    const doc = this.docs.get(id)
    if (!tab?.path || !doc || tab.saving) return
    const path = tab.path
    let file: TextFile
    try {
      file = await call('fs:read', path)
    } catch (error) {
      const current = this.meta(id)
      if (isNotFound(error) && current && samePath(current.path, path) && !current.missing) {
        current.missing = true
        current.dirty = true
        this.changedDraft(id)
        ui.toast(`"${current.title}" was deleted or moved on disk. The tab keeps its content; save to recreate it.`, 'warning')
      }
      return
    }
    const live = this.docs.get(id)
    const liveTab = this.meta(id)
    if (!live || !liveTab || !samePath(liveTab.path, path) || liveTab.saving) return
    const diskText = normalizeEol(file.text)
    const current = this.stateOf(id)
    if (!current) return
    const wasBlocked = liveTab.conflict || liveTab.missing
    liveTab.missing = false
    liveTab.eol = file.eol
    live.bom = file.bom
    if (diskText === live.savedDoc.toString()) {
      live.mtimeMs = file.mtimeMs
      liveTab.dirty = !current.doc.eq(live.savedDoc)
      this.changedDraft(id)
      liveTab.conflict = false
      if (wasBlocked && liveTab.dirty) this.scheduleAutosave(id)
      return
    }
    if (current.doc.toString() === diskText) {
      // The disk caught up with our unsaved edits.
      live.savedDoc = current.doc
      live.mtimeMs = file.mtimeMs
      liveTab.dirty = false
      this.changedDraft(id)
      liveTab.conflict = false
      return
    }
    if (liveTab.dirty) {
      if (!liveTab.conflict) {
        liveTab.conflict = true
        ui.toast(
          `"${liveTab.title}" changed on disk. Your unsaved edits are kept; use "Reload from Disk" to discard them or save to overwrite.`,
          'warning'
        )
      }
      return
    }
    this.replaceContent(id, diskText)
    const after = this.stateOf(id)
    if (after) live.savedDoc = after.doc
    live.mtimeMs = file.mtimeMs
    liveTab.dirty = false
    liveTab.conflict = false
  }

  /** Replaces only the changed region so cursors elsewhere stay put. Undoable. */
  private replaceContent(id: string, text: string): void {
    const state = this.stateOf(id)
    if (!state) return
    const change = minimalChange(state.doc.toString(), text)
    if (!change) return
    const spec = { changes: change, userEvent: 'external.reload' }
    this.applyingExternal = true
    try {
      if (id === this.activeId && this.editor) this.editor.dispatch(spec)
      else {
        const doc = this.docs.get(id)
        if (doc) { doc.state = doc.state.update(spec).state; this.searchRevision++ }
      }
    } finally {
      this.applyingExternal = false
    }
  }

  /** Applies an undoable edit to an open tab (active or inactive) and schedules autosave. */
  applyUserEdit(id: string, text: string, userEvent = 'input.clean'): boolean {
    const state = this.stateOf(id)
    const tab = this.meta(id)
    const doc = this.docs.get(id)
    if (!state || !tab || !doc || tab.viewer) return false
    const change = minimalChange(state.doc.toString(), text)
    if (!change) return false
    const spec = { changes: change, userEvent }
    if (id === this.activeId && this.editor) {
      this.editor.dispatch(spec)
    } else {
      doc.state = doc.state.update(spec).state
      this.searchRevision++
      const dirty = this.recovered.has(id) || tab.missing || !doc.state.doc.eq(doc.savedDoc)
      if (tab.dirty !== dirty) tab.dirty = dirty
      this.changedDraft(id)
      if (dirty) this.scheduleAutosave(id)
    }
    return true
  }

  async reloadFromDisk(id: string): Promise<void> {
    const tab = this.meta(id)
    if (!tab?.path) return
    this.commitCellEdit(id)
    if (tab.dirty) {
      const ok = await ui.confirm({
        message: `放弃对“${tab.title}”的修改？`,
        detail: '将从磁盘重新载入此文件。之后仍可撤销这次载入。',
        confirmLabel: '放弃并重新载入',
        danger: true
      })
      if (!ok) return
    }
    const path = tab.path
    try {
      const file = await call('fs:read', path)
      const live = this.docs.get(id)
      const liveTab = this.meta(id)
      if (!live || !liveTab || !samePath(liveTab.path, path)) return
      this.replaceContent(id, normalizeEol(file.text))
      const after = this.stateOf(id)
      if (after) live.savedDoc = after.doc
      live.mtimeMs = file.mtimeMs
      live.bom = file.bom
      liveTab.eol = file.eol
      liveTab.dirty = false
      this.changedDraft(id)
      liveTab.conflict = false
      liveTab.missing = false
    } catch (error) {
      ui.toast(`Couldn't reload ${tab.title}: ${errorMessage(error)}`, 'error')
    }
  }

  /** Follows a rename or move of a file or folder. */
  retargetPaths(oldPath: string, newPath: string): void {
    this.closedFiles = this.closedFiles.map((file) => ({ ...file, path: rebase(file.path, oldPath, newPath) ?? file.path }))
    for (const tab of this.list) {
      const path = this.fileOf(tab)
      if (!path) continue
      const moved = rebase(path, oldPath, newPath)
      if (moved === null) continue
      if (tab.viewer && 'path' in tab.viewer) {
        tab.viewer = { ...tab.viewer, path: moved }
        tab.title = basename(moved)
        continue
      }
      tab.path = moved
      tab.missing = false
      const doc = this.docs.get(tab.id)
      const state = this.stateOf(tab.id)
      tab.title = this.titleFor(moved, state?.doc ?? '')
      if (doc && state) tab.dirty = !state.doc.eq(doc.savedDoc)
      if (tab.dirty) this.changedDraft(tab.id)
      this.setKind(tab.id, isMarkdownPath(moved), moved)
    }
    this.syncWatchedFiles()
  }

  /** After a trash operation: tabs inside keep their content but are unsaved. */
  markMissingUnder(path: string): void {
    for (const tab of this.list) {
      if (tab.path && isInside(tab.path, path)) {
        tab.missing = true
        tab.dirty = true
        this.changedDraft(tab.id)
      }
    }
  }

  /** Watches open files that are outside the workspace folder. */
  syncWatchedFiles(): void {
    if (this.watchTimer) return
    this.watchTimer = setTimeout(() => {
      this.watchTimer = null
      const root = workspace.root
      const outside = this.list
        .map((tab) => tab.path)
        .filter((path): path is string => path !== null && !(root && isInside(path, root)))
      void call('watch:files', outside).catch(() => undefined)
    }, 50)
  }
}

export const tabs = new TabsStore()
