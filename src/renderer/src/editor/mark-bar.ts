/**
 * The marking bar: after a mouse selection, a small bar above it offers the
 * highlight colors, underline and (on marked text) clear. Reading mode shows
 * it on its own; edit mode adds the same controls to the format bar.
 */
import { selectionTooltipCoords } from './selection-tooltip'
import { EditorSelection, EditorState, type Extension, StateEffect, StateField } from '@codemirror/state'
import { EditorView, showTooltip, type Tooltip, ViewPlugin } from '@codemirror/view'
import { HIGHLIGHT_COLORS, HIGHLIGHT_LABELS, marksAt, type MarkStyle } from '../lib/highlight-mark'
import { shortcutHint } from '../lib/shortcut-hints'

export interface MarkControl {
  /** Command run by the button. */
  id: string
  style: MarkStyle | 'clear'
  title: string
  /** The selection already has this style. */
  active: boolean
}

export const MARK_COMMANDS: Record<MarkStyle, string> = {
  yellow: 'format.highlight',
  green: 'format.highlightGreen',
  blue: 'format.highlightBlue',
  red: 'format.highlightRed',
  underline: 'format.underline'
}

const COMMAND = MARK_COMMANDS
const withKey = (title: string, id: string) => {
  const key = shortcutHint(id)
  return key ? `${title} (${key})` : title
}

/** The bar's buttons for the current selection. */
export function markControls(state: EditorState): MarkControl[] {
  const applied = new Set(marksAt(state).map((m) => m.style))
  const controls: MarkControl[] = HIGHLIGHT_COLORS.map((color) => ({
    id: COMMAND[color],
    style: color,
    title: applied.has(color) ? `取消${HIGHLIGHT_LABELS[color]}高亮` : withKey(`${HIGHLIGHT_LABELS[color]}高亮`, COMMAND[color]),
    active: applied.has(color)
  }))
  controls.push({ id: COMMAND.underline, style: 'underline', title: applied.has('underline') ? '取消下划线' : withKey('下划线', COMMAND.underline), active: applied.has('underline') })
  if (applied.size) controls.push({ id: 'format.highlightClear', style: 'clear', title: '清除标记', active: false })
  return controls
}

/** Builds the buttons into `dom`; `run` performs a command by id. */
export function appendMarkControls(dom: HTMLElement, state: EditorState, run: (id: string) => void): void {
  for (const control of markControls(state)) {
    const button = document.createElement('button')
    button.type = 'button'
    button.title = control.title
    button.setAttribute('aria-label', control.title)
    button.setAttribute('aria-pressed', String(control.active))
    button.dataset.command = control.id
    button.className = `cm-mark-btn cm-mark-${control.style}`
    if (control.style === 'underline') button.textContent = 'U'
    else if (control.style === 'clear') button.textContent = '✕'
    else button.append(Object.assign(document.createElement('span'), { className: 'cm-mark-dot' }))
    // mousedown, so the selection stays where it is.
    button.addEventListener('mousedown', (event) => {
      if (event.button !== 0) return
      event.preventDefault()
      run(control.id)
    })
    // Keyboard and assistive technologies synthesize click without mousedown.
    button.addEventListener('click', (event) => { if (event.detail === 0) run(control.id) })
    dom.append(button)
  }
}

/** Opens (true) or closes the bar; sent after a mouse selection ends. */
export const openMarkBar = StateEffect.define<boolean>()

/** Whether the bar is open: from a mouse selection until the selection moves on. */
export const markBarOpen = StateField.define<boolean>({
  create: () => false,
  update(open, tr) {
    for (const effect of tr.effects) if (effect.is(openMarkBar)) return effect.value
    if (tr.state.selection.main.empty) return false
    // Marking replaces the text and keeps it selected: stay open to recolor or undo.
    if (tr.docChanged) return open
    return tr.selection ? false : open
  }
})

/** A pointer start/end in paragraph spacing should not select the empty row. */
const readingPointerSelection = EditorState.transactionFilter.of((tr) => {
  const selected = tr.selection
  if (!selected || !tr.isUserEvent('select.pointer')) return tr
  const doc = tr.newDoc
  const ranges = selected.ranges.map((range) => {
    let { from, to } = range
    while (from < to) {
      const line = doc.lineAt(from)
      if (line.text.trim()) break
      from = line.to + 1
    }
    while (from < to) {
      const line = doc.lineAt(to)
      if (to !== line.from && line.text.trim()) break
      to = line.from - 1
    }
    if (from >= to || (from === range.from && to === range.to)) return range
    return range.anchor <= range.head ? EditorSelection.range(from, to) : EditorSelection.range(to, from)
  })
  const selection = EditorSelection.create(ranges, selected.mainIndex)
  return selection.eq(selected) ? tr : [tr, { selection, sequential: true }]
})

/** Opens the bar when a mouse drag or double-click leaves text selected. */
const pointerWatcher = ViewPlugin.fromClass(
  class {
    /** A left-button press in the text; set by the mousedown handler below. */
    selecting = false
    private readonly onUp = () => {
      if (!this.selecting) return
      this.selecting = false
      // Let CodeMirror finish the selection first.
      setTimeout(() => {
        if (!this.view.state.selection.main.empty) this.view.dispatch({ effects: openMarkBar.of(true) })
      })
    }
    constructor(private readonly view: EditorView) {
      view.contentDOM.ownerDocument.addEventListener('mouseup', this.onUp)
    }
    destroy() {
      this.view.contentDOM.ownerDocument.removeEventListener('mouseup', this.onUp)
    }
  },
  {
    eventHandlers: {
      mousedown(event) {
        if (event.button === 0) this.selecting = true
      }
    }
  }
)

export function createMarkBar(state: EditorState, run: (id: string) => void): HTMLElement {
  const dom = document.createElement('div')
  dom.className = 'cm-format-bar cm-mark-bar'
  dom.setAttribute('role', 'toolbar')
  dom.setAttribute('aria-label', '标记')
  appendMarkControls(dom, state, run)
  return dom
}

function barTooltip(state: EditorState, run: (id: string) => void): Tooltip | null {
  const main = state.selection.main
  if (!state.field(markBarOpen) || main.empty || state.selection.ranges.length > 1) return null
  return {
    pos: main.from,
    end: main.to,
    above: true,
    arrow: false,
    create: (view) => ({
      dom: createMarkBar(state, run), offset: { x: 0, y: 6 },
      getCoords: (pos) => selectionTooltipCoords(view, state.doc, pos)
    })
  }
}

export const markBarTheme = EditorView.baseTheme({
  '.cm-tooltip:has(> .cm-mark-bar)': { border: 'none', background: 'transparent', boxShadow: 'none' },
  '.cm-cell-mark-tooltip': { position: 'absolute', zIndex: '100' },
  '&:has(> .cm-cell-mark-tooltip) .cm-tooltip:has(> .cm-format-bar)': { display: 'none' },
  '.cm-mark-bar': {
    display: 'flex',
    alignItems: 'center',
    gap: '1px',
    padding: '3px',
    borderRadius: '9px',
    backgroundColor: 'var(--bg-elevated)',
    border: '1px solid var(--border-control)',
    boxShadow: 'var(--shadow-popover)',
    fontFamily: 'var(--font-ui)',
    userSelect: 'none'
  },
  '.cm-mark-btn': {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: '26px',
    height: '26px',
    padding: '0 6px',
    border: 'none',
    borderRadius: '6px',
    fontSize: '12.5px',
    color: 'var(--text-primary)',
    background: 'transparent',
    cursor: 'default'
  },
  '.cm-mark-btn:focus-visible': { outline: '2px solid var(--focus-ring)', outlineOffset: '-2px' },
  '.cm-mark-btn:hover': { backgroundColor: 'var(--bg-hover)' },
  '.cm-mark-btn[aria-pressed=true]': { backgroundColor: 'var(--accent-soft)' },
  '.cm-mark-dot': { width: '14px', height: '14px', borderRadius: '50%', boxShadow: 'inset 0 0 0 1px var(--border-subtle)' },
  '.cm-mark-yellow .cm-mark-dot': { backgroundColor: 'var(--hl-yellow)' },
  '.cm-mark-green .cm-mark-dot': { backgroundColor: 'var(--hl-green)' },
  '.cm-mark-blue .cm-mark-dot': { backgroundColor: 'var(--hl-blue)' },
  '.cm-mark-red .cm-mark-dot': { backgroundColor: 'var(--hl-red)' },
  '.cm-mark-btn[aria-pressed=true] .cm-mark-dot': { boxShadow: '0 0 0 2px var(--accent)' },
  '.cm-mark-underline': { textDecoration: 'underline', textUnderlineOffset: '3px', fontWeight: '600' },
  '.cm-mark-clear': { color: 'var(--text-secondary)', fontSize: '11px' }
})

/** Reading mode: the bar on its own, after a mouse selection. */
export function markBar(run: (id: string) => void): Extension {
  return [
    readingPointerSelection,
    markBarOpen,
    pointerWatcher,
    showTooltip.compute([markBarOpen, 'selection', 'doc'], (state) => barTooltip(state, run)),
    markBarTheme
  ]
}
