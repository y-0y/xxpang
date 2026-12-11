import type { EntryInfo } from '../../../shared/ipc'

const pad = (n: number) => String(n).padStart(2, '0')

/** `2026-11-20 19:28`, local time. */
function formatTime(ms: number): string {
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/**
 * Sidebar hover text, as in Obsidian's file explorer: last modified, then
 * created. A copied or downloaded file is "created" when it arrived here,
 * so it can be later than the modified time.
 */
export function fileInfoText(info: EntryInfo): string {
  const lines = [`最后修改于 ${formatTime(info.mtimeMs)}`]
  if (info.birthtimeMs > 0) lines.push(`创建于 ${formatTime(info.birthtimeMs)}`)
  return lines.join('\n')
}
