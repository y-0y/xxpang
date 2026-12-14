<script lang="ts">
  import { onMount, tick, untrack } from 'svelte'
  import { call, errorMessage } from '../lib/api'
  import { filterRows, looksMisdecoded, parseCsv, sortRows, type CsvTable } from '../lib/csv'
  import { containerPaths, flattenTree, initialExpanded, matchingPaths, parseJson, stringifyJson, type JsonValue, type ParseResult, type TreeRow } from '../lib/json-tree'
  import { clampWidth, columnContentWidth, fitColumns } from '../lib/column-fit'
  import { tooltip } from '../lib/tooltip'
  import { tabs, type TabMeta } from '../state/tabs.svelte'
  import { ui, type MenuEntry } from '../state/ui.svelte'
  import '../styles/viewer-controls.css'
  import TreeGlyph from './TreeGlyph.svelte'
  import Icon from './Icon.svelte'

  /**
   * Data viewer plugin: a .csv / .tsv file as a table, a .json file as a
   * collapsible tree. Read only; 编辑源码 opens the file as text. Both views
   * render only the rows in sight, so files of several MB scroll smoothly.
   */
  let { tab, active }: { tab: TabMeta; active: boolean } = $props()

  const path = untrack(() => (tab.viewer?.type === 'data' ? tab.viewer.path : ''))
  const format = untrack(() => (tab.viewer?.type === 'data' ? tab.viewer.format : 'json'))
  const searchLabel = format === 'csv' ? '筛选行' : '搜索键或值'

  let loading = $state(true)
  let failure = $state<string | null>(null)
  let misdecoded = $state(false)
  /** Shown when not UTF-8 (GBK from Chinese Excel, UTF-16 "Unicode text"). */
  let encoding = $state('UTF-8')
  let csv = $state.raw<CsvTable | null>(null)
  let json = $state.raw<ParseResult | null>(null)
  let query = $state('')
  let wasHidden = false

  async function load() {
    loading = true
    failure = null
    try {
      const file = await call('fs:read-for-viewing', path)
      encoding = file.encoding
      misdecoded = looksMisdecoded(file.text)
      if (format === 'csv') {
        csv = parseCsv(file.text, /\.tsv$/i.test(path) ? '\t' : undefined)
        inspected = null
      } else {
        const parsed = parseJson(file.text)
        // Keep what was open across a reload of the same document.
        if (parsed.ok && !(json?.ok)) expanded = initialExpanded(parsed.value)
        json = parsed
      }
    } catch (error) {
      failure = (error as { code?: string })?.code === 'ENOENT' ? '找不到这个文件，它可能已被移动或删除。' : errorMessage(error)
    } finally {
      loading = false
    }
  }

  onMount(() => void load())

  // Coming back to the tab (e.g. after editing the source) shows the saved file.
  $effect(() => {
    if (!active) {
      wasHidden = true
      return
    }
    if (wasHidden) {
      wasHidden = false
      untrack(() => void load())
    }
  })

  // Through main: the web clipboard API fails while the window is not focused.
  const copy = (text: string) =>
    void call('clipboard:write-text', text).then(
      () => ui.toast('已复制', 'success'),
      (error) => ui.toast('复制失败：' + errorMessage(error), 'error')
    )
  async function editSource() {
    if (encoding !== 'UTF-8') {
      await ui.alert({
        icon: 'warning',
        message: `这个文件是 ${encoding} 编码，文本编辑器只支持 UTF-8`,
        detail: '请先另存为 UTF-8 文件，再打开副本编辑。',
        buttons: [{ id: 'cancel', label: '知道了', style: 'plain' }],
        defaultId: 'cancel',
        cancelId: 'cancel'
      })
      return
    }
    void tabs.openPath(path, { asText: true })
  }
  const reveal = () => call('shell:reveal', path).catch((error) => ui.toast(errorMessage(error), 'error'))

  // ── Virtual scrolling: only the rows in sight are in the page ──────────────
  const ROW = 28
  let scrollTop = $state(0)
  let viewHeight = $state(600)
  const windowOf = (count: number) => {
    const start = Math.max(0, Math.floor(scrollTop / ROW) - 8)
    return { start, end: Math.min(count, start + Math.ceil(viewHeight / ROW) + 16) }
  }
  let scroller: HTMLDivElement | undefined = $state()

  // ── CSV ─────────────────────────────────────────────────────────────────────
  let headerRow = $state(true)
  let inspected = $state<{ row: number; column: number; value: string } | null>(null)
  let sort = $state<{ column: number; direction: 'asc' | 'desc' } | null>(null)
  const columnName = (i: number) => {
    let name = ''
    for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name
    return name
  }
  const header = $derived(csv ? Array.from({ length: csv.columns }, (_, i) => headerRow ? csv?.rows[0]?.[i] ?? '' : columnName(i)) : [])
  /** Body rows with their line in the file, so sorting keeps the original numbers. */
  const body = $derived.by(() => {
    if (!csv) return [] as { n: number; cells: string[] }[]
    const rows = headerRow ? csv.rows.slice(1) : csv.rows
    return rows.map((cells, i) => ({ n: i + 1, cells }))
  })
  const visibleRows = $derived.by(() => {
    const q = query.trim()
    let rows = q ? body.filter((r) => filterRows([r.cells], q).length > 0) : body
    if (sort) {
      const column = sort.column
      const order = sortRows(rows.map((r, i) => [r.cells[column] ?? '', String(i)]), 0, sort.direction)
      rows = order.map(([, index]) => rows[Number(index)])
    }
    return rows
  })
  const numberWidth = $derived(Math.max(44, String(body.length).length * 8 + 22))
  // ── Column widths: fitted to the content and the window, then dragged ──
  let viewWidth = $state(1000)
  let measureCanvas: HTMLCanvasElement | null = null
  function measureColumn(rows: readonly string[][], column: number, name: string): number {
    measureCanvas ??= document.createElement('canvas')
    const ctx = measureCanvas.getContext('2d')!
    const font = getComputedStyle(document.documentElement).getPropertyValue('--font-ui') || 'sans-serif'
    ctx.font = '600 12px ' + font
    const headingWidth = ctx.measureText(name || columnName(column)).width
    ctx.font = '12.5px ' + font
    return columnContentWidth(rows, column, headingWidth, (line) => ctx.measureText(line).width)
  }

  /** Initial widths use a sample spread across the entire file. */
  const natural = $derived.by(() => {
    if (!csv) return [] as number[]
    const rows = csv.rows
    const sample = rows.length <= 400 ? rows : Array.from({ length: 400 }, (_, i) => rows[Math.round(i * (rows.length - 1) / 399)])
    return header.map((name, column) => measureColumn(sample, column, name))
  })
  /** Widths the user set by dragging or double-clicking, by column; kept per file. */
  let custom = $state.raw(new Map<number, number>())
  let dragging = $state<{ column: number; width: number } | null>(null)
  const fitted = $derived(fitColumns(natural, Math.max(0, viewWidth - numberWidth - 2)))
  const widths = $derived(fitted.map((w, c) => dragging?.column === c ? dragging.width : custom.get(c) ?? w))
  const columns = $derived(`${numberWidth}px ${widths.map((w) => `${w}px`).join(' ')}`)
  const tableWidth = $derived(numberWidth + widths.reduce((a, b) => a + b, 0))
  const csvWindow = $derived(windowOf(visibleRows.length))

  function toggleSort(column: number) {
    if (!sort || sort.column !== column) sort = { column, direction: 'asc' }
    else if (sort.direction === 'asc') sort = { column, direction: 'desc' }
    else sort = null
  }

  const WIDTHS_KEY = 'xxpang.csvWidths'
  function savedWidths(): Record<string, Record<string, number>> {
    try {
      return JSON.parse(localStorage.getItem(WIDTHS_KEY) ?? '{}') as Record<string, Record<string, number>>
    } catch {
      return {}
    }
  }
  // This file's widths come back when it first loads.
  let restored = false
  $effect(() => {
    if (!csv || restored) return
    restored = true
    const columnsInFile = csv.columns
    const saved = untrack(() => savedWidths()[path.toLowerCase()])
    if (!saved) return
    const entries = Object.entries(saved).map(([c, w]): [number, number] => [Number(c), w]).filter(([c]) => c < columnsInFile)
    custom = new Map(entries)
  })
  function setWidths(next: Map<number, number>) {
    custom = next
    try {
      const all = savedWidths()
      delete all[path.toLowerCase()]
      if (next.size) all[path.toLowerCase()] = Object.fromEntries(next)
      // Keep the most recent 200 files.
      localStorage.setItem(WIDTHS_KEY, JSON.stringify(Object.fromEntries(Object.entries(all).slice(-200))))
    } catch {
      // Remembering widths is a convenience only.
    }
  }
  const setWidth = (column: number, width: number) => setWidths(new Map(custom).set(column, clampWidth(width)))
  /** Double-click measures all records, independent of filtering and virtualization. */
  function autoFit(column: number) {
    if (csv) setWidth(column, Math.ceil(measureColumn(csv.rows, column, header[column])))
  }
  function resetWidth(column: number) {
    const next = new Map(custom)
    next.delete(column)
    setWidths(next)
  }

  function startResize(event: PointerEvent, column: number) {
    const scroll = scroller
    if (event.button !== 0 || !scroll) return
    event.preventDefault()
    event.stopPropagation()
    const handle = event.currentTarget as HTMLElement
    handle.setPointerCapture(event.pointerId)
    const startX = event.clientX
    const startWidth = widths[column]
    const bounds = scroll.getBoundingClientRect()
    let pointerX = startX
    let edgeOffset = 0
    let frame = 0
    let finished = false
    dragging = { column, width: startWidth }
    const move = (e: PointerEvent) => { pointerX = e.clientX }
    const update = async () => {
      if (!handle.isConnected) {
        end()
        return
      }
      const scrollLeft = scroll.scrollLeft
      const toRight = pointerX > startX + 1 && pointerX > bounds.right - 18
      const toLeft = pointerX < startX - 1 && pointerX < bounds.left + numberWidth + 18
      const nextScroll = Math.max(0, scrollLeft + (toRight ? 12 : toLeft ? -12 : 0))
      const step = nextScroll - scrollLeft
      const width = clampWidth(startWidth + pointerX - startX + edgeOffset + step)
      if (width !== dragging?.width) dragging = { column, width }
      if (nextScroll !== scrollLeft) {
        await tick()
        if (finished) return
        scroll.scrollLeft = nextScroll
        const travelled = scroll.scrollLeft - scrollLeft
        // A narrower grid may clamp scrollLeft by itself. Only count the requested edge motion.
        edgeOffset += step > 0 ? Math.max(0, Math.min(step, travelled)) : Math.min(0, Math.max(step, travelled))
      }
      frame = requestAnimationFrame(update)
    }
    const end = (e?: PointerEvent) => {
      finished = true
      cancelAnimationFrame(frame)
      if (e?.type === 'pointerup' && dragging) {
        const width = clampWidth(startWidth + e.clientX - startX + edgeOffset)
        if (width !== startWidth) setWidth(column, width)
      }
      dragging = null
      handle.removeEventListener('pointermove', move)
      handle.removeEventListener('pointerup', end)
      handle.removeEventListener('pointercancel', end)
      handle.removeEventListener('lostpointercapture', end)
    }
    handle.addEventListener('pointermove', move)
    handle.addEventListener('pointerup', end)
    handle.addEventListener('pointercancel', end)
    handle.addEventListener('lostpointercapture', end)
    frame = requestAnimationFrame(update)
  }

  function resizeKey(event: KeyboardEvent, column: number) {
    const step = event.shiftKey ? 64 : 16
    if (event.key === 'ArrowLeft') setWidth(column, widths[column] - step)
    else if (event.key === 'ArrowRight') setWidth(column, widths[column] + step)
    else if (event.key === 'Enter') autoFit(column)
    else return
    event.preventDefault()
  }

  function headerMenu(event: MouseEvent, column: number) {
    event.preventDefault()
    ui.showMenu(event.clientX, event.clientY, [
      { label: '按整列内容调整列宽', run: () => autoFit(column) },
      { label: '恢复这一列的宽度', run: () => resetWidth(column) },
      { label: '恢复所有列宽', run: () => setWidths(new Map()) },
      'separator',
      { label: `复制列名「${header[column]}」`, run: () => copy(header[column] ?? '') }
    ])
  }

  function cellMenu(event: MouseEvent, row: { n: number; cells: string[] }, column: number) {
    event.preventDefault()
    ui.showMenu(event.clientX, event.clientY, [
      { label: '查看全文', run: () => inspectCell(row, column) },
      { label: '复制单元格', run: () => copy(row.cells[column] ?? '') },
      { label: '复制整行', run: () => copy(row.cells.join('\t') + '\t'.repeat(header.length - row.cells.length)) },
      { label: `复制列名「${header[column]}」`, run: () => copy(header[column] ?? '') }
    ])
  }

  function inspectCell(row: { n: number; cells: string[] }, column: number) {
    inspected = { row: row.n, column, value: row.cells[column] ?? '' }
  }

  // ── JSON ────────────────────────────────────────────────────────────────────
  let expanded = $state.raw(new Set<string>())
  let shown = $state.raw(new Map<string, number>())
  const search = $derived(matchingPaths(json?.ok ? json.value : null, json?.ok ? query : ''))
  const treeRows = $derived.by(() => {
    if (!json?.ok) return [] as TreeRow[]
    const open = search.open.size ? new Set([...expanded, ...search.open]) : expanded
    return flattenTree(json.value, open, shown, search.visible)
  })
  const hitRows = $derived(treeRows.map((r, i) => (search.hits.has(r.path) ? i : -1)).filter((i) => i >= 0))
  let hitIndex = $state(0)
  const treeWindow = $derived(windowOf(treeRows.length))

  function toggle(row: TreeRow) {
    if (row.kind === 'more') {
      shown = new Map(shown).set(row.parent!, (shown.get(row.parent!) ?? 200) + 200)
      return
    }
    if (row.kind !== 'object' && row.kind !== 'array') return
    const next = new Set(expanded)
    if (row.expanded) {
      for (const p of next) if (p === row.path || p.startsWith(row.path + '.') || p.startsWith(row.path + '[')) next.delete(p)
    } else next.add(row.path)
    expanded = next
  }

  function nodeMenu(event: MouseEvent, row: TreeRow) {
    event.preventDefault()
    if (row.kind === 'more') return
    const container = row.kind === 'object' || row.kind === 'array'
    const entries: MenuEntry[] = [
      { label: '复制值', run: () => copy(typeof row.value === 'string' ? row.value : stringifyJson(row.value!)) },
      { label: '复制路径', hint: row.path.length > 28 ? undefined : row.path, run: () => copy(row.path) }
    ]
    if (container) {
      entries.push('separator')
      entries.push({ label: '展开全部子项', run: () => (expanded = new Set([...expanded, ...containerPaths(row.value as JsonValue, row.path)])) })
      entries.push({ label: '全部收起', run: () => toggle({ ...row, expanded: true }) })
    }
    ui.showMenu(event.clientX, event.clientY, entries)
  }

  /** Enter: next match (Shift+Enter: previous), scrolled into view. */
  function onSearchKey(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      query = ''
      return
    }
    if (event.key !== 'Enter' || format !== 'json' || !hitRows.length) return
    event.preventDefault()
    hitIndex = event.shiftKey && hitIndex < 0 ? hitRows.length - 1 : (hitIndex + (event.shiftKey ? -1 : 1) + hitRows.length) % hitRows.length
    scroller?.scrollTo({ top: Math.max(0, hitRows[hitIndex] * ROW - viewHeight / 3) })
  }
  $effect(() => {
    void query
    hitIndex = -1
  })

  const scalarText = (row: TreeRow) => {
    if (row.kind === 'string') {
      const s = row.value as string
      return JSON.stringify(s.length > 400 ? s.slice(0, 400) + '…' : s)
    }
    return String(row.value)
  }

  const summary = $derived.by(() => {
    if (format === 'csv' && csv) {
      return `${body.length.toLocaleString()} 行 × ${csv.columns} 列`
    }
    if (json?.ok) {
      const v = json.value
      return Array.isArray(v) ? `数组 · ${v.length.toLocaleString()} 项` : v && typeof v === 'object' ? `对象 · ${Object.keys(v).length.toLocaleString()} 个键` : '单个值'
    }
    return ''
  })
  const DELIMITERS: Record<string, string> = { ',': '逗号', '\t': '制表符', ';': '分号', '|': '竖线' }
</script>

<div class="data viewer-instruments" class:hidden={!active}>
  <div class="bar">
    <div class="bar-file">
      <span class="title-icon"><TreeGlyph mark={format === 'csv' ? 'table' : 'json'} size={21} /></span>
      <span class="title" title={path}>{tab.title}</span>
      <span class="chip readonly" use:tooltip={{ text: '只读显示，不会修改文件' }}>只读</span>
      {#if encoding !== 'UTF-8'}
        <span class="chip plain" use:tooltip={{ text: `按 ${encoding} 编码读取（只读显示，不会改动文件的编码）` }}>{encoding}</span>
      {/if}
      {#if summary}<span class="summary" title={summary}>{summary}</span>{/if}
    </div>
    <label class="search">
      <Icon name="search" size={14} />
      <span class="search-label">{searchLabel}</span>
      <input
        type="search"
        placeholder="输入关键词"
        aria-label={searchLabel}
        bind:value={query}
        onkeydown={onSearchKey}
      />
      {#if query.trim()}
        {#if format === 'csv' && csv}
          <span class="hit-count" role="status">筛选出 {visibleRows.length.toLocaleString()} 行</span>
        {:else if json?.ok}
          <span class="hit-count" role="status" aria-label={`${search.hits.size.toLocaleString()} 处匹配`}>{hitRows.length ? `${hitIndex + 1}/${hitRows.length}` : '无匹配'}</span>
        {/if}
      {/if}
    </label>
    <div class="bar-actions">
      {#if format === 'csv' && csv}
        <span class="chip plain" use:tooltip={{ text: '自动识别的分隔符' }}>{DELIMITERS[csv.delimiter] ?? csv.delimiter}分隔</span>
        <label class="check" use:tooltip={{ text: '把第一行当作列名' }}>
          <input type="checkbox" aria-label="首行是表头" bind:checked={headerRow} onchange={() => (inspected = null)} />
          <span class="long">首行是表头</span><span class="short">表头</span>
        </label>
      {/if}
      <div class="instrument-bank" role="group" aria-label="文件工具">
      <button class="tool" aria-label="刷新" use:tooltip={{ text: '刷新（重新读取文件）' }} onclick={load}>
        <Icon name="reload" size={15} />
      </button>
      <button class="tool" aria-label="在文件夹中显示" use:tooltip={{ text: '在文件夹中显示' }} onclick={reveal}>
        <Icon name="folder" size={15} />
      </button>
      </div>
      <button class="tool edit" aria-label="编辑源码" onclick={editSource} use:tooltip={{ text: '编辑源码：在 xxpang 里以文本打开这个文件' }}>
        <Icon name="code" size={14} />
        <span class="edit-label">编辑源码</span>
      </button>
    </div>
  </div>

  {#if misdecoded}
    <div class="notice">这个文件里有无法识别的字符，部分文字可能显示为乱码。可以在 Excel 里选「另存为 › CSV UTF-8」后再打开。</div>
  {/if}
  {#if csv?.warning}
    <div class="notice">{csv.warning}</div>
  {/if}

  <div class="stage">
    {#if failure}
      <div class="state error instrument-empty">
        <TreeGlyph mark={format === 'csv' ? 'table' : 'json'} size={38} />
        <strong>无法显示这个文件</strong>
        <span>{failure}</span>
        <button class="btn" onclick={editSource}>以文本打开</button>
      </div>
    {:else if loading && !csv && !json}
      <div class="state">正在打开…</div>
    {:else if format === 'json' && json && !json.ok}
      <div class="state error instrument-empty">
        <TreeGlyph mark="json" size={38} />
        <strong>JSON 格式有误：第 {json.line} 行，第 {json.column} 列</strong>
        <span>{json.message}</span>
        <button class="btn" onclick={editSource}>以文本打开并修改</button>
      </div>
    {:else if format === 'csv' && csv && csv.rows.length === 0}
      <div class="state instrument-empty"><TreeGlyph mark="table" size={38} /><strong>文件是空的。</strong><span>写入数据后，点击刷新即可查看。</span></div>
    {:else if format === 'csv' && csv}
      <div class="scroll" class:resizing={dragging !== null} bind:this={scroller} bind:clientHeight={viewHeight} bind:clientWidth={viewWidth} onscroll={(e) => (scrollTop = (e.currentTarget as HTMLElement).scrollTop)}>
        <div class="table" style:width="{tableWidth}px" role="table" aria-label={tab.title} aria-rowcount={visibleRows.length + 1}>
          <div class="row head" role="row" style:grid-template-columns={columns}>
            <span class="cell num corner" role="columnheader">#</span>
            {#each header as name, c (c)}
              <div
                class="th-wrap"
                role="columnheader"
                tabindex="-1"
                aria-sort={sort?.column === c ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none'}
                oncontextmenu={(e) => headerMenu(e, c)}
              >
                <button class="cell th" class:sorted={sort?.column === c} title={name} onclick={() => toggleSort(c)}>
                  <span class="th-name">{name || columnName(c)}</span>
                  {#if sort?.column === c}<span class="arrow">{sort.direction === 'asc' ? '▲' : '▼'}</span>{/if}
                </button>
                <!-- Drag to resize, double-click to fit the content; ← / → with the keyboard. -->
                <button
                  type="button"
                  class="resize"
                  class:active={dragging?.column === c}
                  aria-label={`调整「${name || columnName(c)}」列宽（当前 ${widths[c]} 像素）`}
                  use:tooltip={{ text: '拖动调整列宽，双击按整列内容调整' }}
                  onpointerdown={(e) => startResize(e, c)}
                  ondblclick={() => autoFit(c)}
                  onkeydown={(e) => resizeKey(e, c)}
                ></button>
              </div>
            {/each}
          </div>
          <div class="body" style:height="{visibleRows.length * ROW}px">
            {#each visibleRows.slice(csvWindow.start, csvWindow.end) as row, k (row.n)}
              <div class="row" class:odd={(csvWindow.start + k) % 2 === 1} role="row" style:top="{(csvWindow.start + k) * ROW}px" style:grid-template-columns={columns}>
                <span class="cell num">{row.n}</span>
                {#each header as _, c (c)}
                  {@const cell = row.cells[c] ?? ''}
                  <div class="csv-cell" role="cell">
                    <button
                      type="button"
                      class="cell cell-value"
                      class:selected={inspected?.row === row.n && inspected.column === c}
                      class:numeric={/^[-+]?[\d.,]+%?$/.test(cell.trim()) && cell.trim() !== ''}
                      onclick={() => inspectCell(row, c)}
                      oncontextmenu={(e) => cellMenu(e, row, c)}
                    >{cell}</button>
                  </div>
                {/each}
              </div>
            {/each}
          </div>
          {#if visibleRows.length === 0}
            <div class="empty">
              {#if query.trim()}
                <span>没有符合「{query}」的行。</span>
                <button class="clear-filter" onclick={() => (query = '')}>清除筛选</button>
              {:else}
                <span>目前只有表头，还没有数据行。</span>
              {/if}
            </div>
          {/if}
        </div>
      </div>
    {:else if json?.ok}
      <div class="scroll tree" bind:this={scroller} bind:clientHeight={viewHeight} bind:clientWidth={viewWidth} onscroll={(e) => (scrollTop = (e.currentTarget as HTMLElement).scrollTop)} role="tree" aria-label={tab.title}>
        <div class="body" style:height="{treeRows.length * ROW + 16}px">
          {#each treeRows.slice(treeWindow.start, treeWindow.end) as row, k (row.path)}
            {@const i = treeWindow.start + k}
            <div
              class="node"
              class:hit={search.hits.has(row.path)}
              class:current={hitRows[hitIndex] === i}
              role="treeitem"
              aria-level={row.depth + 1}
              aria-expanded={row.kind === 'object' || row.kind === 'array' ? row.expanded : undefined}
              aria-selected="false"
              tabindex="-1"
              style:top="{i * ROW + 8}px"
              style:padding-left="{14 + Math.min(row.depth * 18, viewWidth / 3)}px"
              onclick={() => toggle(row)}
              onkeydown={(e) => (e.key === 'Enter' || e.key === ' ') && toggle(row)}
              oncontextmenu={(e) => nodeMenu(e, row)}
            >
              {#if row.kind === 'more'}
                <span class="more">显示更多（还有 {row.remaining?.toLocaleString()} 项）</span>
              {:else}
                <span class="twist" class:open={row.expanded}>
                  {#if row.kind === 'object' || row.kind === 'array'}<Icon name="chevron" size={12} />{/if}
                </span>
                {#if row.key !== null}
                  <span class={typeof row.key === 'number' ? 'index' : 'key'}>{typeof row.key === 'number' ? row.key : JSON.stringify(row.key)}</span><span class="colon">:</span>
                {/if}
                {#if row.kind === 'object' || row.kind === 'array'}
                  <span class="brace">{row.kind === 'object' ? '{' : '['}</span>
                  <span class="count">{row.size} {row.kind === 'object' ? '个键' : '项'}</span>
                  <span class="brace">{row.kind === 'object' ? '}' : ']'}</span>
                {:else}
                  <span class="value {row.kind}">{scalarText(row)}</span>
                {/if}
              {/if}
            </div>
          {/each}
        </div>
      </div>
    {/if}
  </div>
  {#if format === 'csv' && inspected && !failure}
    <section class="csv-inspect" aria-label="单元格全文">
      <div class="inspect-bar">
        <strong>单元格全文</strong>
        <span class="inspect-address">第 {inspected.row.toLocaleString()} 行 · {columnName(inspected.column)} 列{headerRow && header[inspected.column] ? ' · ' + header[inspected.column] : ''}</span>
        <span class="spacer"></span>
        <button class="inspect-action" onclick={() => inspected && copy(inspected.value)}>复制全文</button>
        <button class="tool inspect-close" aria-label="收起全文" onclick={() => (inspected = null)}>
          <Icon name="x" size={14} />
        </button>
      </div>
      <textarea class="inspect-value" aria-label="单元格完整内容" readonly placeholder="空单元格" value={inspected.value}></textarea>
    </section>
  {/if}
</div>

<style>
  .data {
    container: dataview / inline-size;
    position: absolute;
    inset: 0;
    z-index: 2;
    display: flex;
    flex-direction: column;
    contain: layout style paint;
    background: var(--bg-primary);
  }

  .data.hidden {
    visibility: hidden;
    pointer-events: none;
  }

  .bar {
    display: grid;
    grid-template-columns: minmax(0, max-content) minmax(220px, 1fr) auto;
    align-items: center;
    gap: 12px;
    flex: none;
    min-height: 42px;
    padding: 5px 10px 5px 14px;
    border-bottom: 1px solid var(--separator);
    background: var(--bg-toolbar);
    white-space: nowrap;
  }

  .bar-file,
  .bar-actions {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .bar-file {
    min-width: 0;
    max-width: 330px;
  }

  .title-icon {
    display: grid;
    flex: none;
    color: var(--text-accent);
  }

  .title {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    font-size: 12.5px;
    font-weight: 600;
    text-overflow: ellipsis;
    color: var(--text-primary);
  }

  .chip {
    flex: none;
    padding: 0 7px;
    border-radius: 5px;
    font-size: 10.5px;
    font-weight: 600;
    line-height: 18px;
    color: var(--text-secondary);
    background: var(--bg-active);
  }

  .chip.plain {
    font-weight: 500;
  }

  .summary {
    min-width: 0;
    overflow: hidden;
    font-size: 11.5px;
    text-overflow: ellipsis;
    color: var(--text-tertiary);
    font-variant-numeric: tabular-nums;
  }

  .spacer {
    flex: 1;
  }

  .check {
    display: flex;
    align-items: center;
    gap: 4px;
    flex: none;
    font-size: 12px;
    color: var(--text-secondary);
  }

  .check input { accent-color: var(--accent); }

  .search {
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
    width: min(100%, 420px);
    height: 30px;
    padding: 0 8px;
    border: 1px solid var(--border-control);
    border-radius: 7px;
    color: var(--text-secondary);
    background: var(--bg-input);
  }

  .search:focus-within {
    border-color: var(--accent);
    box-shadow: 0 0 0 2px var(--focus-ring);
  }

  .search-label {
    flex: none;
    font-size: 12px;
    font-weight: 600;
    color: var(--text-primary);
  }

  .search input {
    flex: 1;
    min-width: 0;
    padding: 0;
    border: none;
    outline: none;
    font: inherit;
    font-size: 12px;
    color: var(--text-primary);
    background: transparent;
  }

  .search input::placeholder {
    color: var(--text-secondary);
  }

  .hit-count {
    flex: none;
    font-size: 11px;
    font-variant-numeric: tabular-nums;
  }

  .tool {
    display: grid;
    place-items: center;
    width: 28px;
    height: 26px;
    padding: 0;
    border: none;
    border-radius: 6px;
    color: var(--text-secondary);
    background: transparent;
  }

  .tool:hover {
    color: var(--text-primary);
    background: var(--bg-hover);
  }

  .edit {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    flex: none;
    width: auto;
    padding: 0 8px;
    border: 1px solid var(--border-control);
    font-size: 12px;
  }

  .short {
    display: none;
  }

  @container dataview (max-width: 760px) {
    .summary,
    .chip.plain {
      display: none;
    }
  }

  /* In a narrow viewer, give the query its own row and keep the file actions together. */
  @container dataview (max-width: 620px) {
    .bar {
      grid-template-columns: minmax(0, 1fr) auto;
      gap: 6px;
    }

    .search {
      grid-column: 1 / -1;
      grid-row: 1;
      width: 100%;
    }

    .bar-file,
    .bar-actions {
      grid-row: 2;
    }

    .bar-actions {
      gap: 4px;
    }

    .edit-label,
    .long {
      display: none;
    }

    .short {
      display: inline;
    }

    .edit {
      width: 28px;
      padding: 0;
    }
  }

  @container dataview (max-width: 340px) {
    .title-icon,
    .chip.readonly {
      display: none;
    }
  }

  .notice {
    flex: none;
    padding: 6px 14px;
    font-size: 12px;
    color: var(--text-primary);
    background: color-mix(in srgb, var(--warning) 16%, var(--bg-primary));
    border-bottom: 1px solid var(--separator);
  }

  .stage {
    position: relative;
    flex: 1;
    min-height: 0;
  }

  .scroll {
    position: absolute;
    inset: 0;
    overflow: auto;
  }

  /* ── Table ── */
  .table {
    position: relative;
    min-width: 100%;
    font-size: 12.5px;
  }

  .body {
    position: relative;
  }

  .row {
    display: grid;
    height: 28px;
  }

  .body .row {
    position: absolute;
    left: 0;
    right: 0;
  }

  .row.odd {
    background: color-mix(in srgb, var(--text-primary) 3%, transparent);
  }

  .body .row:hover {
    background: var(--bg-hover);
  }

  .row.head {
    position: sticky;
    top: 0;
    z-index: 2;
    background: var(--bg-toolbar);
    box-shadow: inset 0 -1px var(--separator);
  }

  .cell {
    overflow: hidden;
    padding: 0 10px;
    line-height: 28px;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-primary);
    border-right: 1px solid color-mix(in srgb, var(--separator) 60%, transparent);
  }

  .cell.numeric {
    text-align: right;
    font-variant-numeric: tabular-nums;
  }

  .csv-cell {
    min-width: 0;
  }

  .cell-value {
    display: block;
    width: 100%;
    height: 100%;
    border-width: 0 1px 0 0;
    font: inherit;
    text-align: left;
    background: transparent;
    cursor: pointer;
  }

  .cell-value.selected,
  .cell-value:focus-visible {
    outline: none;
    box-shadow: inset 0 0 0 1px var(--accent);
    background: var(--accent-soft);
  }

  /* Row numbers stay at the left while the table scrolls sideways. */
  .cell.num {
    position: sticky;
    left: 0;
    z-index: 1;
    text-align: right;
    font-size: 11px;
    font-variant-numeric: tabular-nums;
    color: var(--text-tertiary);
    background: var(--bg-primary);
  }

  .row.odd .cell.num {
    background: color-mix(in srgb, var(--text-primary) 3%, var(--bg-primary));
  }

  .cell.corner {
    background: var(--bg-toolbar);
  }

  .th-wrap {
    position: relative;
    display: flex;
    min-width: 0;
  }

  .th-wrap .th {
    flex: 1;
    min-width: 0;
  }

  /* The column edge: a wide, invisible grip over the border, a line on hover. */
  .resize {
    padding: 0;
    border: none;
    background: transparent;
    position: absolute;
    top: 0;
    right: 0;
    bottom: 0;
    z-index: 3;
    width: 10px;
    cursor: col-resize;
    touch-action: none;
    outline: none;
  }

  .resize::after {
    content: '';
    position: absolute;
    top: 6px;
    bottom: 6px;
    right: 1px;
    width: 2px;
    border-radius: 2px;
    background: transparent;
    transition: background-color var(--duration-fast) var(--ease);
  }

  .resize:hover::after,
  .resize:focus-visible::after,
  .resize.active::after {
    background: var(--accent);
  }

  /* While dragging: the arrow everywhere, and no text gets selected. */
  .scroll.resizing {
    cursor: col-resize;
    user-select: none;
  }

  .th {
    display: flex;
    align-items: center;
    gap: 4px;
    border: none;
    border-right: 1px solid color-mix(in srgb, var(--separator) 60%, transparent);
    font: inherit;
    font-size: 12px;
    font-weight: 600;
    text-align: left;
    background: transparent;
    cursor: default;
  }

  .th:hover {
    background: var(--bg-hover);
  }

  .th.sorted {
    color: var(--text-accent);
  }

  .th-name {
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .arrow {
    flex: none;
    font-size: 11px;
  }

  .empty {
    max-width: 65ch;
    overflow-wrap: anywhere;
    padding: 24px;
    font-size: 13px;
    color: var(--text-tertiary);
  }

  .clear-filter {
    margin-inline-start: 8px;
    padding: 3px 7px;
    border: 1px solid var(--instrument-rule);
    border-radius: 5px;
    color: var(--text-primary);
    background: var(--instrument-paper);
  }

  .clear-filter:hover { background: var(--bg-hover); }

  .csv-inspect {
    flex: none;
    min-width: 0;
    padding: 4px 12px 9px;
    border-top: 1px solid var(--separator);
    background: var(--bg-toolbar);
  }

  .inspect-bar {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 29px;
    font-size: 12px;
  }

  .inspect-address {
    min-width: 0;
    overflow: hidden;
    color: var(--text-secondary);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .inspect-bar strong,
  .inspect-action,
  .inspect-close {
    flex: none;
  }

  .inspect-action {
    padding: 3px 8px;
    border: none;
    border-radius: 5px;
    color: var(--text-accent);
    background: var(--accent-soft);
  }

  .inspect-action:hover {
    background: var(--bg-active);
  }

  .inspect-value {
    display: block;
    field-sizing: content;
    width: 100%;
    min-height: 34px;
    max-height: min(24vh, 220px);
    padding: 7px 9px;
    border: 1px solid var(--border-subtle);
    border-radius: 6px;
    overflow: auto;
    resize: none;
    font: inherit;
    font-size: 12.5px;
    line-height: 1.5;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    color: var(--text-primary);
    background: var(--bg-primary);
  }

  /* ── Tree ── */
  .tree {
    font-family: var(--font-code);
    font-size: 12.5px;
  }

  .node {
    position: absolute;
    left: 0;
    right: 0;
    display: flex;
    align-items: center;
    gap: 4px;
    height: 28px;
    white-space: nowrap;
    cursor: default;
    outline: none;
  }

  .node:hover {
    background: var(--bg-hover);
  }

  .node.hit {
    background: color-mix(in srgb, var(--hl-yellow) 55%, transparent);
  }

  .node.current {
    box-shadow: inset 3px 0 var(--accent);
  }

  .twist {
    display: grid;
    place-items: center;
    flex: none;
    width: 14px;
    color: var(--text-tertiary);
    transition: transform var(--duration-fast) var(--ease);
  }

  .twist.open {
    transform: rotate(90deg);
  }

  .key {
    color: var(--text-accent);
  }

  .index {
    color: var(--text-tertiary);
  }

  .colon {
    margin-left: -4px;
    margin-right: 4px;
    color: var(--text-tertiary);
  }

  .brace {
    color: var(--text-secondary);
  }

  .count {
    font-family: var(--font-ui);
    font-size: 11px;
    color: var(--text-tertiary);
  }

  .value {
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .value.string {
    color: var(--code-string);
  }

  .value.number {
    color: var(--code-number);
  }

  .value.boolean,
  .value.null {
    color: var(--code-keyword);
  }

  .more {
    font-family: var(--font-ui);
    font-size: 12px;
    color: var(--text-accent);
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  .state {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    font-size: 13px;
    color: var(--text-tertiary);
    background: var(--bg-primary);
  }

  .state.error strong {
    font-size: 15px;
    color: var(--text-bright);
  }

  .state.error span {
    max-width: 480px;
    text-align: center;
    color: var(--text-secondary);
  }
</style>
