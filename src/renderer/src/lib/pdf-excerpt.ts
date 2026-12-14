import { basename, dirname, isInside, relativeTo } from './paths'

export interface PdfExcerpt {
  page: number
  text: string
}

export const MAX_EXCERPT_CHARS = 32_768

/** A citation belongs to its selected text layer, not the toolbar's current page. */
export function selectedPdfExcerpt(viewer: HTMLElement, selection: Selection | null): PdfExcerpt | null {
  if (!selection || selection.isCollapsed || selection.rangeCount !== 1) return null
  const range = selection.getRangeAt(0)
  const element = (node: Node) => node.nodeType === 1 ? node as Element : node.parentElement
  const layer = element(range.startContainer)?.closest('.textLayer')
  if (!layer || !viewer.contains(layer) || element(range.endContainer)?.closest('.textLayer') !== layer) return null
  const page = Number(layer.closest('[data-page-number]')?.getAttribute('data-page-number'))
  if (!Number.isSafeInteger(page) || page < 1) return null
  const text = selection.toString().replace(/\r\n?/g, '\n').trim()
  return text && text.length <= MAX_EXCERPT_CHARS ? { page, text } : null
}

/** Quote literal selected text rather than promoting its syntax to Markdown links, HTML or embeds. */
function literal(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/([\[\]*_`~|$!#])/g, '\\$1')
}

export type ExcerptSource =
  | { kind: 'pdf'; path: string; page: number }
  | { kind: 'markdown'; path: string | null }

export function sourceLabel(source: ExcerptSource): string {
  const name = source.path ? basename(source.path).replace(/[\r\n\t]/g, ' ') : '未命名文稿'
  return source.kind === 'pdf' ? name + ' · 第 ' + source.page + ' 页' : name
}

/** Link only two saved documents inside this workspace; never embed a machine path. */
export function formatExcerpt(source: ExcerptSource, note: string | null, root: string | null, text: string) {
  const path = source.path
  const label = literal(sourceLabel(source))
  let relative: string | null = null
  if (root && note && path && isInside(path, root) && isInside(note, root)) {
    const parts = (p: string) => relativeTo(root, p).split(/[\\/]/).filter(Boolean)
    const from = parts(dirname(note)), to = parts(path)
    const windows = /^[a-z]:|^\\\\/i.test(root)
    let i = 0
    while (i < from.length && i < to.length && (windows ? from[i].toLowerCase() === to[i].toLowerCase() : from[i] === to[i])) i++
    if (![...from, ...to].some((part) => part === '.' || part === '..'))
      relative = [...from.slice(i).map(() => '..'), ...to.slice(i)].join('/')
  }
  const href = relative && relative.split('/').map((s) => encodeURIComponent(s).replace(/[()]/g, (c) => c === '(' ? '%28' : '%29')).join('/') + (source.kind === 'pdf' ? '#page=' + source.page : '')
  const reference = href ? '[' + label + '](' + href + ')' : label
  const body = literal(text).split('\n').map((line) => line ? '> ' + line : '>').join('\n')
  return { body: body + '\n>\n> 来源：' + reference, linked: Boolean(href) }
}

export function excerptMarkdown(pdf: string, note: string | null, root: string | null, excerpt: PdfExcerpt) {
  return formatExcerpt({ kind: 'pdf', path: pdf, page: excerpt.page }, note, root, excerpt.text)
}

/** Preserve text on both sides (even if a selection exists); one undo reverses the insert. */
export function insertExcerpt(original: string, at: number, quote: string): string {
  const pos = Math.max(0, Math.min(original.length, at))
  const left = original.slice(0, pos), right = original.slice(pos)
  const padding = (s: string) => s === '' || s.endsWith('\n\n') ? '' : s.endsWith('\n') ? '\n' : '\n\n'
  const tail = !right ? '\n' : right.startsWith('\n\n') ? '' : right.startsWith('\n') ? '\n' : '\n\n'
  return left + padding(left) + quote + tail + right
}
