import { SearchQuery, closeSearchPanel, getSearchQuery, replaceAll, replaceNext, selectMatches, setSearchQuery } from '@codemirror/search'
import { EditorSelection } from '@codemirror/state'
import { EditorView, type Panel, type ViewUpdate } from '@codemirror/view'
import { DocumentFindIndex } from './document-find-index'
import './document-find.css'

function el<K extends keyof HTMLElementTagNameMap>(name: K, cls = '', text = '') {
  const element = document.createElement(name)
  if (cls) element.className = cls
  if (text) element.textContent = text
  return element
}

type Glyph = 'search' | 'prev' | 'next' | 'close' | 'options'
const paths: Record<Glyph, string> = {
  search: 'M10.7 10.7 14.5 14.5 M12 7.1a4.9 4.9 0 1 1-9.8 0 4.9 4.9 0 0 1 9.8 0Z',
  prev: 'm3.5 10 4.5-4.5 4.5 4.5', next: 'm3.5 6 4.5 4.5L12.5 6',
  close: 'm4 4 8 8 M12 4l-8 8', options: 'M2 5h4m4 0h4M2 11h7m4 0h1 M8 3v4m3 2v4'
}
function glyph(name: Glyph) {
  const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('viewBox', '0 0 16 16')
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('focusable', 'false')
  const path = document.createElementNS(ns, 'path')
  path.setAttribute('d', paths[name])
  svg.append(path)
  return svg
}
function button(label: string, action: () => void, icon?: Glyph, keys = '') {
  const b = el('button', icon ? 'find-icon' : 'find-action')
  b.type = 'button'
  b.setAttribute('aria-label', label)
  b.title = keys ? label + ' · ' + keys : label
  b.append(icon ? glyph(icon) : label)
  b.onclick = action
  return b
}
function input(label: string) {
  const i = el('input')
  i.name = label === '在本文中查找' ? 'search' : 'replace'
  i.type = 'text'; i.placeholder = label; i.setAttribute('aria-label', label)
  i.spellcheck = false; i.autocomplete = 'off'
  return i
}

/** The panel belongs to CM's per-tab editor state. Nothing is stored on disk. */
export function documentFindPanel(view: EditorView): Panel {
  const dom = el('div', 'document-find')
  dom.setAttribute('role', 'search'); dom.setAttribute('aria-label', '本篇查找')
  const main = el('div', 'find-row')
  const field = el('div', 'find-field')
  const word = input('在本文中查找'), replacement = input('替换为')
  word.setAttribute('main-field', 'true')
  const count = el('output', 'find-count'); count.setAttribute('aria-live', 'polite')
  const context = el('div', 'find-context')
  context.title = '按文档原文定位，包含 Markdown 标记和表格、公式源码'
  const options = el('div', 'find-options'), replaceRow = el('div', 'find-replace')
  const advanced = button('查找选项', () => {
    options.hidden = !options.hidden
    advanced.setAttribute('aria-expanded', String(!options.hidden))
    refreshControls()
  }, 'options')
  advanced.setAttribute('aria-expanded', 'false')
  const prev = button('上一处', () => navigate(-1), 'prev', 'Shift+Enter')
  const next = button('下一处', () => navigate(1), 'next', 'Enter')
  const close = button('关闭查找', () => closeSearchPanel(view), 'close', 'Esc')
  const checks = ['区分大小写', '全词', '正则'].map((name) => {
    const label = el('label'), check = el('input')
    check.type = 'checkbox'; check.onchange = commit
    label.append(check, name); options.append(label); return check
  })
  const selectAll = button('全选匹配项', () => selectMatches(view))
  options.append(selectAll)
  replaceRow.append(replacement, button('替换', () => replaceNext(view)), button('全部替换', () => replaceAll(view)))
  options.hidden = true
  field.append(glyph('search'), word, count)
  main.append(field, prev, next, advanced, close)
  dom.append(main, context, options, replaceRow)

  let query = getSearchQuery(view.state), index: DocumentFindIndex | null = null
  let timer: ReturnType<typeof setTimeout> | undefined, closed = false
  let current = -1, pendingStep = 0, pendingScroll = false, frame = 0
  let markedCell: HTMLElement | null = null
  let origin = view.state.selection.main.empty && view.viewport.from > view.state.selection.main.head
    ? view.viewport.from : view.state.selection.main.from

  function apply(q: SearchQuery) {
    query = q; word.value = q.search; replacement.value = q.replace
    checks[0].checked = q.caseSensitive; checks[1].checked = q.wholeWord; checks[2].checked = q.regexp
  }
  function commit() {
    const q = new SearchQuery({ search: word.value, replace: replacement.value, caseSensitive: checks[0].checked,
      wholeWord: checks[1].checked, regexp: checks[2].checked, literal: !checks[2].checked })
    if (!q.eq(query)) view.dispatch({ effects: setSearchQuery.of(q) })
  }
  function refreshControls() {
    replaceRow.hidden = options.hidden || view.state.readOnly
    selectAll.disabled = !index?.done || !index.count || index.count > 1000
    for (const b of replaceRow.querySelectorAll('button')) b.disabled = view.state.readOnly || !query.valid
  }
  function clearCell() {
    markedCell?.classList.remove('doc-find-cell'); markedCell = null
    cancelAnimationFrame(frame)
  }
  function updateCell(from: number, to: number, scroll: boolean) {
    clearCell()
    if (!view.state.readOnly) return
    frame = requestAnimationFrame(() => {
      if (closed) return
      for (const wrap of view.contentDOM.querySelectorAll<HTMLElement>('.cm-lp-table-wrap')) {
        const base = view.posAtDOM(wrap)
        if (base > from) continue
        const cell = Array.from(wrap.querySelectorAll<HTMLElement>('[data-from][data-to]')).find(c =>
          base + Number(c.dataset.from) <= from && base + Number(c.dataset.to) >= to)
        if (!cell) continue
        markedCell = cell
        cell.classList.add('doc-find-cell')
        if (scroll) cell.scrollIntoView({ block: 'nearest', inline: 'nearest' })
        break
      }
    })
  }
  function status() {
    clearCell()
    const valid = Boolean(query.valid), total = index?.count ?? 0
    const ready = Boolean(index?.done)
    const caption = !query.search ? '' : !valid ? '正则无效' : !ready ? '查找中…' : !total ? '无匹配' :
      current < 0 ? total + ' 处' : (current + 1) + ' / ' + total
    if (count.textContent !== caption) count.textContent = caption
    prev.disabled = next.disabled = !ready || !total
    refreshControls()
    context.replaceChildren()
    const hit = ready && current >= 0 ? index?.at(current) : null
    context.hidden = !hit
    if (hit) {
      const line = view.state.doc.lineAt(hit.from)
      const from = Math.max(line.from, hit.from - 28)
      const end = Math.min(hit.to, hit.from + 60), last = view.state.doc.lineAt(hit.to)
      const stamp = el('span', 'line-stamp', '第 ' + line.number + ' 行')
      const excerpt = el('span', 'find-excerpt')
      const mark = el('mark', '', view.state.sliceDoc(hit.from, end) || '▏')
      excerpt.append((from > line.from ? '…' : '') + view.state.sliceDoc(from, hit.from), mark,
        end < hit.to ? '…' : view.state.sliceDoc(hit.to, Math.min(last.to, hit.to + 45)))
      context.append(stamp, excerpt)
      updateCell(hit.from, hit.to, pendingScroll)
    }
    pendingScroll = false
  }
  function choose(i: number) {
    if (!index?.done || !index.count) return
    current = ((i % index.count) + index.count) % index.count
    const hit = index.at(current)
    if (!hit) return
    pendingScroll = true
    const range = EditorSelection.range(hit.from, hit.to)
    view.dispatch({ selection: EditorSelection.create([range]), effects: EditorView.scrollIntoView(range, { y: 'center' }), userEvent: 'select.search' })
  }
  function navigate(step: number) {
    if (!index?.done) { pendingStep += step; return }
    if (!index.count) return
    if (current >= 0) choose(current + step)
    else {
      const i = index.lowerBound(view.state.selection.main.from)
      choose(step > 0 ? i : i - 1)
    }
  }
  function rescan(jump: boolean) {
    clearTimeout(timer); index = null; current = -1; pendingStep = 0
    if (!query.valid) { status(); return }
    const state = view.state
    const work = index = new DocumentFindIndex(state, query)
    status()
    function scan() {
      if (closed || index !== work || view.state.doc !== state.doc) return
      work.advance()
      if (!work.done) { timer = setTimeout(scan, 0); return }
      if (work.count && jump) {
        let i = work.lowerBound(origin)
        if (i === work.count) i = 0
        choose(i + pendingStep)
      } else syncSelection()
    }
    timer = setTimeout(scan, 30)
  }
  function syncSelection() {
    const sel = view.state.selection.main
    current = -1
    if (index?.done && index.count) {
      const i = index.lowerBound(sel.from), hit = index.at(i)
      if (hit?.from === sel.from && hit.to === sel.to) current = i
    }
    status()
  }
  word.oninput = (e) => { if (!(e as InputEvent).isComposing) commit() }
  word.addEventListener('compositionend', commit)
  replacement.oninput = commit
  dom.onkeydown = (event) => {
    if (event.isComposing || event.keyCode === 229) return
    if (event.key === 'Escape') closeSearchPanel(view)
    else if (event.key === 'Enter' && event.target === replacement) replaceNext(view)
    else if ((event.key === 'Enter' && event.target === word) || event.key === 'F3' ||
        ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'g')) navigate(event.shiftKey ? -1 : 1)
    else if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'f') { word.focus(); word.select() }
    else return
    event.preventDefault(); event.stopPropagation()
  }
  apply(query)
  return {
    dom, top: true,
    mount() { word.focus(); word.select(); rescan(true) },
    update(update: ViewUpdate) {
      const q = getSearchQuery(view.state)
      const changed = q.search !== query.search || q.caseSensitive !== query.caseSensitive || q.regexp !== query.regexp ||
        q.wholeWord !== query.wholeWord || q.literal !== query.literal
      if (q !== query) apply(q)
      if (changed || update.docChanged) rescan(changed)
      else if (update.selectionSet) syncSelection()
      else if (update.startState.readOnly !== update.state.readOnly) { refreshControls(); syncSelection() }
    },
    destroy() { closed = true; clearTimeout(timer); clearCell() }
  }
}
