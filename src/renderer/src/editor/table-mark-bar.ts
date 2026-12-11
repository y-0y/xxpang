/** The mark bar for native selections inside table widgets. */
import { EditorState, type Extension } from '@codemirror/state'
import { type EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view'
import { createMarkBar } from './mark-bar'
import { selectedCellRange } from './tables'

export function tableMarkBar(run: (id: string) => void): Extension {
  return ViewPlugin.fromClass(class {
    private readonly doc: Document
    private readonly tooltip: HTMLDivElement
    private selecting = false

    constructor(private readonly view: EditorView) {
      this.doc = view.dom.ownerDocument
      this.tooltip = this.doc.createElement('div')
      this.tooltip.className = 'cm-cell-mark-tooltip'
      this.doc.addEventListener('mousedown', this.onDown, true)
      this.doc.addEventListener('mouseup', this.onUp)
      this.doc.addEventListener('selectionchange', this.onSelection, true)
      view.dom.addEventListener('scroll', this.hide, true)
      view.contentDOM.addEventListener('focusout', this.hide)
    }

    update(update: ViewUpdate) {
      if (update.docChanged || update.selectionSet) this.hide()
    }

    destroy() {
      this.hide()
      this.doc.removeEventListener('mousedown', this.onDown, true)
      this.doc.removeEventListener('mouseup', this.onUp)
      this.doc.removeEventListener('selectionchange', this.onSelection, true)
      this.view.dom.removeEventListener('scroll', this.hide, true)
      this.view.contentDOM.removeEventListener('focusout', this.hide)
    }

    private readonly hide = () => this.tooltip.remove()

    private readonly onDown = (event: MouseEvent) => {
      const target = event.target
      if (!(target instanceof Element) || this.tooltip.contains(target)) return
      this.selecting = event.button === 0 && this.view.contentDOM.contains(target) &&
        Boolean(target.closest('.cm-lp-table-wrap'))
      this.hide()
    }

    private readonly onUp = () => {
      if (!this.selecting) return
      this.selecting = false
      this.refresh(this.input())
    }

    private readonly onSelection = (event: Event) => {
      if (this.selecting || (!this.tooltip.isConnected && !(event.target instanceof HTMLTextAreaElement))) return
      const input = this.input()
      if (input && event.target === input) this.refresh(input)
      else if (!input && this.doc.getSelection()?.isCollapsed) this.hide()
    }

    private input(): HTMLTextAreaElement | null {
      const input = this.doc.activeElement
      return input instanceof HTMLTextAreaElement && input.classList.contains('cm-lp-table-input') &&
        this.view.contentDOM.contains(input) ? input : null
    }

    private refresh(input: HTMLTextAreaElement | null): void {
      if (input) {
        const { value, selectionStart: from, selectionEnd: to } = input
        if (!value.slice(from, to).trim()) return this.hide()
        const state = EditorState.create({ doc: value, selection: { anchor: from, head: to } })
        this.show(state, input.getBoundingClientRect())
        return
      }

      const cell = selectedCellRange(this.view)
      if (!cell) return this.hide()
      const { from, to, domRange } = cell
      const state = this.view.state.update({ selection: { anchor: from, head: to } }).state
      this.show(state, domRange.getBoundingClientRect())
    }

    private show(state: EditorState, anchor: DOMRect): void {
      // Keep the selection inside the widget. A view dispatch here would move
      // the browser's selection back to CodeMirror's document cursor.
      const { tooltip, view } = this
      tooltip.replaceChildren(createMarkBar(state, run))
      view.dom.append(tooltip)
      const editor = view.dom.getBoundingClientRect()
      const { width, height } = tooltip.getBoundingClientRect()
      const above = anchor.top - editor.top - height - 6
      const left = Math.max(0, Math.min(anchor.left - editor.left, editor.width - width))
      tooltip.style.left = `${left}px`
      tooltip.style.top = `${above >= 0 ? above : anchor.bottom - editor.top + 6}px`
    }
  })
}
