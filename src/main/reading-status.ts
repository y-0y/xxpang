import { promises as fs } from 'node:fs'
import { isAbsolute, join, sep } from 'node:path'
import { isReadingStatus, readingStatusKey, type ReadingStatus, type ReadingStatusMap } from '../shared/reading-status'
import { atomicWrite, errorCode } from './fs-service'

const key = (path: string) => readingStatusKey(path, process.platform === 'win32')

/** One store for all editor windows. Status metadata lives alongside app settings. */
export class ReadingStatusStore {
  private readonly file: string
  private loaded: Promise<ReadingStatusMap> | undefined
  private pending = Promise.resolve()

  constructor(private readonly dir: string) {
    this.file = join(dir, 'reading-status.json')
  }

  private async read(): Promise<ReadingStatusMap> {
    let text: string
    try {
      text = await fs.readFile(this.file, 'utf8')
    } catch (error) {
      if (errorCode(error) === 'ENOENT') return {}
      throw error
    }
    const raw: unknown = JSON.parse(text)
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('阅读状态文件格式有误。')
    return Object.fromEntries(Object.entries(raw).filter(([path, status]) => isAbsolute(path) && isReadingStatus(status)))
  }

  async list(): Promise<ReadingStatusMap> {
    await this.pending
    return this.loaded ??= this.read()
  }

  private update(edit: (next: ReadingStatusMap) => boolean): Promise<ReadingStatusMap | null> {
    const write = this.pending.then(async () => {
      const next = { ...await (this.loaded ??= this.read()) }
      if (!edit(next)) return null
      await fs.mkdir(this.dir, { recursive: true })
      await atomicWrite(this.file, JSON.stringify(next, null, 2) + '\n')
      this.loaded = Promise.resolve(next)
      return next
    })
    this.pending = write.then(() => undefined, () => undefined)
    return write
  }

  set(path: string, status: ReadingStatus | null): Promise<ReadingStatusMap | null> {
    const id = key(path)
    return this.update((next) => {
      if (next[id] === (status ?? undefined)) return false
      if (status === null) delete next[id]
      else next[id] = status
      return true
    })
  }

  /** Updates existing marks after a rename, move, or removal. A copy has its own state. */
  retarget(path: string, target: string | null): Promise<ReadingStatusMap | null> {
    const from = key(path)
    const to = target === null ? null : key(target)
    if (from === to) return Promise.resolve(null)
    return this.update((next) => {
      const moved = Object.entries(next).filter(([id]) => id === from || id.startsWith(from + sep))
      for (const [id, status] of moved) {
        delete next[id]
        if (to !== null) next[to + id.slice(from.length)] = status
      }
      return moved.length > 0
    })
  }
}
