import { SearchIndex } from './search'
import { GraphBuilder } from './graph'

/** An editor window owns just its current workspace's caches. Searches,
 * backlinks and the graph have independent cancellation lifetimes. */
export class WorkspaceQueries {
  private root: string | null = null
  private search = new SearchIndex()
  private graph = new GraphBuilder()
  private active = new Map<string, { id: string; controller: AbortController }>()

  switchTo(root: string | null): void {
    if (this.root === root) return
    for (const task of this.active.values()) task.controller.abort()
    this.active.clear()
    this.search = new SearchIndex()
    this.graph = new GraphBuilder()
    this.root = root
  }

  cancelSearch(id: string): void {
    const task = this.active.get('search')
    if (task?.id === id) task.controller.abort()
  }

  private async run<T>(root: string, kind: string, id: string, run: (signal: AbortSignal) => Promise<T>) {
    // Only watch:workspace may select a root. A delayed request from a
    // previous workspace must not abort the new workspace's active query.
    if (this.root !== root) throw new Error('Workspace changed')
    this.active.get(kind)?.controller.abort()
    const task = { id, controller: new AbortController() }
    this.active.set(kind, task)
    try {
      const result = await run(task.controller.signal)
      task.controller.signal.throwIfAborted()
      return result
    } finally {
      if (this.active.get(kind) === task) this.active.delete(kind)
    }
  }

  find(root: string, query: string, exclude: string[], id = '') {
    return this.run(root, 'search', id, (signal) => this.search.scan(root, query, exclude, signal))
  }
  backlinks(root: string, path: string) {
    return this.run(root, 'backlinks', '', (signal) => this.graph.backlinks(root, path, signal))
  }
  build(root: string) {
    return this.run(root, 'graph', '', (signal) => this.graph.build(root, signal))
  }
}
