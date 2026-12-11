/**
 * Obsidian-style [[wikilinks]] in the editor: a Markdown parser extension
 * (so `[[note]]`, `[[note|alias]]`, `[[note#heading]]` and `![[file]]`
 * become WikiLink nodes), and the lookup that tells live preview whether a
 * link's note exists. Resolution follows shared/link-resolve, the same
 * rules the graph view uses.
 */
import { StateEffect } from '@codemirror/state'
import type { InlineContext, MarkdownConfig } from '@lezer/markdown'
import { tags } from '@lezer/highlight'
import { NoteResolver, parseWikiLink, type LinkTarget } from '../../../shared/link-resolve'

const BRACKET = 91 // [
const CLOSE = 93 // ]
const BANG = 33 // !
const NEWLINE = 10

/** Finds `]]` closing a link that starts with `[[` at `start`; -1 if none on this line. */
function closing(cx: InlineContext, start: number): number {
  for (let i = start; i < cx.end - 1; i++) {
    const c = cx.char(i)
    if (c === NEWLINE || c === BRACKET) return -1
    if (c === CLOSE) return cx.char(i + 1) === CLOSE && i > start ? i : -1
  }
  return -1
}

function parseAt(cx: InlineContext, pos: number, open: number): number {
  const close = closing(cx, pos + open)
  if (close < 0) return -1
  return cx.addElement(
    cx.elt('WikiLink', pos, close + 2, [cx.elt('WikiLinkMark', pos, pos + open), cx.elt('WikiLinkMark', close, close + 2)])
  )
}

export const wikiLinkSyntax: MarkdownConfig = {
  defineNodes: [
    { name: 'WikiLink', style: tags.link },
    { name: 'WikiLinkMark', style: tags.processingInstruction }
  ],
  parseInline: [
    {
      name: 'WikiLink',
      before: 'Link',
      parse: (cx, next, pos) => (next === BRACKET && cx.char(pos + 1) === BRACKET ? parseAt(cx, pos, 2) : -1)
    },
    {
      // ![[embed]]: shown as a link (embeds are not rendered inline).
      name: 'WikiEmbed',
      before: 'Image',
      parse: (cx, next, pos) =>
        next === BANG && cx.char(pos + 1) === BRACKET && cx.char(pos + 2) === BRACKET ? parseAt(cx, pos, 3) : -1
    }
  ]
}

/** Live preview redraws wikilinks when the workspace's files change. */
export const refreshWikiLinks = StateEffect.define<null>()

let resolver: NoteResolver | null = null
let currentPath: () => string | null = () => null

/** The workspace's files, for deciding which links point to existing notes. */
export function setWikiIndex(root: string | null, files: string[] | null): void {
  resolver = root && files ? new NoteResolver(root, files) : null
}

/** Tells the resolver which document the editor is showing. */
export function setWikiDocument(provider: () => string | null): void {
  currentPath = provider
}

/** Path of the document the editor is showing (null when unsaved). */
export function currentDocumentPath(): string | null {
  return currentPath()
}

/**
 * Where a wikilink body points from the current document. Without a known
 * workspace index, the note is assumed to sit next to the document.
 */
export function resolveWikiTarget(body: string, from = currentPath()): LinkTarget | null {
  const { target } = parseWikiLink(body)
  if (!target) return null
  if (resolver) {
    const at = from ?? resolver.root + (resolver.root.includes('\\') ? '\\' : '/') + '_'
    return resolver.resolve(at, target, true)
  }
  if (!from) return null
  const dir = from.replace(/[\\/][^\\/]*$/, '')
  const sep = from.includes('\\') ? '\\' : '/'
  const name = /\.[^.\\/]+$/.test(target) ? target : `${target}.md`
  return { path: dir + sep + name.replace(/[\\/]/g, sep), exists: true }
}
