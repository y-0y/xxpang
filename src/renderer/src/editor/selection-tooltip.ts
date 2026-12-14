import type { Text } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'

const hidden = { left: -1e6, right: -1e6, top: -1e6, bottom: -1e6 }

/** A previously queued tooltip measure may run after setState switches tabs. */
export function selectionTooltipCoords(view: EditorView, doc: Text, pos: number) {
  if (view.state.doc !== doc || pos < 0 || pos > doc.length) return hidden
  return view.coordsAtPos(pos) ?? hidden
}
