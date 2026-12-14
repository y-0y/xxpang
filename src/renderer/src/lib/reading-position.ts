// A local convenience, not a bookmark inside the note. Keep only metadata.
import { isWindowsPath, isMarkdownPath } from './paths'

export const MAX_READING_POSITIONS = 150
const KEY = 'xxpang.md.reading-positions.v1'
export interface ReadingStamp { mtimeMs: number; length: number; lines: number }
interface Entry extends ReadingStamp { path: string; line: number }

function fileKey(path: string): string {
  return isWindowsPath(path) ? path.replaceAll('/', '\\').toLowerCase() : path
}
function valid(e: unknown): e is Entry {
  if (!e || typeof e !== 'object') return false
  const p = e as Entry
  return typeof p.path === 'string' && p.path.length <= 4096 && isMarkdownPath(p.path) &&
    Number.isFinite(p.mtimeMs) && p.mtimeMs >= 0 &&
    Number.isSafeInteger(p.length) && p.length >= 0 &&
    Number.isSafeInteger(p.lines) && p.lines >= 1 &&
    Number.isSafeInteger(p.line) && p.line >= 1 && p.line <= p.lines
}
function entries(): Entry[] {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw || raw.length > 800_000) return []
    const list: unknown = JSON.parse(raw)
    return Array.isArray(list) ? list.slice(0, MAX_READING_POSITIONS).filter(valid) : []
  } catch { return [] }
}
function matches(a: ReadingStamp, b: ReadingStamp): boolean {
  return a.mtimeMs === b.mtimeMs && a.length === b.length && a.lines === b.lines
}
export function readingLine(path: string, stamp: ReadingStamp): number | null {
  const e = entries().find((item) => item.path === fileKey(path))
  return e && matches(e, stamp) ? e.line : null
}
export function rememberReadingLine(path: string, stamp: ReadingStamp, line: number): void {
  const p = { path: fileKey(path), line, ...stamp }
  if (!valid(p)) return
  const list = entries(), old = list.find(e => e.path === p.path)
  // Returning to the beginning is an intentional reset; don't retain files
  // someone just opened and never scrolled. Avoid churn at the same line.
  if (line <= 2 && !old) return
  if (line > 2 && old && old.line === line && matches(old, p)) return
  const next = list.filter(e => e.path !== p.path)
  if (line > 2) next.unshift(p)
  try {
    if (next.length) localStorage.setItem(KEY, JSON.stringify(next.slice(0, MAX_READING_POSITIONS)))
    else localStorage.removeItem(KEY)
  } catch { /* Storage may be full or disabled. Reading still works. */ }
}
export function clearReadingLines(): void {
  try { localStorage.removeItem(KEY) } catch { /* No storage to clear. */ }
}
