/**
 * Notes, after Notes on the Mac: each note is a plain Markdown file, its
 * first line is the title, and the list is grouped by when it was edited.
 */

export interface NoteSummary {
  path: string
  title: string
  /** Text after the title, on one line. */
  preview: string
  /** The beginning of the note, for searching. */
  text: string
  mtimeMs: number
  birthtimeMs: number
  pinned: boolean
}

export interface NoteGroup {
  label: string
  notes: NoteSummary[]
}

export const UNTITLED_NOTE = '新备忘录'

/** One line of Markdown as plain text: no heading, list, task or inline marks. */
/** A picture's file name says nothing; the preview shows this instead. */
const PICTURE = '[图片]'
const IMAGE = /!\[[^\]]*\]\((?:<[^>]*>|[^)]*)\)/g

function plainLine(line: string, image: string): string {
  return line
    .replace(/^\s*(?:#{1,6}\s+|>\s*|[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+)/, '')
    .replace(IMAGE, image)
    .replace(/<\/?(?:mark|u)\b[^>]*>/gi, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\*\*|__|==|~~|`/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Index of the title line: the first with words in it (pictures don't count). */
function titleLine(rows: string[]): number {
  return rows.findIndex((row) => plainLine(row, '') !== '')
}

const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text)

export function noteTitleFromLines(rows: Iterable<string>): string {
  for (const row of rows) {
    const title = plainLine(row, '')
    if (title) return cut(title, 80)
  }
  return UNTITLED_NOTE
}

export function noteTitle(text: string): string {
  return noteTitleFromLines(text.split(/\r?\n/))
}

export function notePreview(text: string): string {
  const rows = text.split(/\r?\n/)
  const at = titleLine(rows)
  return cut(
    rows
      .filter((_, i) => i !== at)
      .map((row) => plainLine(row, PICTURE))
      .filter(Boolean)
      .join(' '),
    120
  )
}

const DAY = 86_400_000

function startOfDay(ms: number): number {
  const d = new Date(ms)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}

/** Date section of a note, as in Notes on the Mac. */
function sectionOf(mtimeMs: number, now: number): string {
  const today = startOfDay(now)
  if (mtimeMs >= today) return '今天'
  if (mtimeMs >= today - DAY) return '昨天'
  if (mtimeMs >= today - 7 * DAY) return '过去 7 天'
  if (mtimeMs >= today - 30 * DAY) return '过去 30 天'
  const d = new Date(mtimeMs)
  return d.getFullYear() === new Date(now).getFullYear() ? `${d.getMonth() + 1}月` : `${d.getFullYear()}年`
}

/** Pinned first, then date sections; newest first everywhere. `query` filters by title and text. */
export function groupNotes(notes: readonly NoteSummary[], now: number, query = ''): NoteGroup[] {
  const q = query.trim().toLowerCase()
  const shown = notes
    .filter((n) => !q || n.title.toLowerCase().includes(q) || n.text.toLowerCase().includes(q))
    .sort((a, b) => b.mtimeMs - a.mtimeMs)
  const groups: NoteGroup[] = []
  const add = (label: string, note: NoteSummary) => {
    const last = groups.at(-1)
    if (last?.label === label) last.notes.push(note)
    else groups.push({ label, notes: [note] })
  }
  for (const note of shown) if (note.pinned) add('置顶', note)
  for (const note of shown) if (!note.pinned) add(sectionOf(note.mtimeMs, now), note)
  return groups
}
