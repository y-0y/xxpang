import { dirname, isInside } from './paths'

/**
 * Folder that files dragged in from outside are copied into: the folder
 * under the pointer, else the sidebar's selected folder (or the folder of
 * the selected file), else the workspace root. Never outside the workspace.
 */
export function chooseImportDir(
  root: string,
  pointerDir: string | null,
  selected: { path: string; isDir: boolean } | null
): string {
  if (pointerDir && isInside(pointerDir, root)) return pointerDir
  if (selected) {
    const dir = selected.isDir ? selected.path : dirname(selected.path)
    if (isInside(dir, root)) return dir
  }
  return root
}

/**
 * Sidebar folder under a point, read through any overlay on top. Rows mark
 * themselves with `data-drop-dir` (a file row names its parent folder).
 */
export function dropDirAt(x: number, y: number): string | null {
  for (const element of document.elementsFromPoint(x, y)) {
    const marked = element.closest<HTMLElement>('[data-drop-dir]')
    if (marked) return marked.dataset.dropDir ?? null
  }
  return null
}
