import type { DirEntry } from './ipc'

/** Order of the file tree. Folders always come before files. */
export type FileSort = 'name-asc' | 'name-desc' | 'mtime-desc' | 'mtime-asc' | 'birth-desc' | 'birth-asc'

export const FILE_SORTS: readonly FileSort[] = ['name-asc', 'name-desc', 'mtime-desc', 'mtime-asc', 'birth-desc', 'birth-asc']

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

export function sortEntries(entries: DirEntry[], order: FileSort = 'name-asc'): DirEntry[] {
  return entries.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'dir' ? -1 : 1
    const byName = collator.compare(a.name, b.name)
    if (order === 'name-asc') return byName
    if (order === 'name-desc') return -byName
    const time = order.startsWith('mtime') ? (e: DirEntry) => e.mtimeMs : (e: DirEntry) => e.birthtimeMs || e.mtimeMs
    const byTime = order.endsWith('desc') ? time(b) - time(a) : time(a) - time(b)
    return byTime || byName
  })
}
