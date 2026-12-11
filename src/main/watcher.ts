/**
 * Watches the open workspace plus any open files outside it, and forwards
 * batched events to the renderer. Events are hints only: the renderer re-reads
 * the file before acting, so a spurious event never discards content.
 */
import { watch, type FSWatcher } from 'chokidar'
import { relative, sep } from 'node:path'
import type { FsEvent } from '../shared/ipc'
import { isIgnoredName } from './fs-service'

const BATCH_MS = 100
const KINDS = new Set<FsEvent['kind']>(['add', 'change', 'unlink', 'addDir', 'unlinkDir'])

function ignoredBelow(root: string) {
  return (path: string): boolean => {
    const rel = relative(root, path)
    if (!rel || rel.startsWith('..')) return false
    return rel.split(sep).some(isIgnoredName)
  }
}

export class FsWatcher {
  private workspace: FSWatcher | null = null
  private workspaceRoot: string | null = null
  private workspaceRevision = 0
  private files: FSWatcher | null = null
  private watchedFiles = new Set<string>()
  private pending: FsEvent[] = []
  private timer: ReturnType<typeof setTimeout> | null = null

  constructor(private readonly emit: (events: FsEvent[]) => void) {}

  private push(kind: string, path: string): void {
    if (!KINDS.has(kind as FsEvent['kind'])) return
    this.pending.push({ kind: kind as FsEvent['kind'], path })
    if (this.timer) return
    this.timer = setTimeout(() => {
      this.timer = null
      const batch = this.pending
      this.pending = []
      if (batch.length > 0) this.emit(batch)
    }, BATCH_MS)
  }

  async setWorkspace(root: string | null): Promise<void> {
    if (root === this.workspaceRoot) return
    const revision = ++this.workspaceRevision
    const previous = this.workspace
    this.workspace = null
    this.workspaceRoot = root
    await previous?.close()
    if (!root || revision !== this.workspaceRevision) return
    const watcher = watch(root, {
      ignoreInitial: true,
      ignored: ignoredBelow(root),
      depth: 32,
      awaitWriteFinish: { stabilityThreshold: 120, pollInterval: 40 }
    })
    watcher.on('all', (event, path) => this.push(event, path))
    watcher.on('error', (error) => console.error('Workspace watcher error:', error))
    this.workspace = watcher
  }

  /** Watches open files that live outside the workspace. */
  async setFiles(paths: string[]): Promise<void> {
    const next = new Set(paths)
    if (!this.files) {
      this.files = watch([], { ignoreInitial: true, awaitWriteFinish: { stabilityThreshold: 120, pollInterval: 40 } })
      this.files.on('all', (event, path) => this.push(event, path))
      this.files.on('error', (error) => console.error('File watcher error:', error))
    }
    const added = [...next].filter((path) => !this.watchedFiles.has(path))
    const removed = [...this.watchedFiles].filter((path) => !next.has(path))
    if (added.length > 0) this.files.add(added)
    if (removed.length > 0) this.files.unwatch(removed)
    this.watchedFiles = next
  }

  async close(): Promise<void> {
    if (this.timer) clearTimeout(this.timer)
    await Promise.all([this.setWorkspace(null), this.files?.close()])
    this.files = null
  }
}
