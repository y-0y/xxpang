/** Bounded, serialized recovery journal. Its operations never write into a workspace. */
import { randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import { MAX_DRAFT_BYTES, type DraftContent, type DraftInfo } from '../shared/drafts'
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const KEY = new RegExp('^' + UUID + '$')
const RECORD = new RegExp('^' + UUID + '[.]\\d+[.]' + UUID + '[.]json$')
const TEMP = new RegExp('^[.](' + UUID + ')[.]' + UUID + '[.]tmp$')
const MAX_COUNT = 64
const MAX_STORE = 32 * 1024 * 1024

function check(input: DraftContent): void {
  if (!input || typeof input.text !== 'string' || input.text.length > MAX_DRAFT_BYTES ||
      typeof input.title !== 'string' || input.title.length > 1024 ||
      !(input.sourcePath === null || (typeof input.sourcePath === 'string' && input.sourcePath.length <= 32768)) ||
      (input.eol !== '\n' && input.eol !== '\r\n') || typeof input.bom !== 'boolean' || typeof input.markdown !== 'boolean')
    throw new Error('草稿格式无效或超出 4 MiB 限制。')
}
export class DraftStore {
  private queue: Promise<void> = Promise.resolve()
  constructor(private readonly dir: string, private readonly run: string = randomUUID()) {}
  private sequence<T>(fn: () => Promise<T>): Promise<T> {
    const task = this.queue.then(fn)
    this.queue = task.then(() => {}, () => {})
    return task
  }
  private key(window: number, tab: string): string {
    if (!Number.isSafeInteger(window) || window < 1 || !KEY.test(tab)) throw new Error('无效的草稿编号。')
    return this.run + '.' + window + '.' + tab + '.json'
  }
  private old(id: string): string {
    if (typeof id !== 'string' || !RECORD.test(id) || id.startsWith(this.run + '.')) throw new Error('不能访问本次运行中的草稿。')
    return join(this.dir, id)
  }
  private checkedTemps = false
  private async entries() {
    try {
      const files = await fs.readdir(this.dir, { withFileTypes: true })
      if (!this.checkedTemps) {
        for (const e of files) {
          const match = TEMP.exec(e.name)
          if (e.isFile() && match && match[1] !== this.run)
            await fs.rm(join(this.dir, e.name), { force: true })
        }
        this.checkedTemps = true
      }
      return files.filter(e => e.isFile() && RECORD.test(e.name)).map(e => e.name)
    }
    catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []; throw error }
  }
  put(window: number, tab: string, content: DraftContent): Promise<void> {
    return this.sequence(async () => {
      const name = this.key(window, tab)
      check(content)
      const { title, sourcePath, text, eol, bom, markdown } = content
      const data = JSON.stringify({ title, sourcePath, text, eol, bom, markdown, savedAt: Date.now() })
      const bytes = Buffer.byteLength(data)
      if (bytes > MAX_DRAFT_BYTES) throw new Error('草稿超过 4 MiB，未更新恢复副本。')
      await fs.mkdir(this.dir, { recursive: true, mode: 0o700 })
      const others = (await this.entries()).filter(n => n !== name)
      if (others.length >= MAX_COUNT) throw new Error('恢复草稿达到 64 份上限，请先处理已有草稿。')
      const sizes = await Promise.all(others.map(n => fs.stat(join(this.dir, n)).then(s => s.size)))
      if (sizes.reduce((a, b) => a + b, bytes) > MAX_STORE) throw new Error('恢复草稿达到 32 MiB 总容量，请先处理已有草稿。')
      const tmp = join(this.dir, '.' + this.run + '.' + randomUUID() + '.tmp')
      const file = await fs.open(tmp, 'wx', 0o600)
      try {
        try { await file.writeFile(data); await file.sync() } finally { await file.close() }
        await fs.rename(tmp, join(this.dir, name))
      } finally { await fs.rm(tmp, { force: true }).catch(() => {}) }
    })
  }
  clear(window: number, tab: string): Promise<void> {
    return this.sequence(() => fs.rm(join(this.dir, this.key(window, tab)), { force: true }))
  }
  clearWindow(window: number): Promise<void> {
    const prefix = this.run + '.' + window + '.'
    return this.sequence(async () => {
      await Promise.all((await this.entries()).filter(n => n.startsWith(prefix)).map(n => fs.rm(join(this.dir, n), { force: true })))
    })
  }
  private async load(id: string): Promise<DraftContent & { savedAt: number }> {
    const path = this.old(id)
    const stat = await fs.lstat(path)
    if (!stat.isFile() || stat.size > MAX_DRAFT_BYTES) throw new Error('恢复副本无效。')
    const item = JSON.parse(await fs.readFile(path, 'utf8'))
    check(item)
    if (!Number.isFinite(item.savedAt)) throw new Error('草稿时间无效。')
    return item
  }
  list(): Promise<DraftInfo[]> {
    return this.sequence(async () => {
      const rows: DraftInfo[] = []
      for (const id of (await this.entries()).filter(n => !n.startsWith(this.run + '.'))) {
        try { const { title, sourcePath, savedAt } = await this.load(id); rows.push({ id, title, sourcePath, savedAt }) }
        catch { rows.push({ id, title: '无法读取的草稿', sourcePath: null, savedAt: 0 }) }
      }
      return rows.sort((a, b) => b.savedAt - a.savedAt)
    })
  }
  read(id: string): Promise<DraftContent> { return this.sequence(() => this.load(id)) }
  discard(id: string): Promise<void> { return this.sequence(() => fs.rm(this.old(id))) }
  /** Change ownership without deleting and rewriting the only surviving copy. */
  adopt(id: string, window: number, tab: string): Promise<void> {
    return this.sequence(async () => {
      const dest = join(this.dir, this.key(window, tab))
      const src = this.old(id)
      // Serialize with all journal writes; a new renderer tab must have a fresh key.
      try { await fs.lstat(dest); throw new Error('目标标签已经有草稿。') }
      catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e }
      await fs.rename(src, dest)
    })
  }
}
