/** Disposable, byte-budgeted parsed-file cache. Enumeration and metadata remain
 * authoritative on each query, even when a file watcher misses an event. */
import { promises as fs, type BigIntStats } from 'node:fs'

const key = (path: string) => process.platform === 'win32' ? path.toLowerCase() : path
const version = (s: BigIntStats) => [s.dev, s.ino, s.size, s.mtimeNs, s.ctimeNs].join(':')

interface Entry<T> { stamp: string; value: T | undefined; cost: number }

export class FileIndex<T> {
  private entries = new Map<string, Entry<T>>()
  private bytes = 0
  /** Diagnostic counters, for local tests / benchmarks only. */
  reads = 0
  constructor(
    private budget: number, private maxFile: number,
    private parse: (body: Buffer) => { value: T; bytes: number }
  ) {}

  private drop(k: string): void {
    const entry = this.entries.get(k)
    if (entry) { this.entries.delete(k); this.bytes -= entry.cost }
  }

  prune(paths: readonly string[]): void {
    const live = new Set(paths.map(key))
    for (const k of this.entries.keys()) if (!live.has(k)) this.drop(k)
  }

  async get(path: string, signal?: AbortSignal): Promise<T | undefined> {
    signal?.throwIfAborted()
    const k = key(path)
    try {
      const stat = await fs.lstat(path, { bigint: true })
      signal?.throwIfAborted()
      if (!stat.isFile() || stat.size > BigInt(this.maxFile)) { this.drop(k); return }
      const stamp = version(stat)
      const entry = this.entries.get(k)
      if (entry?.stamp === stamp) {
        this.entries.delete(k)
        this.entries.set(k, entry)
        return entry.value
      }
      this.drop(k)
      const file = await fs.open(path, 'r')
      try {
        const opened = await file.stat({ bigint: true })
        if (version(opened) !== stamp || !opened.isFile()) return
        signal?.throwIfAborted()
        this.reads++
        // Read no more than the checked size, even if a concurrent writer grows it.
        const body = Buffer.allocUnsafe(Number(stat.size))
        let pos = 0
        while (pos < body.length) {
          signal?.throwIfAborted()
          const { bytesRead } = await file.read(body, pos, body.length - pos, pos)
          if (!bytesRead) return
          pos += bytesRead
        }
        signal?.throwIfAborted()
        if (version(await file.stat({ bigint: true })) !== stamp) return
        let parsed: { value: T | undefined; bytes: number }
        try {
          parsed = this.parse(body)
        } catch {
          // An unchanged binary/non-UTF-8 file with a text extension needn't
          // be reread either. I/O errors outside this block remain retryable.
          parsed = { value: undefined, bytes: 0 }
        }
        const cost = 256 + k.length * 2 + parsed.bytes
        if (cost <= this.budget && !signal?.aborted) {
          this.drop(k)
          while (this.bytes + cost > this.budget && this.entries.size) this.drop(this.entries.keys().next().value!)
          this.entries.set(k, { stamp, value: parsed.value, cost })
          this.bytes += cost
        }
        return parsed.value
      } finally { await file.close() }
    } catch {
      signal?.throwIfAborted()
      this.drop(k)
      return
    }
  }
}
