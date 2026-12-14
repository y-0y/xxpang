/** Full-text search across a folder's text files. */
import { FileIndex } from './file-index'
import type { SearchResult } from '../shared/ipc'
import { isSearchablePath, MAX_RESULTS_PER_FILE, MAX_SEARCH_RESULTS, searchText } from '../shared/text-search'
import { decodeText, listFiles } from './fs-service'

const MAX_FILE_BYTES = 5 * 1024 * 1024
const BATCH = 16

function samePathKey(path: string): string {
  return process.platform === 'win32' ? path.replace(/\//g, '\\').toLowerCase() : path
}

/** One instance per active workspace/window. The index is never written to disk. */
export class SearchIndex {
  private cache: FileIndex<string>
  constructor(budget = 32 * 1024 * 1024) {
    this.cache = new FileIndex(budget, MAX_FILE_BYTES, (body) => {
      const value = decodeText(body).text
      return { value, bytes: 2 * value.length }
    })
  }

  get reads(): number { return this.cache.reads }

  async scan(root: string, query: string, exclude: string[] = [], signal?: AbortSignal): Promise<SearchResult> {
    const hits: SearchResult['hits'] = []
    if (!query.trim()) return { hits, truncated: false, files: 0 }
    const skip = new Set(exclude.map(samePathKey))
    const listing = await listFiles(root, undefined, signal)
    signal?.throwIfAborted()
    this.cache.prune(listing.files)
    const targets = listing.files.filter((path) => isSearchablePath(path) && !skip.has(samePathKey(path))).sort()
    let truncated = listing.truncated
    let searched = 0
    for (let i = 0; i < targets.length; i += BATCH) {
      signal?.throwIfAborted()
      const batch = targets.slice(i, i + BATCH)
      const texts = await Promise.all(batch.map((path) => this.cache.get(path, signal)))
      signal?.throwIfAborted()
      for (let j = 0; j < texts.length; j++) {
        const text = texts[j]
        if (text === undefined) continue
        searched++
        const matches = searchText(text, query, MAX_RESULTS_PER_FILE + 1)
        if (matches.length > MAX_RESULTS_PER_FILE) truncated = true
        for (const match of matches.slice(0, MAX_RESULTS_PER_FILE)) {
          if (hits.length === MAX_SEARCH_RESULTS) return { hits, truncated: true, files: searched }
          hits.push({ path: batch[j], ...match })
        }
      }
    }
    return { hits, truncated, files: searched }
  }
}

/** Standalone one-off search for callers without a workspace lifetime. */
export function searchFolder(root: string, query: string, exclude: string[] = []): Promise<SearchResult> {
  return new SearchIndex().scan(root, query, exclude)
}
