import { isSearchablePath } from '../../../shared/text-search'
/**
 * The open folder and its lazily loaded file tree. The tree is rendered as a
 * flat list of visible rows, which keeps keyboard navigation simple.
 */
import { SvelteMap, SvelteSet } from 'svelte/reactivity'
import { sortEntries } from '../../../shared/file-sort'
import { dropFolderIcons, folderKey, pickFolderIcon, rebaseFolderIcons, type FolderGlyph, PLAIN_FOLDER } from '../../../shared/folder-icons'
import type { DirEntry, FileList, FsEvent } from '../../../shared/ipc'
import { call, errorMessage, isNotFound } from '../lib/api'
import { basename, dirname, isInside, isMarkdownPath, rebase, samePath } from '../lib/paths'
import { app } from './app.svelte'
import { ui } from './ui.svelte'

/** Case-insensitive, separator-trimmed key for path maps. */
export function pathKey(path: string): string {
  return path.replace(/[\\/]+$/, '').replace(/\//g, '\\').toLowerCase()
}

export interface TreeRow {
  entry: DirEntry
  depth: number
}

class WorkspaceStore {
  root = $state<string | null>(null)
  lastOpened = $state<string | null>(null)
  /**
   * Folders shown in the sidebar, in the user's order (persisted in the
   * session). One is expanded at a time; the others sit above or below it.
   */
  recent = $state<string[]>([])
  /** Bumped when a Markdown file in the folder is added, changed or removed, so backlinks refresh. */
  linkRevision = $state(0)
  searchRevision = $state(0)
  /** Starred files, shared across all folders. */
  starred = $state<string[]>([])
  /** Icon design per folder (shared/folder-icons.ts), keyed by folderKey. */
  folderIcons = $state<Record<string, string>>({})
  /** Every file in the open folder, for the filter box (null while indexing). */
  files = $state.raw<string[] | null>(null)
  /** Markdown files below each folder (recursive), keyed by pathKey. */
  counts = $state.raw<Map<string, number>>(new Map())
  private indexTimer: ReturnType<typeof setTimeout> | null = null
  selected = $state<string | null>(null)
  /** Bumped when a folder has finished opening, so views can re-select the document in front. */
  opened = $state(0)
  readonly children = new SvelteMap<string, DirEntry[]>()
  readonly expanded = new SvelteSet<string>()
  /** Bumped on every open/close; async results from older epochs are dropped. */
  private epoch = 0
  private fileList: { epoch: number; promise: Promise<FileList> } | null = null

  name = $derived(this.root ? basename(this.root) : '')

  rows: TreeRow[] = $derived.by(() => {
    const out: TreeRow[] = []
    if (!this.root) return out
    const order = app.settings.fileSort
    const walk = (dir: string, depth: number) => {
      for (const entry of sortEntries([...(this.children.get(dir) ?? [])], order)) {
        out.push({ entry, depth })
        if (entry.kind === 'dir' && this.expanded.has(entry.path)) walk(entry.path, depth + 1)
      }
    }
    walk(this.root, 0)
    return out
  })

  async open(root: string, restoreExpanded: string[] = []): Promise<void> {
    if (!this.recent.some((p) => samePath(p, root))) this.recent = [...this.recent, root].slice(-20)
    const epoch = ++this.epoch
    this.files = null
    this.counts = new Map()
    this.root = root
    void call('watch:workspace', root).catch((error) => {
      ui.toast(`File watching is unavailable: ${errorMessage(error)}`, 'warning')
    })

    this.selected = null
    this.children.clear()
    this.expanded.clear()
    this.fileList = null
    try {
      await this.loadDir(root, epoch)
    } catch (error) {
      if (epoch === this.epoch) throw error
      return
    }
    // Parents before children, so each restored folder can load.
    const dirs = restoreExpanded.filter((dir) => isInside(dir, root) && !samePath(dir, root))
    dirs.sort((a, b) => a.length - b.length)
    for (const dir of dirs) {
      if (epoch !== this.epoch) return
      this.expanded.add(dir)
      try {
        await this.loadDir(dir, epoch)
      } catch {
        if (epoch !== this.epoch) return
        this.expanded.delete(dir)
      }
    }
    if (epoch !== this.epoch) return
    this.lastOpened = root
    this.opened++
    this.scheduleIndex(0)
  }

  forget(root: string): void {
    this.recent = this.recent.filter((p) => !samePath(p, root))
    if (samePath(this.lastOpened, root)) this.lastOpened = null
  }

  clearRecent(): void {
    this.recent = this.root ? [this.root] : []
    this.lastOpened = this.root
  }

  isStarred(path: string): boolean {
    return this.starred.some((p) => samePath(p, path))
  }

  toggleStar(path: string): void {
    this.starred = this.isStarred(path) ? this.starred.filter((p) => !samePath(p, path)) : [...this.starred, path]
  }

  /** Follows a rename or move of a starred file or of a folder containing one. */
  retargetStars(oldPath: string, newPath: string): void {
    this.starred = this.starred.map((p) => rebase(p, oldPath, newPath) ?? p)
  }

  unstarUnder(path: string): void {
    this.starred = this.starred.filter((p) => !isInside(p, path))
  }

  folderIcon(path: string): string | undefined {
    return this.folderIcons[folderKey(path)]
  }

  /** Icons already used by the other folders beside `path`. */
  private siblingIcons(path: string): string[] {
    const own = folderKey(path)
    return (this.children.get(dirname(path)) ?? [])
      .filter((e) => e.kind === 'dir' && folderKey(e.path) !== own)
      .flatMap((e) => this.folderIcons[folderKey(e.path)] ?? [])
  }

  /** Gives each visible folder without an icon a random one its siblings do not use. */
  assignFolderIcons(rows: readonly TreeRow[]): void {
    const missing = rows.filter((row) => row.entry.kind === 'dir' && !this.folderIcons[folderKey(row.entry.path)])
    if (missing.length === 0) return
    const next = { ...this.folderIcons }
    for (const row of missing) {
      const siblings = (this.children.get(dirname(row.entry.path)) ?? []).flatMap((e) => (e.kind === 'dir' ? (next[folderKey(e.path)] ?? []) : []))
      next[folderKey(row.entry.path)] = pickFolderIcon(siblings)
    }
    this.folderIcons = next
  }

  /** Suggest only; closing the dialog must not change the session. */
  suggestFolderIcon(path: string, excluding: string): FolderGlyph {
    return pickFolderIcon(this.siblingIcons(path), Math.random, excluding)
  }

  setFolderIcon(path: string, id: FolderGlyph | typeof PLAIN_FOLDER): void {
    if (this.folderIcon(path) !== id) this.folderIcons = { ...this.folderIcons, [folderKey(path)]: id }
  }

  /** Follows a rename or move of a folder (and the folders inside it). */
  retargetFolderIcons(oldPath: string, newPath: string): void {
    this.folderIcons = rebaseFolderIcons(this.folderIcons, oldPath, newPath)
  }

  forgetFolderIcons(path: string): void {
    this.folderIcons = dropFolderIcons(this.folderIcons, path)
  }

  /** Rebuilds the file index after a short pause (tree changes come in bursts). */
  scheduleIndex(delay = 500): void {
    if (this.indexTimer) clearTimeout(this.indexTimer)
    this.indexTimer = setTimeout(() => {
      this.indexTimer = null
      void this.buildIndex()
    }, delay)
  }

  private async buildIndex(): Promise<void> {
    const root = this.root
    const epoch = this.epoch
    if (!root) return
    try {
      const { files } = await this.allFiles()
      if (epoch !== this.epoch) return
      const counts = new Map<string, number>()
      const rootKey = pathKey(root)
      for (const file of files) {
        if (!isMarkdownPath(file)) continue
        for (let dir = dirname(file); dir; dir = dirname(dir)) {
          const key = pathKey(dir)
          counts.set(key, (counts.get(key) ?? 0) + 1)
          if (key === rootKey || !isInside(dir, root) || dirname(dir) === dir) break
        }
      }
      this.files = files
      this.counts = counts
    } catch {
      // The tree still works without an index; the filter shows nothing.
    }
  }

  countFor(dir: string): number {
    return this.counts.get(pathKey(dir)) ?? 0
  }

  close(): void {
    this.epoch++
    this.root = null
    this.selected = null
    this.children.clear()
    this.expanded.clear()
    this.fileList = null
    this.files = null
    this.counts = new Map()
    void call('watch:workspace', null).catch(() => undefined)
  }

  private async loadDir(dir: string, epoch = this.epoch): Promise<void> {
    const entries = await call('fs:list-dir', dir)
    if (epoch === this.epoch) this.children.set(dir, entries)
  }

  async toggle(dir: string): Promise<void> {
    if (this.expanded.has(dir)) {
      this.expanded.delete(dir)
      return
    }
    this.expanded.add(dir)
    if (this.children.has(dir)) return
    try {
      await this.loadDir(dir)
    } catch (error) {
      this.expanded.delete(dir)
      ui.toast(`Couldn't open ${basename(dir)}: ${errorMessage(error)}`, 'error')
    }
  }

  async expand(dir: string): Promise<void> {
    if (!this.expanded.has(dir)) await this.toggle(dir)
  }

  /** Reloads the given folders (default: every loaded folder). */
  async refresh(dirs?: Iterable<string>): Promise<void> {
    const loaded = [...this.children.keys()]
    const targets = dirs ? loaded.filter((key) => [...dirs].some((dir) => samePath(dir, key))) : loaded
    this.fileList = null
    await Promise.all(
      targets.map(async (dir) => {
        try {
          await this.loadDir(dir)
        } catch (error) {
          if (!isNotFound(error)) return
          this.children.delete(dir)
          this.expanded.delete(dir)
        }
      })
    )
    this.scheduleIndex()
  }

  handleFsEvents(events: FsEvent[]): void {
    const root = this.root
    if (!root) return
    const relevant = events.filter((event) => isInside(event.path, root))
    if (relevant.some((event) => event.kind !== 'change' || isMarkdownPath(event.path))) this.linkRevision++
    if (relevant.some((event) => event.kind === 'addDir' || event.kind === 'unlinkDir' || isSearchablePath(event.path))) this.searchRevision++
    const dirs = new Set<string>()
    for (const event of events) {
      // Edits only move a file when the tree is sorted by modified time.
      if (event.kind === 'change' && !app.settings.fileSort.startsWith('mtime')) continue
      if (!isInside(event.path, root)) continue
      dirs.add(dirname(event.path))
    }
    if (dirs.size > 0) void this.refresh(dirs)
  }

  /**
   * Keeps expanded folders expanded after a folder is renamed or moved, and
   * loads their contents at the new place (the old listings are dropped).
   */
  async retargetExpanded(oldPath: string, newPath: string): Promise<void> {
    const reopened: string[] = []
    for (const dir of [...this.expanded]) {
      const moved = rebase(dir, oldPath, newPath)
      if (moved !== null) {
        this.expanded.delete(dir)
        this.expanded.add(moved)
        reopened.push(moved)
      }
    }
    for (const key of [...this.children.keys()]) {
      if (isInside(key, oldPath)) this.children.delete(key)
    }
    await Promise.all(
      reopened.map((dir) =>
        this.loadDir(dir).catch(() => {
          this.expanded.delete(dir)
        })
      )
    )
  }

  /** Expands every ancestor of `path` and selects it. */
  async reveal(path: string): Promise<boolean> {
    const root = this.root
    if (!root || !isInside(path, root)) return false
    const chain: string[] = []
    for (let dir = dirname(path); dir && !samePath(dir, root) && isInside(dir, root); dir = dirname(dir)) {
      chain.unshift(dir)
    }
    for (const dir of chain) await this.expand(dir)
    this.selected = path
    return true
  }

  /** All files in the workspace, cached until the tree changes. */
  allFiles(): Promise<FileList> {
    const root = this.root
    if (!root) return Promise.resolve({ files: [], truncated: false })
    if (this.fileList?.epoch !== this.epoch) {
      const promise = call('fs:list-files', root)
      this.fileList = { epoch: this.epoch, promise }
      promise.catch(() => {
        if (this.fileList?.promise === promise) this.fileList = null
      })
    }
    return this.fileList!.promise
  }
}

export const workspace = new WorkspaceStore()
