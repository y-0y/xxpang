/**
 * Images inside notes. `![alt](path)` and `![[image.png]]` show the picture
 * (also while the cursor is in the syntax, below it, as in Typora). Local
 * files load through the `xxpang-img:` scheme, which serves image files
 * only; web images load directly. `|300` in the alt text or embed sets a
 * width, as in Obsidian.
 */
import { syntaxTree } from '@codemirror/language'
import type { EditorState } from '@codemirror/state'
import { EditorView, WidgetType } from '@codemirror/view'
import { dirname, isWindowsPath, resolveLinkPath } from '../lib/paths'

export const IMAGE_FILE = /\.(png|jpe?g|gif|webp|avif|bmp|svg|ico)$/i

/** URL the window may load for a local image file. */
export function localImageUrl(path: string): string {
  return `xxpang-img://local/${encodeURIComponent(path)}`
}

/**
 * What an image reference loads: web and data URLs as they are, paths
 * relative to the document (or absolute) through the image scheme. Null
 * when a relative path has no document folder to resolve against.
 */
export function imageSource(target: string, documentPath: string | null): string | null {
  const raw = target.trim().replace(/^<|>$/g, '')
  if (!raw) return null
  if (/^(https?:\/\/|data:image\/)/i.test(raw)) return raw
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw) && !/^[a-z]:[\\/]/i.test(raw)) return null
  const absolute = isWindowsPath(raw) || raw.startsWith('/')
  if (!documentPath && !absolute) return null
  const path = resolveLinkPath(documentPath ? dirname(documentPath) : '/', raw)
  return path ? localImageUrl(path) : null
}

/** `alt|300` or `alt|300x200`: the alt text and an optional width. */
export function parseImageAlt(alt: string): { alt: string; width: number | null } {
  const match = /^(.*?)\|\s*(\d{1,4})(?:\s*x\s*\d{1,4})?\s*$/.exec(alt)
  if (!match) return { alt, width: null }
  return { alt: match[1].trim(), width: Number(match[2]) }
}

const WIKI_IMAGE = /^!\[\[([^\]|]+?)(?:\|([^\]]*))?\]\]$/
const MD_IMAGE = /^!\[([^\]]*)\](\([\s\S]*\))$/

/** The width an image reference asks for (`|300`, `|300x200`), or null. */
export function imageWidthOf(source: string): number | null {
  const wiki = WIKI_IMAGE.exec(source)
  if (wiki) {
    const size = /^\s*(\d{1,4})(?:\s*x\s*\d{1,4})?\s*$/.exec(wiki[2] ?? '')
    return size ? Number(size[1]) : null
  }
  const md = MD_IMAGE.exec(source)
  return md ? parseImageAlt(md[1]).width : null
}

/**
 * The same image reference with another width, in Obsidian's syntax
 * (`![alt|320](path)`, `![[file|320]]`); null width means the default size.
 * Null when `source` is not an image.
 */
export function withImageWidth(source: string, width: number | null): string | null {
  const size = width === null ? '' : `|${Math.round(width)}`
  const wiki = WIKI_IMAGE.exec(source)
  if (wiki) return `![[${wiki[1]}${size}]]`
  const md = MD_IMAGE.exec(source)
  if (!md) return null
  return `![${parseImageAlt(md[1]).alt}${size}]${md[2]}`
}

/**
 * The image reference drawn at `pos`: the picture replaces its syntax
 * (pos = start) or sits right after it while the syntax is shown (pos = end).
 */
export function imageAt(state: EditorState, pos: number): { from: number; to: number; width: number | null } | null {
  const tree = syntaxTree(state)
  for (const side of [1, -1] as const) {
    for (let node = tree.resolveInner(pos, side); node.parent; node = node.parent) {
      if (node.name !== 'Image' && node.name !== 'WikiLink') continue
      const text = state.sliceDoc(node.from, node.to)
      if (withImageWidth(text, null) === null) break
      return { from: node.from, to: node.to, width: imageWidthOf(text) }
    }
  }
  return null
}

const MIN_WIDTH = 48
/** Within this many pixels of the default size, a drag goes back to the default. */
const SNAP = 8

/**
 * The width to write after a drag: rounded, kept between 48 px and the text
 * column; null (the default size) near what the picture shows without one,
 * its own width up to the column.
 */
export function chooseWidth(width: number, natural: number, column: number): number | null {
  const fitted = Math.min(natural || column, column)
  if (Math.abs(width - fitted) <= SNAP) return null
  return Math.round(Math.min(Math.max(width, MIN_WIDTH), column))
}

/** Width of the text column a picture sits in. */
export function columnWidth(wrap: HTMLElement): number {
  const line = wrap.closest<HTMLElement>('.cm-line')
  if (!line) return wrap.getBoundingClientRect().width
  const style = getComputedStyle(line)
  return line.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
}

/** Rewrites the size of the picture drawn by `wrap`; one undo step. */
export function resizeImage(view: EditorView, wrap: HTMLElement, width: number | null): void {
  const found = imageAt(view.state, view.posAtDOM(wrap))
  if (!found) return
  const source = view.state.sliceDoc(found.from, found.to)
  const next = withImageWidth(source, width)
  if (next === null || next === source) return
  view.dispatch({ changes: { from: found.from, to: found.to, insert: next }, userEvent: 'image.resize' })
}

/** Dragging the right-edge handle: the width follows the pointer, the height keeps the shape. */
function startResize(view: EditorView, wrap: HTMLElement, img: HTMLImageElement, event: PointerEvent): void {
  if (event.button !== 0 || !view.state.facet(EditorView.editable)) return
  event.preventDefault()
  event.stopPropagation()
  const handle = event.currentTarget as HTMLElement
  const column = columnWidth(wrap)
  const start = img.getBoundingClientRect().width
  const x0 = event.clientX
  let width = start
  const badge = document.createElement('span')
  badge.className = 'cm-lp-image-size'
  wrap.append(badge)
  wrap.classList.add('cm-lp-image-resizing')
  handle.setPointerCapture(event.pointerId)
  const show = () => {
    img.style.width = `${width}px`
    const chosen = chooseWidth(width, img.naturalWidth, column)
    badge.textContent = chosen === null ? '默认大小' : `${chosen} px`
  }
  show()
  const move = (e: PointerEvent) => {
    width = Math.min(Math.max(start + e.clientX - x0, MIN_WIDTH), column)
    show()
  }
  const end = (e: PointerEvent) => {
    handle.removeEventListener('pointermove', move)
    handle.removeEventListener('pointerup', end)
    handle.removeEventListener('pointercancel', end)
    wrap.classList.remove('cm-lp-image-resizing')
    badge.remove()
    if (e.type === 'pointercancel') {
      img.style.width = ''
      view.requestMeasure()
      return
    }
    resizeImage(view, wrap, chooseWidth(width, img.naturalWidth, column))
  }
  handle.addEventListener('pointermove', move)
  handle.addEventListener('pointerup', end)
  handle.addEventListener('pointercancel', end)
}

/** Natural sizes of loaded images, so a redraw reserves the right height. */
const sizes = new Map<string, { width: number; height: number }>()

export class ImageWidget extends WidgetType {
  constructor(
    readonly src: string | null,
    readonly alt: string,
    readonly width: number | null,
    /** What the reference says, for messages. */
    readonly label: string
  ) {
    super()
  }

  eq(other: ImageWidget): boolean {
    return other.src === this.src && other.alt === this.alt && other.width === this.width && other.label === this.label
  }

  get estimatedHeight(): number {
    const size = this.src ? sizes.get(this.src) : undefined
    if (!size) return -1
    const width = Math.min(this.width ?? size.width, size.width)
    return Math.round((size.height * width) / size.width) + 8
  }

  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement('span')
    wrap.className = 'cm-lp-image'
    if (!this.src) {
      wrap.classList.add('cm-lp-image-missing')
      wrap.textContent = `图片：${this.label}（保存笔记后才能显示相对路径的图片）`
      return wrap
    }
    const img = document.createElement('img')
    img.alt = this.alt
    img.draggable = false
    img.decoding = 'async'
    const known = sizes.get(this.src)
    if (known) {
      // Reserve the right shape before it decodes, so nothing jumps.
      img.width = known.width
      img.height = known.height
    }
    if (this.width) img.style.width = `${this.width}px`
    const src = this.src
    img.addEventListener('load', () => {
      sizes.set(src, { width: img.naturalWidth, height: img.naturalHeight })
      view.requestMeasure()
    })
    img.addEventListener('error', () => {
      wrap.classList.add('cm-lp-image-missing')
      wrap.textContent = `找不到图片：${this.label}`
      view.requestMeasure()
    })
    img.src = src
    if (this.alt) img.title = this.alt
    // Edit mode: drag the right edge to resize; double-click it for the default size.
    const handle = document.createElement('span')
    handle.className = 'cm-lp-image-handle'
    handle.title = '拖动调整图片大小，双击还原'
    handle.addEventListener('pointerdown', (event) => startResize(view, wrap, img, event))
    handle.addEventListener('dblclick', (event) => {
      event.preventDefault()
      resizeImage(view, wrap, null)
    })
    wrap.append(img, handle)
    return wrap
  }

  /** Clicks reach the editor, which puts the cursor there and shows the source; the handle keeps its own. */
  ignoreEvent(event: Event): boolean {
    return event.target instanceof Element && event.target.classList.contains('cm-lp-image-handle')
  }
}

export const imageTheme = EditorView.baseTheme({
  '.cm-lp-image': {
    position: 'relative',
    display: 'inline-block',
    maxWidth: '100%',
    verticalAlign: 'bottom',
    padding: '4px 0'
  },
  '.cm-lp-image img': {
    display: 'block',
    maxWidth: '100%',
    height: 'auto',
    borderRadius: '8px',
    boxShadow: '0 1px 3px rgba(0, 0, 0, 0.12)',
    cursor: 'text'
  },
  // A slim bar on the right edge, shown on hover in edit mode.
  '.cm-lp-image-handle': {
    position: 'absolute',
    top: '50%',
    right: '6px',
    width: '6px',
    height: 'min(44px, 50%)',
    transform: 'translateY(-50%)',
    borderRadius: '3px',
    border: '1px solid var(--border-control)',
    backgroundColor: 'var(--bg-elevated)',
    boxShadow: 'var(--shadow-control)',
    cursor: 'ew-resize',
    opacity: '0',
    transition: 'opacity var(--duration-fast) var(--ease)'
  },
  // A wider target than the bar itself.
  '.cm-lp-image-handle::before': { content: '""', position: 'absolute', inset: '-6px -8px' },
  '.cm-lp-image:hover .cm-lp-image-handle, .cm-lp-image-resizing .cm-lp-image-handle': { opacity: '1' },
  '.cm-content[contenteditable="false"] .cm-lp-image-handle': { display: 'none' },
  '.cm-lp-image-resizing img': { outline: '2px solid var(--focus-ring)', outlineOffset: '1px' },
  '.cm-lp-image-size': {
    position: 'absolute',
    top: '10px',
    right: '10px',
    padding: '1px 7px',
    borderRadius: '999px',
    fontSize: '11px',
    lineHeight: '18px',
    fontVariantNumeric: 'tabular-nums',
    color: 'var(--text-secondary)',
    backgroundColor: 'var(--bg-elevated)',
    boxShadow: 'var(--shadow-control)',
    pointerEvents: 'none'
  },
  '.cm-lp-image-missing': {
    padding: '2px 8px',
    borderRadius: '6px',
    fontSize: '0.85em',
    color: 'var(--text-tertiary)',
    backgroundColor: 'var(--bg-hover)'
  }
})
