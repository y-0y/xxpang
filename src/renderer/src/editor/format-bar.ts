/**
 * The floating format bar: shown above selected text in edit mode, with
 * the common inline and block formats (as in Typora, Notion or Obsidian).
 * Buttons run the app's format commands, so shortcuts and the bar agree.
 */
import { selectionTooltipCoords } from './selection-tooltip'
import { type EditorState, type Extension, StateField } from '@codemirror/state'
import { EditorView, showTooltip, type Tooltip } from '@codemirror/view'
import { ICONS, type IconName } from '../components/Icon.svelte'
import { appendMarkControls, markBarTheme } from './mark-bar'

export interface FormatButton {
  id: string
  label: string
  title: string
  className?: string
  /** Drawn with the app's line icons (the same as the Aa panel), not as text. */
  icon?: IconName
}

export const FORMAT_BUTTONS: (FormatButton | 'sep')[] = [
  { id: 'format.bold', label: 'B', title: '粗体 (Ctrl+B)', className: 'b' },
  { id: 'format.italic', label: 'I', title: '斜体 (Ctrl+I)', className: 'i' },
  { id: 'format.strike', label: 'S', title: '删除线', className: 's' },
  { id: 'format.code', label: '行内代码', title: '行内代码 (Ctrl+E)', icon: 'code' },
  { id: 'format.link', label: '链接', title: '链接 (Ctrl+K)', icon: 'link' },
  { id: 'format.mathInline', label: '行内公式', title: '行内公式 $…$', icon: 'sigma' },
  'sep',
  { id: 'format.heading1', label: 'H1', title: '一级标题 (Ctrl+1)' },
  { id: 'format.heading2', label: 'H2', title: '二级标题 (Ctrl+2)' },
  { id: 'format.heading3', label: 'H3', title: '三级标题 (Ctrl+3)' },
  { id: 'format.quote', label: '引用', title: '引用', icon: 'quote' },
  { id: 'format.bullet', label: '无序列表', title: '无序列表', icon: 'list-bullet' }
]

const SVG = 'http://www.w3.org/2000/svg'

function lineIcon(name: IconName): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg')
  const attrs = { width: '15', height: '15', viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.7', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' }
  for (const [key, value] of Object.entries(attrs)) svg.setAttribute(key, value)
  svg.replaceChildren(...ICONS[name].map((d) => { const path = document.createElementNS(SVG, 'path'); path.setAttribute('d', d); return path }))
  return svg
}

function barTooltip(state: EditorState, run: (id: string) => void): Tooltip | null {
  const main = state.selection.main
  if (main.empty || state.selection.ranges.length > 1 || state.readOnly) return null
  return {
    pos: main.from,
    end: main.to,
    above: true,
    arrow: false,
    create: (view) => {
      const dom = document.createElement('div')
      dom.className = 'cm-format-bar'
      dom.setAttribute('role', 'toolbar')
      dom.setAttribute('aria-label', '格式')
      for (const item of FORMAT_BUTTONS) {
        if (item === 'sep') {
          const sep = document.createElement('span')
          sep.className = 'cm-format-sep'
          dom.append(sep)
          continue
        }
        const button = document.createElement('button')
        button.type = 'button'
        if (item.icon) button.append(lineIcon(item.icon))
        else button.textContent = item.label
        button.title = item.title
        button.setAttribute('aria-label', item.title)
        button.dataset.command = item.id
        if (item.className) button.classList.add(`cm-format-${item.className}`)
        // mousedown, so the selection stays where it is.
        button.addEventListener('mousedown', (event) => {
          if (event.button !== 0) return
          event.preventDefault()
          run(item.id)
        })
        // Keyboard and assistive technologies synthesize click without mousedown.
        button.addEventListener('click', (event) => { if (event.detail === 0) run(item.id) })
        dom.append(button)
      }
      // The same highlight / underline controls as reading mode's bar.
      dom.append(Object.assign(document.createElement('span'), { className: 'cm-format-sep' }))
      appendMarkControls(dom, state, run)
      return { dom, offset: { x: 0, y: 6 }, getCoords: (pos) => selectionTooltipCoords(view, state.doc, pos) }
    }
  }
}

const theme = EditorView.baseTheme({
  '.cm-tooltip.cm-tooltip-above:has(.cm-format-bar), .cm-tooltip:has(> .cm-format-bar)': {
    border: 'none',
    background: 'transparent',
    boxShadow: 'none'
  },
  '.cm-format-bar': {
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
  '.cm-format-bar button': {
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
  '.cm-format-bar button:focus-visible': { outline: '2px solid var(--focus-ring)', outlineOffset: '-2px' },
  '.cm-format-bar button:hover': { backgroundColor: 'var(--bg-hover)' },
  '.cm-format-bar button svg': { display: 'block', margin: '0 auto' },
  '.cm-format-bar .cm-format-b': { fontWeight: '800' },
  '.cm-format-bar .cm-format-i': { fontStyle: 'italic', fontFamily: 'Georgia, serif' },
  '.cm-format-bar .cm-format-s': { textDecoration: 'line-through' },
  '.cm-format-bar .cm-format-code': { fontFamily: 'var(--font-code)', fontSize: '11px' },
  '.cm-format-sep': { width: '1px', height: '16px', margin: '0 3px', backgroundColor: 'var(--border-subtle)' }
})

/** The bar above a selection; `run` performs a format command by id. */
export function formatBar(run: (id: string) => void): Extension {
  const field = StateField.define<Tooltip | null>({
    create: (state) => barTooltip(state, run),
    update(value, tr) {
      if (!tr.selection && !tr.docChanged) return value
      return barTooltip(tr.state, run)
    },
    provide: (f) => showTooltip.from(f)
  })
  return [field, theme, markBarTheme]
}
