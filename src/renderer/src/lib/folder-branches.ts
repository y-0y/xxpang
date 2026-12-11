/**
 * Groups the flat file-tree rows by top-level folder, so a theme can draw
 * each folder (with whatever is open inside it) as one colored card, the way
 * Retroma colors Obsidian's folders. Branches cycle through 15 colors.
 */
import { isInside } from './paths'

export interface FolderBranch {
  /** 1-15: the folder's color slot. */
  branch: number
  /** The folder's own row. */
  first: boolean
  /** The branch's last visible row. */
  last: boolean
  /** The top-level folder is expanded. */
  open: boolean
  /** The folder holds the document open in the editor ("you are here"). */
  current: boolean
}

export const BRANCH_COLORS = 15

interface Row {
  entry: { kind: string; path: string }
  depth: number
}

export function folderBranches(
  rows: readonly Row[],
  { isOpen, activePath = null }: { isOpen: (path: string) => boolean; activePath?: string | null }
): (FolderBranch | null)[] {
  const out: (FolderBranch | null)[] = []
  let count = 0
  let top: { open: boolean; current: boolean } = { open: false, current: false }
  rows.forEach((row, i) => {
    if (row.depth === 0 && row.entry.kind !== 'dir') {
      out.push(null)
      return
    }
    if (row.depth === 0) {
      count++
      top = { open: isOpen(row.entry.path), current: activePath !== null && isInside(activePath, row.entry.path) }
    }
    const next = rows[i + 1]
    out.push({
      branch: ((count - 1) % BRANCH_COLORS) + 1,
      first: row.depth === 0,
      last: !next || next.depth === 0,
      ...top
    })
  })
  return out
}
