/**
 * Link graph of a workspace (the graph view plugin): which notes link to
 * which. Reads every Markdown file under the root, finds Markdown links,
 * images and `[[wikilinks]]`, and resolves them to files. No Electron
 * dependency, so it is tested directly under Node.
 */
import { promises as fs } from 'node:fs'
import { basename } from 'node:path'
import type { Backlink, GraphData, GraphNode } from '../shared/ipc'
import { NoteResolver, parseWikiLink } from '../shared/link-resolve'
import { isMarkdownName, listFiles } from './fs-service'

/** Notes larger than this are left out of link scanning (still shown as nodes). */
const MAX_SCAN_BYTES = 4 * 1024 * 1024

export interface RawLink {
  target: string
  wiki: boolean
}

/** What is left of blanked-out text: its line breaks, so line numbers still match. */
const lineBreaks = (match: string) => match.replace(/[^\n]/g, '')

/** Blanks out fenced code, inline code and HTML comments so links in them are ignored. */
export function stripCode(text: string): string {
  return text
    .replace(/^( {0,3})(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:\n {0,3}\2[`~]*[ \t]*\r?(?=\n|$)|(?![\s\S]))/gm, lineBreaks)
    .replace(/<!--[\s\S]*?-->/g, lineBreaks)
    .replace(/(`+)(?!`)[\s\S]*?[^`]\1(?!`)/g, lineBreaks)
}

const MD_LINK = /!?\[(?:[^\]\\]|\\.)*\]\(\s*(<[^>\n]*>|[^\s()]*(?:\([^\s()]*\)[^\s()]*)*)(?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?\s*\)/g
const WIKI_LINK = /!?\[\[([^\]\n]+?)\]\]/g
const REF_DEF = /^ {0,3}\[[^\]]+\]:\s*(<[^>\n]*>|\S+)/gm

/** Every link target in a note: Markdown links/images, reference definitions and wikilinks. */
export function extractLinks(text: string): RawLink[] {
  return linksIn(stripCode(text))
}

/** Link targets in text whose code is already blanked out. */
function linksIn(clean: string): RawLink[] {
  const links: RawLink[] = []
  for (const m of clean.matchAll(MD_LINK)) links.push({ target: m[1].replace(/^<|>$/g, ''), wiki: false })
  for (const m of clean.matchAll(REF_DEF)) links.push({ target: m[1].replace(/^<|>$/g, ''), wiki: false })
  for (const m of clean.matchAll(WIKI_LINK)) {
    // [[name#heading|alias]] / [[name^block]] → name
    const { target } = parseWikiLink(m[1])
    if (target) links.push({ target, wiki: true })
  }
  return links
}

const key = (path: string) => (process.platform === 'win32' ? path.toLowerCase() : path)

/** Resolves link targets against the workspace's files (rules in shared/link-resolve). */
export class LinkResolver {
  private inner: NoteResolver

  constructor(root: string, files: string[]) {
    this.inner = new NoteResolver(root, files)
  }

  resolve(from: string, link: RawLink): { path: string; exists: boolean } | null {
    return this.inner.resolve(from, link.target, link.wiki)
  }
}

interface CacheEntry {
  mtimeMs: number
  size: number
  links: RawLink[]
}

/** Builds graphs, re-reading only notes that changed since the last build. */
export class GraphBuilder {
  private cache = new Map<string, CacheEntry>()

  async build(root: string): Promise<GraphData> {
    const { files, truncated } = await listFiles(root)
    const resolver = new LinkResolver(root, files)
    const nodes: GraphNode[] = []
    const index = new Map<string, number>()
    const indexOf = (path: string, exists: boolean): number => {
      const k = key(path)
      let i = index.get(k)
      if (i === undefined) {
        i = nodes.length
        nodes.push({ path, name: basename(path), kind: !exists ? 'missing' : isMarkdownName(path) ? 'note' : 'file' })
        index.set(k, i)
      }
      return i
    }
    // Every note is a node, linked or not; other files only when linked.
    const notes = files.filter((file) => isMarkdownName(file))
    for (const note of notes) indexOf(note, true)
    const edges = new Set<string>()
    const seen = new Set<string>()
    for (const note of notes) {
      seen.add(key(note))
      const links = await this.linksOf(note)
      const from = indexOf(note, true)
      for (const link of links) {
        const target = resolver.resolve(note, link)
        if (!target || key(target.path) === key(note)) continue
        const to = indexOf(target.path, target.exists)
        edges.add(from < to ? `${from}:${to}` : `${to}:${from}`)
      }
    }
    for (const cached of [...this.cache.keys()]) if (!seen.has(cached)) this.cache.delete(cached)
    return {
      root,
      nodes,
      links: [...edges].map((edge) => edge.split(':').map(Number) as [number, number]),
      truncated
    }
  }

  /**
   * Backlinks of a note: every line of another note that links to it, in
   * path and line order. Unchanged notes without such a link are not re-read.
   */
  async backlinks(root: string, target: string): Promise<Backlink[]> {
    const { files } = await listFiles(root)
    const resolver = new LinkResolver(root, files)
    const pointsHere = (from: string, link: RawLink) => key(resolver.resolve(from, link)?.path ?? '') === key(target)
    const out: Backlink[] = []
    for (const note of files.filter((file) => isMarkdownName(file) && key(file) !== key(target))) {
      if (!(await this.linksOf(note)).some((link) => pointsHere(note, link))) continue
      let text: string
      try {
        text = await fs.readFile(note, 'utf8')
      } catch {
        continue
      }
      const lines = text.split(/\r?\n/)
      stripCode(text).split(/\r?\n/).forEach((clean, i) => {
        if (linksIn(clean).some((link) => pointsHere(note, link))) out.push({ path: note, line: i + 1, text: lines[i].trim().slice(0, 300) })
      })
    }
    return out.sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line)
  }

  private async linksOf(path: string): Promise<RawLink[]> {
    try {
      const stat = await fs.stat(path)
      const cached = this.cache.get(key(path))
      if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) return cached.links
      const links = stat.size > MAX_SCAN_BYTES ? [] : extractLinks(await fs.readFile(path, 'utf8'))
      this.cache.set(key(path), { mtimeMs: stat.mtimeMs, size: stat.size, links })
      return links
    } catch {
      return []
    }
  }
}
