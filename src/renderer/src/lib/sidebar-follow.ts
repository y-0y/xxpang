import { dirname, isInside, samePath } from './paths'

/**
 * What the sidebar shows for the document in front, so it always points at
 * it: a note → the notes list; a workspace file → the file tree with that
 * file selected; anything else → the current view, with no stale selection.
 */
export function sidebarFor(
  path: string | null,
  context: { root: string | null; notesDir: string | null }
): { view: 'files' | 'notes' | null; select: string | null } {
  if (path && context.notesDir && samePath(dirname(path), context.notesDir)) return { view: 'notes', select: path }
  if (path && context.root && isInside(path, context.root)) return { view: 'files', select: path }
  return { view: null, select: null }
}
