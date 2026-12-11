/**
 * "Copy for Word": the selection (or the whole document) as formatted text
 * whose formulas paste into Word as editable equations.
 */
import { ensureSyntaxTree } from '@codemirror/language'
import type { EditorState } from '@codemirror/state'
import { documentFormulas, equationIndexOf } from '../editor/math'
import { call, errorMessage } from '../lib/api'
import { equationRows } from '../lib/equation-refs'
import { markdownToHtml } from '../lib/export-html'
import { dirname } from '../lib/paths'
import { absolutizeImages, wordClipboardDocument } from '../lib/word-clipboard'
import { tabs } from './tabs.svelte'
import { ui } from './ui.svelte'

/** The range to copy: the selection, widened so no formula is cut in half; else the whole document. */
export function copyRange(state: EditorState): { from: number; to: number } {
  const { from, to, empty } = state.selection.main
  if (empty) return { from: 0, to: state.doc.length }
  let start = from
  let end = to
  for (const f of documentFormulas(state)) {
    if (f.from < start && f.to > start) start = f.from
    if (f.from < end && f.to > end) end = f.to
  }
  return { from: start, to: end }
}

/** Automatic equation numbers used by display formulas before `pos`. */
function numbersBefore(state: EditorState, pos: number): number {
  return documentFormulas(state)
    .filter((f) => f.kind === 'block' && f.from < pos)
    .reduce((sum, f) => sum + equationRows(f.tex).filter((row) => row.auto).length, 0)
}

export async function copyAsWord(): Promise<void> {
  const tab = tabs.active
  const view = tabs.view
  if (!tab?.markdown || !view) return
  ensureSyntaxTree(view.state, view.state.doc.length, 3000)
  const { from, to } = copyRange(view.state)
  const markdown = view.state.sliceDoc(from, to)
  if (!markdown.trim()) return
  try {
    const html = await markdownToHtml(markdown, undefined, {
      math: 'word',
      labels: equationIndexOf(view.state).labels,
      numbersBefore: numbersBefore(view.state, from)
    })
    const formulas = (html.match(/<!--\[if gte msEquation 12\]>/g) ?? []).length
    await call('clipboard:write-html', wordClipboardDocument(absolutizeImages(html, tab.path ? dirname(tab.path) : null)), markdown)
    const what = view.state.selection.main.empty ? '全文' : '选中内容'
    ui.toast(`已将${what}复制为 Word 格式${formulas ? `（${formulas} 个公式）` : ''}，在 Word 中粘贴即可。`, 'success')
  } catch (error) {
    ui.toast(`复制失败：${errorMessage(error)}`, 'error')
  }
}
