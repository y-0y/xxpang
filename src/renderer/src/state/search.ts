/**
 * Full-text search (Ctrl+Shift+F, the sidebar's search page): every text file in the open folder, plus
 * open documents, which are searched as they are in the editor (unsaved
 * edits included) instead of as saved on disk.
 */
import { EditorView } from '@codemirror/view'
import type { SearchHit } from '../../../shared/ipc'
import { isSearchablePath, MAX_RESULTS_PER_FILE, MAX_SEARCH_RESULTS, searchText } from '../../../shared/text-search'
import { call } from '../lib/api'
import { basename } from '../lib/paths'
import { app } from './app.svelte'
import { tabs } from './tabs.svelte'
import { workspace } from './workspace.svelte'

export interface Hit extends Omit<SearchHit, 'path'> {
  path: string | null
  /** Untitled documents are found by tab. */
  tabId: string | null
  title: string
}

/** Open text documents, searched from the editor. */
function openDocuments() {
  return tabs.list.filter((tab) => !tab.viewer && (tab.path ? isSearchablePath(tab.path) || tab.markdown : true))
}

type Results = { hits: Hit[]; truncated: boolean }

export async function search(query: string, signal: AbortSignal, onOpen: (result: Results) => void): Promise<Results> {
  signal.throwIfAborted()
  const open = openDocuments()
  let truncated = false
  const local: Hit[] = open.flatMap((tab) => {
    const matches = searchText(tabs.textOf(tab.id) ?? '', query, MAX_RESULTS_PER_FILE + 1)
    if (matches.length > MAX_RESULTS_PER_FILE) truncated = true
    return matches.slice(0, MAX_RESULTS_PER_FILE).map((m) => ({ ...m, path: tab.path, tabId: tab.path ? null : tab.id, title: tab.title }))
  })
  const root = workspace.root
  onOpen({ hits: local.slice(0, MAX_SEARCH_RESULTS), truncated: truncated || local.length > MAX_SEARCH_RESULTS })
  const hits = local
  if (root) {
    const requestId = crypto.randomUUID()
    const cancel = () => { void call('fs:cancel-search', requestId).catch(() => undefined) }
    signal.addEventListener('abort', cancel, { once: true })
    try {
      const remote = await call('fs:search', root, query, open.flatMap((tab) => (tab.path ? [tab.path] : [])), requestId)
      signal.throwIfAborted()
      truncated ||= remote.truncated
      hits.push(...remote.hits.map((h) => ({ ...h, tabId: null, title: basename(h.path) })))
    } finally { signal.removeEventListener('abort', cancel) }
  }
  hits.sort((a, b) => (a.path ?? '').localeCompare(b.path ?? '') || a.line - b.line || a.column - b.column)
  return { hits: hits.slice(0, MAX_SEARCH_RESULTS), truncated: truncated || hits.length > MAX_SEARCH_RESULTS }
}

/** Opens the file and selects the match. */
export async function reveal(hit: Pick<Hit, 'path' | 'tabId' | 'line' | 'column' | 'length'>): Promise<void> {
  const id = hit.tabId ?? (hit.path ? await tabs.openPath(hit.path) : null)
  if (!id) return
  tabs.activate(id)
  const view = tabs.view
  if (!view) return
  // Line and column, not the offset: the editor stores CRLF files with LF.
  const line = view.state.doc.line(Math.min(hit.line, view.state.doc.lines))
  const from = Math.min(line.from + hit.column, line.to)
  const to = Math.min(from + hit.length, line.to)
  view.dispatch({ selection: { anchor: from, head: to }, effects: EditorView.scrollIntoView(from, { y: 'center' }) })
  view.focus()
}

/** Shows the sidebar's search page with the field focused. */
export function searchInFiles(): void {
  app.sidebarVisible = true
  app.sidebarView = 'files'
  app.sidebarTab = 'search'
  app.searchFocus++
}
