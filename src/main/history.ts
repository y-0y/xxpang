/**
 * Local version history: snapshots of a document taken when it is saved,
 * kept in the cache folder (one folder per document path).
 *
 * - The text from before a save is recorded first if history does not have
 *   it yet, so the version you started editing from can always be restored.
 * - Saves within ten minutes of the latest snapshot replace it (autosave
 *   would otherwise make hundreds); later saves start a new one.
 * - At most MAX_SNAPSHOTS per document; the oldest go first.
 */
import { createHash, randomUUID } from 'node:crypto'
import { constants, promises as fs } from 'node:fs'
import { isAbsolute, join, relative, sep } from 'node:path'
import type { HistoryEntry } from '../shared/ipc'

const WINDOW_MS = 10 * 60 * 1000
const MAX_SNAPSHOTS = 100

interface Snapshot extends HistoryEntry {
  hash: string
  /** 'start': the text a save replaced (never merged away); 'save': a saved version. */
  origin: 'start' | 'save'
}

interface Index {
  path: string
  snapshots: Snapshot[]
}

function hashText(text: string): string {
  return createHash('sha1').update(text).digest('hex')
}

export class HistoryStore {
  // A directory move can touch multiple document archives. Order it with records
  // and reads from all editor windows; nothing holds this queue during document I/O.
  private pending = Promise.resolve()

  constructor(
    private readonly dir: string,
    private readonly now: () => number = Date.now
  ) {}

  private folder(path: string): string {
    const key = process.platform === 'win32' ? path.toLowerCase().replace(/\//g, '\\') : path
    return join(this.dir, hashText(key).slice(0, 20))
  }

  private async loadIndex(folder: string): Promise<Index | null> {
    let text: string
    try {
      text = await fs.readFile(join(folder, 'index.json'), 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw error
    }
    const index = JSON.parse(text) as Index
    if (typeof index?.path !== 'string' || this.folder(index.path) !== folder ||
        !Array.isArray(index.snapshots) || !index.snapshots.every((s) =>
          s && typeof s.id === 'string' && /^\d+$/.test(s.id) && Number.isSafeInteger(s.time) &&
          Number.isSafeInteger(s.size) && typeof s.hash === 'string' && (s.origin === 'start' || s.origin === 'save'))) {
      throw new Error('Invalid history index.')
    }
    return index
  }

  private async readIndex(path: string): Promise<Index> {
    return await this.loadIndex(this.folder(path)) ?? { path, snapshots: [] }
  }

  private async writeIndex(path: string, index: Index): Promise<void> {
    const folder = this.folder(path)
    const temp = join(folder, `index-${randomUUID()}.tmp`)
    try {
      await fs.writeFile(temp, JSON.stringify(index), { flag: 'wx' })
      await fs.rename(temp, join(folder, 'index.json'))
    } finally {
      await fs.rm(temp, { force: true }).catch(() => undefined)
    }
  }

  private serialize<T>(task: () => Promise<T>): Promise<T> {
    const run = this.pending.then(task)
    this.pending = run.then(() => undefined, () => undefined)
    return run
  }

  /** Never overwrite an existing (or still referenced) snapshot body. */
  private async allocate(time: number, put: (id: string) => Promise<void>): Promise<string> {
    for (let value = BigInt(time); ; value++) {
      const id = String(value)
      try {
        await put(id)
        return id
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      }
    }
  }

  /** Called only after an in-app rename/move, never on a copy or trash. */
  retarget(source: string, target: string, directory = false): Promise<void> {
    return this.serialize(async () => {
      if (source === target) return
      if (!directory) {
        await this.moveIndex(await this.readIndex(source), target)
        return
      }
      // Legacy archives already contain their absolute path. Inspect just their
      // small indexes, not the workspace files or snapshot contents.
      const entries = await fs.readdir(this.dir, { withFileTypes: true }).catch((error) => {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
        throw error
      })
      const failures: unknown[] = []
      for (const entry of entries) {
        if (!entry.isDirectory() || !/^[a-f0-9]{20}$/.test(entry.name)) continue
        try {
          const index = await this.loadIndex(join(this.dir, entry.name))
          if (!index) continue
          const suffix = relative(source, index.path)
          if (suffix === '..' || suffix.startsWith('..' + sep) || isAbsolute(suffix)) continue
          await this.moveIndex(index, join(target, suffix))
        } catch (error) {
          failures.push(error)
        }
      }
      if (failures.length) throw new AggregateError(failures, 'Some history indexes could not be migrated.')
    })
  }

  private async moveIndex(source: Index, target: string): Promise<void> {
    if (!source.snapshots.length) return
    const from = this.folder(source.path)
    const to = this.folder(target)
    if (from === to) { // Case-only rename on Windows.
      await this.writeIndex(target, { ...source, path: target })
      return
    }
    const dest = await this.readIndex(target)
    const signature = (s: Snapshot) => JSON.stringify([s.time, s.hash, s.origin])
    const existing = new Set(dest.snapshots.map(signature))
    const selected = [
      ...dest.snapshots.map((s) => ({ s, copy: false })),
      ...source.snapshots.filter((s) => !existing.has(signature(s))).map((s) => ({ s, copy: true }))
    ].sort((a, b) => a.s.time - b.s.time).slice(-MAX_SNAPSHOTS)
    await fs.mkdir(to, { recursive: true })
    const created: string[] = []
    const snapshots: Snapshot[] = []
    try {
      for (const { s, copy } of selected) {
        const id = copy ? await this.allocate(s.time, async (id) => {
          const src = join(from, `${s.id}.txt`), dst = join(to, `${id}.txt`)
          // Both archives live in the same cache. Snapshot bodies are immutable,
          // so a normal rename need not duplicate gigabytes of old versions.
          try {
            await fs.link(src, dst)
          } catch (error) {
            if (!['EPERM', 'EACCES', 'ENOTSUP', 'ENOSYS', 'EXDEV', 'EMLINK'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error
            await fs.copyFile(src, dst, constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE)
          }
        }) : s.id
        if (copy) created.push(id)
        snapshots.push({ ...s, id })
      }
      // Publish the merged index only after every referenced body exists.
      await this.writeIndex(target, { path: target, snapshots })
    } catch (error) {
      await Promise.all(created.map((id) => fs.rm(join(to, `${id}.txt`), { force: true }).catch(() => undefined)))
      throw error
    }
    const kept = new Set(snapshots.map((s) => s.id))
    await Promise.all(dest.snapshots.filter((s) => !kept.has(s.id)).map((s) =>
      fs.rm(join(to, `${s.id}.txt`), { force: true }).catch(() => undefined)))
    await fs.rm(from, { recursive: true, force: true })
  }

  /** Records a save: `before` is the text it replaced (null for a new file), `after` the saved text. */
  record(path: string, before: string | null, after: string): Promise<void> {
    // The time of the save itself, not of when its queued turn comes.
    const savedAt = this.now()
    return this.serialize(async () => {
      const folder = this.folder(path)
      await fs.mkdir(folder, { recursive: true })
      const index = await this.readIndex(path)
      const retired: string[] = []
      let now = savedAt
      const add = async (text: string, origin: Snapshot['origin']) => {
        // Ids are times; keep them unique even within one millisecond.
        const last = index.snapshots[index.snapshots.length - 1]
        if (last && now <= last.time) now = last.time + 1
        const id = await this.allocate(now, (id) => fs.writeFile(join(folder, `${id}.txt`), text, { flag: 'wx' }))
        index.snapshots.push({ id, time: now, size: text.length, hash: hashText(text), origin })
      }
      const latest = () => index.snapshots[index.snapshots.length - 1]
      // The version editing started from, if history does not end with it.
      if (before !== null && before !== after && latest()?.hash !== hashText(before)) await add(before, 'start')
      const last = latest()
      if (last?.hash === hashText(after)) return this.writeIndex(path, index)
      // A save soon after the previous save replaces it.
      if (last?.origin === 'save' && now - last.time < WINDOW_MS) {
        index.snapshots.pop()
        retired.push(last.id)
      }
      await add(after, 'save')
      while (index.snapshots.length > MAX_SNAPSHOTS) {
        const old = index.snapshots.shift()!
        retired.push(old.id)
      }
      await this.writeIndex(path, index)
      await Promise.all(retired.map((id) => fs.rm(join(folder, `${id}.txt`), { force: true }).catch(() => undefined)))
    })
  }

  /** Snapshots of a document, newest first. */
  async list(path: string): Promise<HistoryEntry[]> {
    return this.serialize(async () => {
      const index = await this.readIndex(path)
      return index.snapshots.map(({ id, time, size }) => ({ id, time, size })).reverse()
    })
  }

  async read(path: string, id: string): Promise<string> {
    if (!/^\d+$/.test(id)) throw new Error('Invalid snapshot id.')
    return this.serialize(() => fs.readFile(join(this.folder(path), `${id}.txt`), 'utf8'))
  }
}
