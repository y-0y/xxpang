/**
 * Link graph of a workspace (the graph view plugin): which notes link to
 * which. Reads every Markdown file under the root, finds Markdown links,
 * images and `[[wikilinks]]`, and resolves them to files. No Electron
 * dependency, so it is tested directly under Node.
 */
import { FileIndex } from './file-index'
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
  return locatedLinks(clean).map(({ target, wiki }) => ({ target, wiki }))
}

function locatedLinks(clean: string): (RawLink & { at: number })[] {
  const links: (RawLink & { at: number })[] = []
  for (const m of clean.matchAll(MD_LINK)) links.push({ target: m[1].replace(/^<|>$/g, ''), wiki: false, at: m.index })
  for (const m of clean.matchAll(REF_DEF)) links.push({ target: m[1].replace(/^<|>$/g, ''), wiki: false, at: m.index })
  for (const m of clean.matchAll(WIKI_LINK)) {
    const { target } = parseWikiLink(m[1])
    if (target) links.push({ target, wiki: true, at: m.index })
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

interface LinkLine { line: number; text: string; links: RawLink[] }

function parseLines(body: Buffer): { value: LinkLine[]; bytes: number } {
  const original = body.toString('utf8')
  const clean = stripCode(original)
  const found = locatedLinks(clean).sort((a, b) => a.at - b.at)
  if (!found.length) return { value: [], bytes: 32 }
  const lines = original.split(/\r?\n/)
  const value: LinkLine[] = []
  let bytes = 2 * original.length // slices may keep their parent string alive
  let line = 1
  let newline = clean.indexOf('\n')
  for (const link of found) {
    while (newline >= 0 && newline < link.at) { line++; newline = clean.indexOf('\n', newline + 1) }
    let row = value.at(-1)
    if (row?.line !== line) {
      row = { line, text: lines[line - 1].trim().slice(0, 300), links: [] }
      value.push(row)
      bytes += 128 + 2 * row.text.length
    }
    row.links.push({ target: link.target, wiki: link.wiki })
    bytes += 64 + 2 * link.target.length
  }
  return { value, bytes }
}

/** Resolves cached source-line candidates against the current file listing on
 * every query, so new or renamed notes can change an unchanged link's target. */
export class GraphBuilder {
  private cache = new FileIndex(16 * 1024 * 1024, MAX_SCAN_BYTES, parseLines)
  get reads(): number { return this.cache.reads }

  async build(root: string, signal?: AbortSignal): Promise<GraphData> {
    const { files, truncated } = await listFiles(root, undefined, signal)
    this.cache.prune(files)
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
    for (const note of notes) {
      const rows = await this.cache.get(note, signal)
      const from = indexOf(note, true)
      for (const row of rows ?? []) for (const link of row.links) {
        const target = resolver.resolve(note, link)
        if (!target || key(target.path) === key(note)) continue
        const to = indexOf(target.path, target.exists)
        edges.add(from < to ? `${from}:${to}` : `${to}:${from}`)
      }
    }
    return {
      root,
      nodes,
      links: [...edges].map((edge) => edge.split(':').map(Number) as [number, number]),
      truncated
    }
  }

  async backlinks(root: string, target: string, signal?: AbortSignal): Promise<Backlink[]> {
    const { files } = await listFiles(root, undefined, signal)
    this.cache.prune(files)
    const resolver = new LinkResolver(root, files)
    const pointsHere = (from: string, link: RawLink) => key(resolver.resolve(from, link)?.path ?? '') === key(target)
    const out: Backlink[] = []
    const notes = files.filter((file) => isMarkdownName(file) && key(file) !== key(target))
    for (let i = 0; i < notes.length; i += 8) {
      signal?.throwIfAborted()
      const batch = notes.slice(i, i + 8)
      const entries = await Promise.all(batch.map((path) => this.cache.get(path, signal)))
      for (let j = 0; j < batch.length; j++) {
        const path = batch[j]
        for (const row of entries[j] ?? []) {
          if (row.links.some((link) => pointsHere(path, link))) out.push({ path, line: row.line, text: row.text })
        }
      }
    }
    return out.sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line)
  }
}
