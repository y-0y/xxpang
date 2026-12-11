/**
 * PlantUML through the user's local Java. Each diagram runs the bundled
 * plantuml.jar in its own sandboxed process (no file includes, no network);
 * results are cached so unchanged diagrams render once per session.
 */
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { FsError } from './fs-service'

export const MAX_PLANTUML_SOURCE = 256 * 1024
const MAX_OUTPUT_BYTES = 16 * 1024 * 1024
const TIMEOUT_MS = 30_000
const CONCURRENCY = 2
const CACHE_SIZE = 200

/** java.exe from JAVA_HOME when present, else whatever `java` is on PATH. */
export function findJava(env: NodeJS.ProcessEnv = process.env): string {
  const home = env.JAVA_HOME
  if (home) {
    const candidate = join(home, 'bin', process.platform === 'win32' ? 'java.exe' : 'java')
    if (existsSync(candidate)) return candidate
  }
  return 'java'
}

/** Diagram source with @startuml/@enduml added when the block omits them. */
export function wrapSource(source: string): string {
  const trimmed = source.trim()
  return /^@start\w+/m.test(trimmed) ? `${trimmed}\n` : `@startuml\n${trimmed}\n@enduml\n`
}

/** Removes the root background so the diagram sits on the app's own surface. */
export function transparentBackground(svg: string): string {
  return svg.replace(/(<svg\b[^>]*?style="[^"]*?)background:\s*#[0-9a-fA-F]{3,8};?/, '$1')
}

export class PlantUmlService {
  private readonly cache = new Map<string, Promise<string>>()
  private running = 0
  private readonly waiting: (() => void)[] = []

  constructor(
    private readonly jarPath: string,
    private readonly javaPath: () => string = () => findJava()
  ) {}

  render(source: string, dark: boolean): Promise<string> {
    if (typeof source !== 'string' || source.length > MAX_PLANTUML_SOURCE) {
      return Promise.reject(new FsError('EINVAL', 'PlantUML 图太大，无法渲染。'))
    }
    const key = createHash('sha1').update(`${dark ? 'dark' : 'light'}\n${source}`).digest('hex')
    const hit = this.cache.get(key)
    if (hit) {
      // Refresh recency.
      this.cache.delete(key)
      this.cache.set(key, hit)
      return hit
    }
    const job = this.schedule(() => this.run(wrapSource(source), dark))
    this.cache.set(key, job)
    // Failures are not cached: installing Java or fixing a typo retries.
    job.catch(() => this.cache.delete(key))
    while (this.cache.size > CACHE_SIZE) this.cache.delete(this.cache.keys().next().value!)
    return job
  }

  private async schedule<T>(task: () => Promise<T>): Promise<T> {
    if (this.running >= CONCURRENCY) await new Promise<void>((resolve) => this.waiting.push(resolve))
    this.running++
    try {
      return await task()
    } finally {
      this.running--
      this.waiting.shift()?.()
    }
  }

  private run(source: string, dark: boolean): Promise<string> {
    if (!existsSync(this.jarPath)) {
      return Promise.reject(new FsError('ENOPLANTUML', '找不到内置的 plantuml.jar，请重新安装 xxpang。'))
    }
    const args = [
      '-Djava.awt.headless=true',
      '-DPLANTUML_SECURITY_PROFILE=SANDBOX',
      '-Dfile.encoding=UTF-8',
      '-jar',
      this.jarPath,
      '-tsvg',
      '-pipe',
      '-charset',
      'UTF-8',
      '-nometadata',
      // Sit on the app's own diagram card (the diagram's skinparam still wins).
      '-SbackgroundColor=transparent',
      ...(dark ? ['-darkmode'] : [])
    ]
    return new Promise((resolve, reject) => {
      const child = spawn(this.javaPath(), args, {
        windowsHide: true,
        env: { ...process.env, PLANTUML_SECURITY_PROFILE: 'SANDBOX' }
      })
      const out: Buffer[] = []
      const err: Buffer[] = []
      let size = 0
      let settled = false
      const finish = (error: Error | null, value?: string) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        if (error) reject(error)
        else resolve(value!)
      }
      const timer = setTimeout(() => {
        child.kill()
        finish(new FsError('ETIMEDOUT', 'PlantUML 渲染超时（30 秒）。'))
      }, TIMEOUT_MS)
      child.on('error', (error: NodeJS.ErrnoException) => {
        finish(
          error.code === 'ENOENT'
            ? new FsError('ENOJAVA', '未找到 Java。请安装 Java 8 或更高版本（或设置 JAVA_HOME）后重试。')
            : new FsError('EJAVA', `无法启动 Java：${error.message}`)
        )
      })
      child.stdout.on('data', (chunk: Buffer) => {
        size += chunk.length
        if (size > MAX_OUTPUT_BYTES) {
          child.kill()
          finish(new FsError('E2BIG', 'PlantUML 输出过大。'))
          return
        }
        out.push(chunk)
      })
      child.stderr.on('data', (chunk: Buffer) => {
        if (err.length < 64) err.push(chunk)
      })
      child.on('close', (code) => {
        const svg = Buffer.concat(out).toString('utf8')
        const start = svg.indexOf('<svg')
        if (start >= 0) {
          // A syntax error still yields an SVG that pictures the error.
          finish(null, transparentBackground(svg.slice(start)))
          return
        }
        const detail = Buffer.concat(err).toString('utf8').trim().split(/\r?\n/).slice(0, 4).join('\n')
        finish(new FsError('EPLANTUML', detail || `PlantUML 退出（代码 ${code}）。`))
      })
      child.stdin.on('error', () => {
        // Reported through 'close' or 'error'.
      })
      child.stdin.end(source, 'utf8')
    })
  }
}
