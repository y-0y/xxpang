/**
 * Resolves note links the way Obsidian does, for the graph (main process)
 * and for clickable [[wikilinks]] in the editor (renderer). Pure string
 * path handling, so both sides share one set of rules:
 *
 * - a path relative to the linking note (or to the root for `/…`) wins;
 * - `.md` may be left out;
 * - otherwise a wikilink, or a Markdown link that is just a file name
 *   (Obsidian's "shortest path" style), matches that name anywhere in the
 *   workspace, nearest to the linking note first; `folder/name` matches by
 *   path suffix;
 * - a link that matches nothing is a note that does not exist yet.
 */

export interface LinkTarget {
  path: string
  exists: boolean
}

const NOTE_EXT = /\.(md|markdown|mdx|mdown|mkd)$/i
/** Characters no file name can contain on Windows; such text is not a link (e.g. `.*`). */
const INVALID = /[*?"<>|\u0000-\u001f]/

function isWindows(path: string): boolean {
  return /^[a-zA-Z]:[\\/]/.test(path) || path.startsWith('\\\\')
}

/** Splits on either separator, resolving `.` and `..`. */
function segments(path: string): string[] {
  const out: string[] = []
  for (const part of path.split(/[\\/]+/)) {
    if (part === '' || part === '.') continue
    if (part === '..') out.pop()
    else out.push(part)
  }
  return out
}

function extOf(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot) : ''
}

export class NoteResolver {
  private readonly sep: string
  private readonly fold: boolean
  private readonly prefix: string
  private readonly rootParts: string[]
  private readonly byKey = new Map<string, string>()
  /** Lower-case file name, with and without the note extension → files. */
  private readonly byName = new Map<string, string[]>()

  constructor(
    readonly root: string,
    files: Iterable<string>
  ) {
    this.fold = isWindows(root)
    this.sep = this.fold || (root.includes('\\') && !root.includes('/')) ? '\\' : '/'
    this.prefix = root.startsWith('\\\\') ? '\\\\' : root.startsWith('/') ? '/' : ''
    this.rootParts = segments(root)
    for (const file of files) {
      this.byKey.set(this.key(file), file)
      const name = (segments(file).pop() ?? '').toLowerCase()
      this.add(name, file)
      if (NOTE_EXT.test(name)) this.add(name.replace(NOTE_EXT, ''), file)
    }
  }

  private add(name: string, file: string): void {
    const list = this.byName.get(name)
    if (list) list.push(file)
    else this.byName.set(name, [file])
  }

  private key(path: string): string {
    const joined = segments(path).join('/')
    return this.fold ? joined.toLowerCase() : joined
  }

  private join(parts: string[]): string {
    return this.prefix + parts.join(this.sep)
  }

  private inside(parts: string[]): boolean {
    if (parts.length < this.rootParts.length) return false
    return this.rootParts.every((p, i) => (this.fold ? p.toLowerCase() === parts[i].toLowerCase() : p === parts[i]))
  }

  /** Number of folder steps between two paths (for "nearest first"). */
  private distance(fromDir: string[], file: string): number {
    const parts = segments(file).slice(0, -1)
    let common = 0
    while (common < fromDir.length && common < parts.length && fromDir[common].toLowerCase() === parts[common].toLowerCase()) common++
    return fromDir.length - common + (parts.length - common)
  }

  /**
   * Where a link in note `from` points. `wiki` is true for [[…]] targets
   * (already stripped of `|alias` and `#heading`). Returns null for web
   * links, in-page anchors, text that cannot be a file name, and paths
   * leaving the workspace.
   */
  resolve(from: string, rawTarget: string, wiki: boolean): LinkTarget | null {
    let target = rawTarget.trim().replace(/^<|>$/g, '')
    if (!target || target.startsWith('#')) return null
    if (/^[a-z][a-z0-9+.-]*:/i.test(target) && !/^[a-z]:[\\/]/i.test(target)) return null
    if (!wiki) {
      target = target.split('#')[0].split('?')[0]
      try {
        target = decodeURIComponent(target)
      } catch {
        // Keep it as written.
      }
    }
    if (!target || INVALID.test(target) || /^[.\s]+$/.test(target.replace(/[\\/]/g, ''))) return null

    const fromDir = segments(from).slice(0, -1)
    // Join first, then resolve `..`, so `../x` climbs out of the note's folder.
    const base = isWindows(target) ? [] : target.startsWith('/') ? this.rootParts : fromDir
    const direct = segments([...base, target.replace(/^[\\/]+/, '')].join('/'))
    const name = direct[direct.length - 1] ?? ''
    const candidates = extOf(name) ? [direct] : [direct, [...direct.slice(0, -1), name + '.md']]
    for (const parts of candidates) {
      const hit = this.byKey.get(this.key(this.join(parts)))
      if (hit) return { path: hit, exists: true }
    }

    // By name anywhere: wikilinks, and Markdown links written as a bare name.
    const bare = !/[\\/]/.test(target)
    if (wiki || bare) {
      const tail = target.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase()
      const last = tail.split('/').pop() ?? tail
      const matches = (this.byName.get(last) ?? []).filter((file) => {
        if (!tail.includes('/')) return true
        const rel = segments(file).join('/').toLowerCase()
        return rel.endsWith(tail) || rel.replace(NOTE_EXT, '').endsWith(tail)
      })
      if (matches.length > 0) {
        matches.sort((a, b) => this.distance(fromDir, a) - this.distance(fromDir, b) || a.length - b.length)
        return { path: matches[0], exists: true }
      }
    }

    if (!this.inside(direct)) return null
    const noteParts = extOf(name) ? direct : [...direct.slice(0, -1), name + '.md']
    if (!NOTE_EXT.test(noteParts[noteParts.length - 1])) return null
    // Obsidian creates [[New note]] at the workspace root.
    const missing = wiki && !target.includes('/') ? [...this.rootParts, noteParts[noteParts.length - 1]] : noteParts
    return { path: this.join(missing), exists: false }
  }
}

/** Splits a wikilink body `target#heading|alias` into its parts. */
export function parseWikiLink(body: string): { target: string; heading: string; alias: string } {
  const bar = body.indexOf('|')
  const main = bar === -1 ? body : body.slice(0, bar)
  const alias = bar === -1 ? '' : body.slice(bar + 1).trim()
  const hash = main.search(/[#^]/)
  return {
    target: (hash === -1 ? main : main.slice(0, hash)).trim(),
    heading: hash === -1 ? '' : main.slice(hash + 1).trim(),
    alias
  }
}
