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
import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import { join } from 'node:path'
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
  /** Serializes writes per document, so quick autosaves never interleave. */
  private queues = new Map<string, Promise<unknown>>()

  constructor(
    private readonly dir: string,
    private readonly now: () => number = Date.now
  ) {}

  private folder(path: string): string {
    const key = process.platform === 'win32' ? path.toLowerCase().replace(/\//g, '\\') : path
    return join(this.dir, hashText(key).slice(0, 20))
  }

  private async readIndex(path: string): Promise<Index> {
    try {
      const index = JSON.parse(await fs.readFile(join(this.folder(path), 'index.json'), 'utf8')) as Index
      if (Array.isArray(index.snapshots)) return index
    } catch {
      // No history yet, or an unreadable index: start over.
    }
    return { path, snapshots: [] }
  }

  private async writeIndex(path: string, index: Index): Promise<void> {
    await fs.writeFile(join(this.folder(path), 'index.json'), JSON.stringify(index), 'utf8')
  }

  private serialize<T>(path: string, task: () => Promise<T>): Promise<T> {
    const key = this.folder(path)
    const previous = this.queues.get(key) ?? Promise.resolve()
    const run = previous.then(task, task)
    this.queues.set(
      key,
      run.catch(() => undefined)
    )
    return run
  }

  /** Records a save: `before` is the text it replaced (null for a new file), `after` the saved text. */
  record(path: string, before: string | null, after: string): Promise<void> {
    // The time of the save itself, not of when its queued turn comes.
    const savedAt = this.now()
    return this.serialize(path, async () => {
      const folder = this.folder(path)
      await fs.mkdir(folder, { recursive: true })
      const index = await this.readIndex(path)
      let now = savedAt
      const add = async (text: string, origin: Snapshot['origin']) => {
        // Ids are times; keep them unique even within one millisecond.
        const last = index.snapshots[index.snapshots.length - 1]
        if (last && now <= last.time) now = last.time + 1
        const id = String(now)
        await fs.writeFile(join(folder, `${id}.txt`), text, 'utf8')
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
        await fs.rm(join(folder, `${last.id}.txt`), { force: true })
      }
      await add(after, 'save')
      while (index.snapshots.length > MAX_SNAPSHOTS) {
        const old = index.snapshots.shift()!
        await fs.rm(join(folder, `${old.id}.txt`), { force: true })
      }
      await this.writeIndex(path, index)
    })
  }

  /** Snapshots of a document, newest first. */
  async list(path: string): Promise<HistoryEntry[]> {
    const index = await this.readIndex(path)
    return index.snapshots.map(({ id, time, size }) => ({ id, time, size })).reverse()
  }

  async read(path: string, id: string): Promise<string> {
    if (!/^\d+$/.test(id)) throw new Error('Invalid snapshot id.')
    return fs.readFile(join(this.folder(path), `${id}.txt`), 'utf8')
  }
}
