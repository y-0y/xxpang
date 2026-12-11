/**
 * Mermaid and PlantUML fenced code blocks drawn as diagrams. Reading mode
 * always shows the diagram; edit mode shows the source while the cursor is
 * inside the block, like tables.
 */
import { syntaxTree } from '@codemirror/language'
import { type EditorState, type Extension, type Range, StateEffect, StateField } from '@codemirror/state'
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate, WidgetType } from '@codemirror/view'
import {
  cachedDiagram,
  DIAGRAM_LABEL,
  type DiagramKind,
  diagramKey,
  type DiagramResult,
  type DiagramStyle,
  diagramKind,
  displayHeight,
  estimateHeight,
  MIN_DIAGRAM_SCALE,
  naturalSize,
  plantumlWidth,
  renderDiagram,
  svgImageSrc
} from '../lib/diagrams'

export interface DiagramBlock {
  from: number
  to: number
  kind: DiagramKind
  code: string
  /** Offset of the first code line, for placing the cursor. */
  codeFrom: number
}

const CONTAINERS = new Set(['Document', 'Blockquote', 'BulletList', 'OrderedList', 'ListItem'])

/** Closed ```mermaid / ```plantuml fences, expanded to whole lines. */
export function diagramBlocks(state: EditorState): DiagramBlock[] {
  const out: DiagramBlock[] = []
  const doc = state.doc
  syntaxTree(state).iterate({
    enter: (node) => {
      if (node.name === 'FencedCode') {
        const info = node.node.getChild('CodeInfo')
        const kind = info ? diagramKind(doc.sliceString(info.from, info.to)) : null
        // Still being typed (no closing fence): leave it as source.
        if (kind && node.node.getChildren('CodeMark').length >= 2) {
          const end = doc.sliceString(node.to - 1, node.to) === '\n' ? node.to - 1 : node.to
          const first = doc.lineAt(node.from)
          const last = doc.lineAt(end)
          // Everything between the fence lines; inside quotes the parser
          // splits it around the `>` markers.
          const code = last.number > first.number + 1 ? doc.sliceString(first.to + 1, last.from - 1) : ''
          out.push({
            from: first.from,
            to: last.to,
            kind,
            code: stripIndent(code),
            codeFrom: Math.min(first.to + 1, doc.length)
          })
        }
        return false
      }
      return CONTAINERS.has(node.name)
    }
  })
  return out
}

/** Code inside lists or quotes keeps its container prefix per line. */
function stripIndent(code: string): string {
  return code.replace(/^(?:[ \t]*>[ \t]?)+/gm, '')
}

// The theme lives outside the document; a version bump redraws diagrams.
let style: DiagramStyle | null = null
let styleVersion = 0
export const refreshDiagrams = StateEffect.define<null>()

/** Returns true when diagrams need redrawing for the new look. */
export function setDiagramStyle(next: DiagramStyle): boolean {
  if (style && style.theme === next.theme && style.fontFamily === next.fontFamily) return false
  style = next
  styleVersion++
  return true
}

/** Card padding, border and outer spacing around a diagram, in pixels. */
const CARD_CHROME = 36 + 2 + 12
/** Width diagrams were last laid out in, for height estimates. */
let bodyWidth = 900

/** Asks the app to show a diagram in the zoomable viewer (DiagramViewer.svelte). */
export function openDiagramViewer(kind: DiagramKind, svg: string): void {
  window.dispatchEvent(new CustomEvent('xxpang:diagram-view', { detail: { kind, svg } }))
}

/** Last measured height per diagram, so scrolling estimates stay stable. */
const heights = new Map<string, number>()

class DiagramWidget extends WidgetType {
  constructor(
    readonly kind: DiagramKind,
    readonly code: string,
    readonly codeFrom: number,
    readonly interactive: boolean,
    readonly version: number,
    /** Rendered already, so estimatedHeight is exact. */
    readonly sized: boolean
  ) {
    super()
  }

  eq(other: DiagramWidget): boolean {
    // `sized` is compared so CodeMirror re-reads the height once it is known.
    return (
      other.kind === this.kind &&
      other.code === this.code &&
      other.interactive === this.interactive &&
      other.version === this.version &&
      other.sized === this.sized
    )
  }

  /**
   * The height CodeMirror reserves before the widget is drawn. A wrong guess
   * shifts everything around the diagram once it appears, so this uses, in
   * order: the last measured height, the height computed from the rendered
   * SVG, then an estimate from the source.
   */
  get estimatedHeight(): number {
    if (!style || !this.code.trim()) return 90
    const key = diagramKey(this.kind, this.code, style)
    const measured = heights.get(key)
    if (measured) return measured
    const cached = cachedDiagram(this.kind, this.code, style)
    const size = cached?.ok ? naturalSize(this.kind, cached.svg) : null
    if (size) return displayHeight(size, bodyWidth) + CARD_CHROME
    return estimateHeight(this.kind, this.code) + CARD_CHROME
  }

  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement('div')
    wrap.className = 'cm-diagram'
    wrap.dataset.kind = this.kind
    const card = document.createElement('div')
    card.className = 'cm-diagram-card'
    const body = document.createElement('div')
    body.className = 'cm-diagram-body'
    const tools = document.createElement('div')
    tools.className = 'cm-diagram-tools'
    const badge = document.createElement('span')
    badge.className = 'cm-diagram-badge'
    badge.textContent = this.interactive ? `${DIAGRAM_LABEL[this.kind]} · 点击编辑` : DIAGRAM_LABEL[this.kind]
    tools.append(badge)
    card.append(body)
    // Outside the card, so they stay put when a wide diagram scrolls sideways.
    wrap.append(card, tools)

    const current = style
    let svg: string | null = null
    const zoom = document.createElement('button')
    zoom.type = 'button'
    zoom.className = 'cm-diagram-zoom'
    zoom.title = '放大查看（可缩放、拖动）'
    zoom.textContent = '⤢ 放大'
    zoom.hidden = true
    zoom.addEventListener('mousedown', (event) => {
      // Not a click into the source in edit mode.
      event.preventDefault()
      event.stopPropagation()
    })
    zoom.addEventListener('click', () => svg && openDiagramViewer(this.kind, svg))
    tools.append(zoom)

    const show = (result: DiagramResult) => {
      this.fill(body, result)
      if (result.ok) {
        svg = result.svg
        zoom.hidden = false
      }
      // Remember the real height, so the next estimate is exact.
      requestAnimationFrame(() => {
        if (!wrap.isConnected || !current) return
        bodyWidth = body.clientWidth || bodyWidth
        heights.set(diagramKey(this.kind, this.code, current), wrap.offsetHeight)
        view.requestMeasure()
      })
    }

    if (!current || !this.code.trim()) {
      body.className = 'cm-diagram-empty'
      body.textContent = `空的 ${DIAGRAM_LABEL[this.kind]} 图`
    } else {
      const cached = cachedDiagram(this.kind, this.code, current)
      if (cached) {
        show(cached)
      } else {
        // Hold the expected height while it renders, so nothing moves when it lands.
        body.classList.add('loading')
        body.style.minHeight = `${Math.max(60, this.estimatedHeight - CARD_CHROME)}px`
        body.textContent = this.kind === 'plantuml' ? '正在用 Java 绘制 PlantUML 图…' : '正在绘制 Mermaid 图…'
        void renderDiagram(this.kind, this.code, current).then((result) => {
          body.classList.remove('loading')
          body.style.minHeight = ''
          show(result)
        })
      }
    }

    if (this.interactive) {
      wrap.addEventListener('mousedown', (event) => {
        if (event.button !== 0) return
        event.preventDefault()
        // Where the code starts *now*: this drawing is reused while the code
        // is unchanged, so `codeFrom` goes stale once text above it changes
        // length (the click then landed in whatever moved into that spot).
        const doc = view.state.doc
        const fence = doc.lineAt(Math.min(view.posAtDOM(wrap), doc.length))
        const anchor = fence.number < doc.lines ? doc.line(fence.number + 1).from : fence.to
        view.dispatch({ selection: { anchor }, scrollIntoView: true })
        view.focus()
      })
    } else {
      // Reading mode: a click opens the zoomable viewer.
      card.addEventListener('click', (event) => {
        if (event.button === 0 && svg && !window.getSelection()?.toString()) openDiagramViewer(this.kind, svg)
      })
      card.classList.add('zoomable')
    }
    return wrap
  }

  private fill(body: HTMLElement, result: DiagramResult): void {
    body.textContent = ''
    if (!result.ok) {
      body.className = 'cm-diagram-error'
      const title = document.createElement('div')
      title.className = 'cm-diagram-error-title'
      title.textContent = `${DIAGRAM_LABEL[this.kind]} 无法渲染`
      const detail = document.createElement('pre')
      detail.textContent = result.error.split('\n').slice(0, 8).join('\n')
      body.append(title, detail)
      return
    }
    const size = naturalSize(this.kind, result.svg)
    let element: HTMLElement | SVGElement | null
    if (this.kind === 'mermaid') {
      // Sanitized by Mermaid (securityLevel: strict).
      body.innerHTML = result.svg
      element = body.querySelector('svg')
    } else {
      const img = document.createElement('img')
      img.alt = 'PlantUML'
      img.draggable = false
      // Width/height attributes give the image its aspect ratio before it decodes.
      if (size) {
        img.width = Math.round(size.width)
        img.height = Math.round(size.height)
      } else {
        const width = plantumlWidth(result.svg)
        if (width) img.style.maxWidth = `${width}px`
      }
      img.src = svgImageSrc(result.svg)
      body.append(img)
      element = img
    }
    // Fit the column, but no smaller than MIN_DIAGRAM_SCALE (the card scrolls).
    if (element && size) {
      element.style.width = '100%'
      element.style.height = 'auto'
      element.style.maxWidth = `${size.width}px`
      element.style.minWidth = `${Math.round(size.width * MIN_DIAGRAM_SCALE)}px`
    }
  }

  ignoreEvent(): boolean {
    return true
  }
}

function build(state: EditorState, reveal: boolean): DecorationSet {
  const ranges: Range<Decoration>[] = []
  for (const block of diagramBlocks(state)) {
    if (reveal && state.selection.ranges.some((r) => r.from <= block.to && r.to >= block.from)) {
      // Being edited: the source, with the rendered diagram kept below it
      // and redrawn as you type (as in Typora).
      if (block.code.trim()) {
        const preview = new DiagramWidget(block.kind, block.code, block.codeFrom, false, styleVersion, false)
        ranges.push(Decoration.widget({ widget: preview, block: true, side: 1 }).range(block.to))
      }
      continue
    }
    const sized = Boolean(style && cachedDiagram(block.kind, block.code, style))
    const widget = new DiagramWidget(block.kind, block.code, block.codeFrom, reveal, styleVersion, sized)
    ranges.push(Decoration.replace({ widget, block: true }).range(block.from, block.to))
  }
  return Decoration.set(ranges, true)
}

const diagramTheme = EditorView.baseTheme({
  // Spacing is padding, not margin: CodeMirror measures block widgets by their box.
  '.cm-diagram': {
    position: 'relative',
    padding: '6px 0',
    fontFamily: 'var(--font-editor)',
    // A wide diagram scrolls inside its card; without this its minimum width
    // would widen the whole document column (and re-wrap every line).
    contain: 'inline-size',
    width: '100%'
  },
  '.cm-diagram-card': {
    padding: '18px 16px',
    border: '1px solid color-mix(in srgb, var(--accent) 14%, var(--border-primary))',
    borderRadius: '12px',
    backgroundColor: 'var(--bg-code)',
    textAlign: 'center',
    overflowX: 'auto'
  },
  '.cm-diagram-card.zoomable': { cursor: 'zoom-in' },
  '.cm-diagram-body svg, .cm-diagram-body img': { display: 'block', margin: '0 auto', height: 'auto' },
  '.cm-diagram-body.loading, .cm-diagram-empty': {
    padding: '28px 0',
    fontSize: '0.86em',
    color: 'var(--text-tertiary)'
  },
  '.cm-diagram-body.loading': { animation: 'cm-diagram-pulse 1.2s ease-in-out infinite' },
  '@keyframes cm-diagram-pulse': { '0%, 100%': { opacity: '0.45' }, '50%': { opacity: '1' } },
  '.cm-diagram-tools': {
    position: 'absolute',
    top: '13px',
    right: '10px',
    display: 'flex',
    gap: '6px',
    opacity: '0',
    transition: 'opacity 150ms ease'
  },
  '.cm-diagram:hover .cm-diagram-tools': { opacity: '1' },
  '.cm-diagram-badge, .cm-diagram-zoom': {
    padding: '1px 8px',
    borderRadius: '6px',
    fontFamily: 'var(--font-ui)',
    fontSize: '11px',
    lineHeight: '20px',
    color: 'var(--text-secondary)',
    backgroundColor: 'color-mix(in srgb, var(--bg-elevated) 88%, transparent)',
    boxShadow: '0 0 0 0.5px var(--border-control)'
  },
  '.cm-diagram-badge': { pointerEvents: 'none' },
  '.cm-diagram-zoom': { border: 'none', cursor: 'pointer' },
  '.cm-diagram-zoom:hover': { color: 'var(--text-accent)', backgroundColor: 'var(--bg-elevated)' },
  '.cm-diagram-error': { textAlign: 'left' },
  '.cm-diagram-error-title': { fontWeight: '600', fontSize: '0.9em', color: 'var(--danger)', marginBottom: '6px' },
  '.cm-diagram-error pre': {
    margin: '0',
    whiteSpace: 'pre-wrap',
    fontFamily: 'var(--font-code)',
    fontSize: '0.8em',
    lineHeight: '1.5',
    color: 'var(--text-secondary)'
  }
})

/** Background renders finished: rebuild so the new sizes are used. */
const diagramsReady = StateEffect.define<null>()

/** Text width of the diagram body from the editor's column (padding excluded). */
function measureBodyWidth(view: EditorView): void {
  const content = view.contentDOM
  const css = getComputedStyle(content)
  // Line padding (8) plus card padding and border (34).
  const width = content.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight) - 8 - 34
  if (width > 100) bodyWidth = width
}

/**
 * Renders every diagram in the document ahead of time, including those far
 * off screen, so CodeMirror can reserve their exact height. Without this a
 * tall diagram is guessed at, and scrolling to it jumps by the difference.
 * Waits for typing to pause and skips the block being edited.
 */
const prerender = ViewPlugin.fromClass(
  class {
    private timer: ReturnType<typeof setTimeout> | null = null
    private destroyed = false

    constructor(private readonly view: EditorView) {
      this.schedule(0)
    }

    update(update: ViewUpdate): void {
      if (update.docChanged) this.schedule(700)
      else if (update.transactions.some((tr) => tr.effects.some((e) => e.is(refreshDiagrams)))) this.schedule(0)
      // Long documents are parsed in the background: diagrams further down
      // only exist in the syntax tree once the parse reaches them.
      else if (syntaxTree(update.state) !== syntaxTree(update.startState)) this.schedule(150)
    }

    private schedule(delay: number): void {
      if (this.timer) clearTimeout(this.timer)
      this.timer = setTimeout(() => this.run(), delay)
    }

    private run(): void {
      this.timer = null
      if (this.destroyed) return
      const current = style
      // At startup the editor can open a document before the app has set the
      // diagram theme: try again shortly instead of giving up.
      if (!current) {
        this.schedule(150)
        return
      }
      measureBodyWidth(this.view)
      const state = this.view.state
      const editing = (b: DiagramBlock) => state.selection.ranges.some((r) => r.from <= b.to && r.to >= b.from)
      const missing = diagramBlocks(state).filter(
        (b) => b.code.trim() && !editing(b) && !cachedDiagram(b.kind, b.code, current)
      )
      if (!missing.length) return
      void Promise.all(missing.map((b) => renderDiagram(b.kind, b.code, current))).then(() => {
        if (!this.destroyed && style === current) this.view.dispatch({ effects: diagramsReady.of(null) })
      })
    }

    destroy(): void {
      this.destroyed = true
      if (this.timer) clearTimeout(this.timer)
    }
  }
)

export function diagramPreview(reveal: boolean): Extension {
  const field = StateField.define<DecorationSet>({
    create: (state) => build(state, reveal),
    update(value, tr) {
      if (
        tr.docChanged ||
        tr.selection ||
        tr.effects.some((effect) => effect.is(refreshDiagrams) || effect.is(diagramsReady)) ||
        syntaxTree(tr.state) !== syntaxTree(tr.startState)
      ) {
        return build(tr.state, reveal)
      }
      return value
    },
    provide: (f) => EditorView.decorations.from(f)
  })
  return [field, prerender, diagramTheme]
}
