/** Full-text search across a folder's text files. */
import { promises as fs } from 'node:fs'
import type { SearchResult } from '../shared/ipc'
import { isSearchablePath, MAX_RESULTS_PER_FILE, MAX_SEARCH_RESULTS, searchText } from '../shared/text-search'
import { decodeText, listFiles } from './fs-service'

const MAX_FILE_BYTES = 5 * 1024 * 1024
const BATCH = 16

function samePathKey(path: string): string {
  return process.platform === 'win32' ? path.replace(/\//g, '\\').toLowerCase() : path
}

/** Every match of `query` in the folder's text files; `exclude` lists files the caller searches itself. */
export async function searchFolder(root: string, query: string, exclude: string[] = []): Promise<SearchResult> {
  const hits: SearchResult['hits'] = []
  if (!query.trim()) return { hits, truncated: false, files: 0 }
  const skip = new Set(exclude.map(samePathKey))
  const listing = await listFiles(root)
  const { files } = listing
  let truncated = listing.truncated
  const targets = files.filter((path) => isSearchablePath(path) && !skip.has(samePathKey(path))).sort()
  let searched = 0
  for (let i = 0; i < targets.length; i += BATCH) {
    const batch = targets.slice(i, i + BATCH)
    const texts = await Promise.all(
      batch.map(async (path) => {
        try {
          const stat = await fs.stat(path)
          if (stat.size > MAX_FILE_BYTES) return null
          return decodeText(await fs.readFile(path)).text
        } catch {
          return null // Unreadable or vanished: skip it.
        }
      })
    )
    for (let j = 0; j < batch.length; j++) {
      const text = texts[j]
      if (text === null) continue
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
