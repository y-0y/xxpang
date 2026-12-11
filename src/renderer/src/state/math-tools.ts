/**
 * Formula tools on the active document: fixing one formula from its menu,
 * and checking (and fixing) every formula at once.
 */
import { ensureSyntaxTree } from '@codemirror/language'
import { EditorView } from '@codemirror/view'
import { delimiterChanges, documentFormulas, formulaAt, type DocFormula } from '../editor/math'
import { canFix, checkTex, fixTex } from '../lib/math-lint'
import type { MenuEntry } from './ui.svelte'
import { tabs } from './tabs.svelte'
import { ui } from './ui.svelte'

/** All formulas of the active document, with the syntax tree fully parsed. */
function formulasOf(view: EditorView): DocFormula[] {
  ensureSyntaxTree(view.state, view.state.doc.length, 3000)
  return documentFormulas(view.state)
}

/** Replaces formulas' TeX with its fixed version, as one undo step. */
function applyFixes(view: EditorView, formulas: DocFormula[]): number {
  const changes: { from: number; to: number; insert: string }[] = []
  for (const f of formulas) {
    const source = view.state.sliceDoc(f.texFrom, f.texTo)
    const fixed = fixTex(source)
    if (fixed !== source) changes.push({ from: f.texFrom, to: f.texTo, insert: fixed })
  }
  if (changes.length) view.dispatch({ changes, userEvent: 'input.fix' })
  return changes.length
}

/** Menu entries for a formula with problems: what is wrong, and the fix. */
export function formulaIssueEntries(view: EditorView, element: HTMLElement, tex: string): MenuEntry[] {
  const issues = checkTex(tex)
  if (!issues.length) return []
  const entries: MenuEntry[] = []
  if (canFix(tex)) {
    const labels = issues.flatMap((issue) => (issue.fixLabel ? [issue.fixLabel] : []))
    entries.push({
      label: `自动修复公式（${labels.slice(0, 2).join('，')}${labels.length > 2 ? ' …' : ''}）`,
      run: () => {
        const formula = formulaAt(view.state, view.posAtDOM(element), tex)
        if (!formula || !applyFixes(view, [formula])) ui.toast('没有找到这个公式的源码，未修改。', 'warning')
        else ui.toast('已修复公式，可用 Ctrl+Z 撤销。', 'success')
      }
    })
  }
  // Clicking a problem opens the formula's source, like "编辑公式源码".
  const edit = () => editFormulaSource(view, element, tex)
  for (const issue of issues.slice(0, 3)) entries.push({ label: `${issue.severity === 'error' ? '✖' : '⚠'} ${issue.message}`, run: edit })
  entries.push({ label: '编辑公式源码', run: edit })
  entries.push({ label: '检查全文公式…', run: () => checkFormulas() })
  entries.push('separator')
  return entries
}

/** Switches to edit mode (from reading mode) and selects the formula's TeX. */
export function editFormulaSource(view: EditorView, element: HTMLElement, tex: string): void {
  // Find the source before the mode switch redraws (and detaches) the widget.
  const formula = formulaAt(view.state, view.posAtDOM(element), tex)
  if (!formula) {
    ui.toast('没有找到这个公式的源码。', 'warning')
    return
  }
  const tab = tabs.active
  if (tab?.markdown && tab.mode === 'reading') tabs.setMode(tab.id, 'edit')
  requestAnimationFrame(() => {
    const live = tabs.view
    if (!live) return
    live.dispatch({ selection: { anchor: formula.texFrom, head: formula.texTo }, effects: EditorView.scrollIntoView(formula.texFrom, { y: 'center' }) })
    live.focus()
  })
}

/**
 * Rewrites formula delimiters ($ ⇄ \( \), $$ ⇄ \[ \]) in the selection, or in
 * the whole document when nothing is selected. One undo step.
 */
export function convertDelimiters(target: 'dollar' | 'latex'): void {
  const view = tabs.view
  if (!view || !tabs.active?.markdown) return
  ensureSyntaxTree(view.state, view.state.doc.length, 3000)
  const { from, to, empty } = view.state.selection.main
  const changes = empty ? delimiterChanges(view.state, target) : delimiterChanges(view.state, target, from, to)
  const where = empty ? '全文' : '选中内容'
  if (!changes.length) {
    ui.toast(`${where}中没有需要转换的公式。`, 'info')
    return
  }
  view.dispatch({ changes, userEvent: 'input.convert' })
  const style = target === 'dollar' ? '$…$ / $$…$$' : '\\(…\\) / \\[…\\]'
  ui.toast(`已将${where}的公式写法转换为 ${style}，可用 Ctrl+Z 撤销。`, 'success')
}

/** "Check formulas": lists every problem in the document; picking one jumps to it. */
export function checkFormulas(): void {
  const view = tabs.view
  if (!view || !tabs.active?.markdown) return
  const formulas = formulasOf(view)
  const problems = formulas.flatMap((formula) => checkTex(formula.tex).map((issue) => ({ formula, issue })))
  if (!problems.length) {
    ui.toast(`未发现公式问题（共检查 ${formulas.length} 个公式）。`, 'success')
    return
  }
  const fixable = formulas.filter((f) => canFix(f.tex))
  const items = problems.map(({ formula, issue }, i) => ({
    id: String(i),
    label: `${issue.severity === 'error' ? '✖' : '⚠'} ${issue.message}`,
    detail: `第 ${view.state.doc.lineAt(formula.from).number} 行 · ${formula.tex.replace(/\s+/g, ' ').slice(0, 48)}`
  }))
  if (fixable.length) items.unshift({ id: 'fix-all', label: `一键修复全部可自动修复的问题（${fixable.length} 个公式）`, detail: '可用 Ctrl+Z 撤销' })
  ui.openPicker({
    placeholder: `公式检查：${problems.length} 个问题`,
    items,
    onPick: (item) => {
      if (item.id === 'fix-all') {
        const count = applyFixes(view, fixable)
        ui.toast(`已修复 ${count} 个公式，可用 Ctrl+Z 撤销。`, 'success')
        return
      }
      const { formula } = problems[Number(item.id)]
      view.dispatch({ selection: { anchor: formula.from, head: formula.to }, effects: EditorView.scrollIntoView(formula.from, { y: 'center' }) })
      view.focus()
    }
  })
}
