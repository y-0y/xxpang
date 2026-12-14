import type { SearchQuery } from '@codemirror/search'
import type { EditorState } from '@codemirror/state'

const BLOCK = 1024

/** Exact positions from one CodeMirror cursor. Packed pages use eight bytes
 * per hit, without allocating JS objects per hit or rerunning regexes with a
 * different start context to navigate. Dropped when the panel/query closes. */
export class DocumentFindIndex {
  private readonly cursor: ReturnType<SearchQuery['getCursor']>
  private readonly pages: Uint32Array[] = []
  count = 0
  done = false

  constructor(state: EditorState, query: SearchQuery) {
    this.cursor = query.getCursor(state)
  }

  advance(budgetMs = 5): void {
    const until = performance.now() + budgetMs
    while (!this.done) {
      const hit = this.cursor.next()
      if (hit.done) { this.done = true; return }
      const offset = this.count % BLOCK * 2
      if (!offset) this.pages.push(new Uint32Array(BLOCK * 2))
      const page = this.pages[this.pages.length - 1]
      page[offset] = hit.value.from
      page[offset + 1] = hit.value.to
      this.count++
      if (this.count % 64 === 0 && performance.now() >= until) break
    }
  }

  at(index: number): { from: number; to: number } | null {
    if (index < 0 || index >= this.count) return null
    const page = this.pages[Math.floor(index / BLOCK)]
    const offset = index % BLOCK * 2
    return { from: page[offset], to: page[offset + 1] }
  }

  lowerBound(pos: number): number {
    let lo = 0, hi = this.count
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2)
      if (this.pages[Math.floor(mid / BLOCK)][mid % BLOCK * 2] < pos) lo = mid + 1
      else hi = mid
    }
    return lo
  }
}
