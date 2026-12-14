<script lang="ts">
  import { tick, untrack } from 'svelte'
  import { DOCUMENT_MODES, type DocumentMode } from '../../../shared/settings'
  import { shortcutHint } from '../lib/shortcut-hints'
  import type { MenuEntry } from '../state/ui.svelte'
  import { TAB_DRAG_TYPE } from '../../../shared/ipc'
  import { send } from '../lib/api'
  import { formatKeySpec } from '../lib/keys'
  import { basename, dirname } from '../lib/paths'
  import { tooltip } from '../lib/tooltip'
  import { hiddenTabCount, pageScroll, stripEdges, wheelTarget, type StripEdges } from '../lib/tab-strip'
  import { tabContextMenu, toggleAppearance } from '../state/actions'
  import { ui } from '../state/ui.svelte'
  import { app } from '../state/app.svelte'
  import { runCommandById } from '../state/commands'
  import { canExcerptMarkdown } from '../state/pdf-excerpt'
  import { tabs, type ViewerInfo } from '../state/tabs.svelte'
  import { workspace } from '../state/workspace.svelte'
  import Icon, { type IconName } from './Icon.svelte'
  import TitleControls from './TitleControls.svelte'

  let strip: HTMLDivElement | undefined = $state()
  let draggedId: string | null = null
  let clickedTab: string | null = null

  function startTabDrag(event: DragEvent, tabId: string) {
    const data = event.dataTransfer
    if (!data || !app.ready) return
    const token = crypto.randomUUID()
    draggedId = tabId
    app.tabDragToken = token
    data.effectAllowed = 'move'
    data.setData(TAB_DRAG_TYPE, token)
    send('tab:drag-start', { token, tabId })
  }

  function endTabDrag() {
    if (app.tabDragToken) send('tab:drag-end', app.tabDragToken)
    app.tabDragToken = null
    draggedId = null
  }

  function overTabStrip(event: DragEvent) {
    if (!event.dataTransfer?.types.includes(TAB_DRAG_TYPE)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
  }

  function dropOnTabStrip(event: DragEvent) {
    const token = event.dataTransfer?.getData(TAB_DRAG_TYPE)
    if (!token) return
    event.preventDefault()
    const target = (event.target as HTMLElement).closest<HTMLElement>('.tab')
    const rect = target?.getBoundingClientRect()
    const targetId = target?.dataset.tab ?? null
    const before = rect && event.clientX >= rect.left + rect.width / 2
      ? tabs.list[tabs.list.findIndex((tab) => tab.id === targetId) + 1]?.id ?? null
      : targetId
    if (token === app.tabDragToken && draggedId) {
      tabs.reorder(draggedId, before)
      endTabDrag()
      return
    }
    send('tab:drop', { token, before, detach: false })
  }

  const MODE_INFO: Record<DocumentMode, { icon: IconName; name: string; label: string; hint: string }> = {
    edit: { icon: 'pencil', name: '编辑', label: '编辑模式', hint: '编辑模式：所见即所得' },
    reading: { icon: 'book', name: '阅读', label: '阅读模式', hint: '阅读模式：只读，点击链接直接打开' },
    source: { icon: 'code', name: '源码', label: '源码模式', hint: '源码模式：纯 Markdown 文本' }
  }

  const active = $derived(tabs.active)
  const isMarkdown = $derived(active?.markdown === true)
  const hasMarkdownTabs = $derived(tabs.list.some((tab) => tab.markdown))
  const hasEditorTabs = $derived(tabs.list.some((tab) => !tab.viewer))
  const showTitleControls = $derived(app.isMac && !app.sidebarVisible)
  let toolbarRoom = $state(0)
  let stacked = $state(false)
  // A compact toolbar replaces the scrolling strip and mode group before they squeeze the title.
  const compact = $derived(toolbarRoom > 0 && toolbarRoom - (showTitleControls ? 64 : 0) < 440)
  const collapsed = $derived(compact || (stacked && tabs.list.length > 1))
  const smallSet = $derived(!collapsed && tabs.list.length > 0 && tabs.list.length <= 4)
  const titleOpensMenu = $derived(collapsed && tabs.list.length > 1)

  /** Folder hint for tabs whose file names collide. */
  const details = $derived.by(() => {
    const counts = new Map<string, number>()
    for (const tab of tabs.list) counts.set(tab.title, (counts.get(tab.title) ?? 0) + 1)
    const out = new Map<string, string>()
    for (const tab of tabs.list) {
      if ((counts.get(tab.title) ?? 0) > 1 && tab.path) out.set(tab.id, basename(dirname(tab.path)))
    }
    return out
  })

  // A non-passive listener is needed only on this strip. Let zoom, horizontal
  // trackpads and wheels over the ends keep their native behaviour.
  function stripWheel(node: HTMLElement) {
    function wheel(event: WheelEvent) {
      if (collapsed) return
      const left = wheelTarget(node.scrollLeft, node.clientWidth, node.scrollWidth, event)
      if (left === null) return
      if (event.cancelable) event.preventDefault()
      node.scrollLeft = left
    }
    node.addEventListener('wheel', wheel, { passive: false })
    return { destroy: () => node.removeEventListener('wheel', wheel) }
  }

  // ── Crowded strip: arrows, hover scrollbar and an all-tabs menu ─────────
  let edges = $state<StripEdges>({ overflow: false, atStart: true, atEnd: true })
  const showOverflow = $derived(!collapsed && tabs.list.length > 1 && edges.overflow)
  /** Tabs wholly or partly out of sight, for the all-tabs button. */
  let hidden = $state(0)

  function measure() {
    if (!strip || !header) return
    const { scrollLeft, clientWidth, scrollWidth } = strip
    const scrollEdges = stripEdges(scrollLeft, clientWidth, scrollWidth)
    // Test the space available without the controls, so they can't cause their own overflow.
    let availableWidth = clientWidth
    for (const control of header.querySelectorAll<HTMLElement>('.strip-arrow')) {
      if (control.offsetWidth) availableWidth += control.offsetWidth + parseFloat(getComputedStyle(control).marginLeft)
    }
    const overflow = scrollWidth - availableWidth > 1
    if (edges.overflow !== overflow || edges.atStart !== scrollEdges.atStart || edges.atEnd !== scrollEdges.atEnd) {
      edges = { ...scrollEdges, overflow }
    }
    if (!overflow) {
      if (hidden) hidden = 0
      return
    }
    const box = strip.getBoundingClientRect()
    const row = strip.children
    const nextHidden = hiddenTabCount(row.length, box.left, box.right, i => row[i].getBoundingClientRect())
    if (nextHidden !== hidden) hidden = nextHidden
  }

  let resizeFrame = 0
  let pendingFit = false
  let pendingMeasure = false

  function scheduleResize(needFit: boolean) {
    if (needFit) pendingFit = true
    else pendingMeasure = true
    if (resizeFrame) return
    resizeFrame = requestAnimationFrame(() => {
      resizeFrame = 0
      const runFit = pendingFit
      const runMeasure = pendingMeasure
      pendingFit = false
      pendingMeasure = false
      if (runFit) void fit(false)
      else if (runMeasure) measure()
    })
  }

  $effect(() => {
    if (!strip) return
    const observer = new ResizeObserver(() => scheduleResize(false))
    observer.observe(strip)
    return () => {
      observer.disconnect()
      if (resizeFrame) {
        cancelAnimationFrame(resizeFrame)
        resizeFrame = 0
      }
    }
  })

  function revealSelectedTab() {
    if (!strip || collapsed) return
    const target = strip.querySelector<HTMLElement>('.tab.selected')
    if (!target) return
    // Only the tab strip should move; scrollIntoView can move outer panes too.
    const viewport = strip.getBoundingClientRect(), box = target.getBoundingClientRect()
    if (box.left < viewport.left) strip.scrollLeft += box.left - viewport.left
    else if (box.right > viewport.right) strip.scrollLeft += box.right - viewport.right
  }

  $effect(() => {
    const id = tabs.activeId
    const pointerSelection = id === clickedTab
    clickedTab = null
    if (id && !collapsed && !pointerSelection) {
      const frame = requestAnimationFrame(revealSelectedTab)
      return () => cancelAnimationFrame(frame)
    }
  })

  function scrollPage(dir: 1 | -1) {
    if (!strip) return
    strip.scrollLeft = pageScroll(strip.scrollLeft, strip.clientWidth, strip.scrollWidth, dir)
  }

  // Real roving focus, scoped to the originating control group. Never intercept
  // editor shortcuts or Tab navigation out of the title bar.
  function navigateGroup(event: KeyboardEvent) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const el = event.currentTarget as HTMLButtonElement
    const role = el.getAttribute('role')
    if (role !== 'radio' && role !== 'tab') return
    const group = el.closest(role === 'radio' ? '[role=radiogroup]' : '[role=tablist]')
    if (!group) return
    const items = Array.from(group.querySelectorAll<HTMLButtonElement>(`button[role="${role}"]`))
    const i = items.indexOf(el)
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
      : event.key === 'ArrowLeft' ? (i + items.length - 1) % items.length
      : event.key === 'ArrowRight' ? (i + 1) % items.length : -1
    if (next < 0) return
    event.preventDefault()
    event.stopPropagation()
    items[next].click()
    items[next].focus({ preventScroll: true })
  }

  function tabIcon(viewer?: ViewerInfo | null): IconName {
    switch (viewer?.type) {
      case 'web': return 'globe'
      case 'html': return 'html'
      case 'data': return viewer.format === 'csv' ? 'table' : 'code-block'
      case 'graph': return 'graph'
      case 'pdf': return 'pdf'
      default: return 'file'
    }
  }

  function showAllTabs(event: MouseEvent) {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
    const paths = tabs.list.map((tab) => tabs.fileOf(tab)).filter((path) => path !== null)
    const items: MenuEntry[] = []
    if (stacked || !compact) items.push({
      label: stacked ? '展开标签页' : '堆叠标签页',
      icon: 'layers',
      run: () => { stacked = !stacked }
    })
    if (paths.length) items.push({
      label: `收藏当前 ${paths.length} 个标签页`,
      icon: 'bookmark',
      run: () => {
        for (const path of paths) {
          if (!workspace.isStarred(path)) workspace.toggleStar(path)
        }
      }
    })
    if (items.length) items.push('separator')
    items.push({
      label: '全部关闭',
      icon: 'x',
      danger: true,
      run: () => void tabs.closeMany(tabs.list.map((tab) => tab.id))
    }, 'separator', ...tabs.list.map((tab) => {
      const folder = details.get(tab.id)
      return {
        label: `${tab.title}${folder ? ' — ' + folder : ''}${tab.dirty ? ' •' : ''}`,
        icon: tabIcon(tab.viewer),
        checked: tab.id === tabs.activeId,
        run: () => tabs.activate(tab.id)
      }
    }))
    ui.showMenu(rect.right, rect.bottom + 4, items, 'tabs')
  }

  function showModes(event: MouseEvent, id: string, mode: DocumentMode) {
    menuBelow(event, DOCUMENT_MODES.map((option) => ({
      label: MODE_INFO[option].label,
      checked: mode === option,
      run: () => tabs.setMode(id, option)
    })))
  }

  function menuBelow(event: MouseEvent, entries: MenuEntry[]) {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
    ui.showMenu(rect.left, rect.bottom + 4, entries)
  }

  /** Formats need an editable document, so reading mode switches to edit first. */
  function openFormatMenu(event: MouseEvent) {
    if (active?.markdown && active.mode === 'reading') tabs.setMode(active.id, 'edit')
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
    ui.tooltip = null
    ui.showFormatPanel(rect.left, rect.bottom + 4)
  }

  /** Everything not on the toolbar, so no feature depends on a remembered shortcut. */
  function openMoreMenu(event: MouseEvent) {
    const item = (label: string, id: string, hint?: string) => ({ label, hint: shortcutHint(id) ?? hint, run: () => runCommandById(id) })
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
    const foldedActions: MenuEntry[] = []
    if ((compact || fold >= 2) && hasEditor) {
      if (tabs.history.undo) foldedActions.push(item('撤销', 'edit.undo'))
      if (tabs.history.redo) foldedActions.push(item('重做', 'edit.redo'))
    }
    if (compact && active) foldedActions.push(item('关闭当前标签页', 'tab.close'))
    if (foldedActions.length) foldedActions.push('separator')
    // Folded writing tools; the format menu opens where this menu was.
    const writing: MenuEntry[] = (compact || fold >= 3) && isMarkdown ? [
      { label: '格式与插入…', run: () => {
        if (active?.markdown && active.mode === 'reading') tabs.setMode(active.id, 'edit')
        ui.showFormatPanel(rect.left, rect.bottom + 4)
      } },
      item('清单', 'format.checklist'),
      'separator'
    ] : []
    const readingTools: MenuEntry[] = hasEditor ? [
      item('本篇查找…', 'edit.find'),
      ...(isMarkdown ? [item('跳转到本文标题…', 'document.jumpHeading')] : []),
      'separator'
    ] : []
    // Keep research actions discoverable without making the titlebar wider.
    const research: MenuEntry[] = [
      { ...item('从模板新建笔记…', 'file.fromTemplate'), icon: 'compose' },
      ...(canExcerptMarkdown()
        ? [{ ...item('摘录选区到笔记…', 'document.excerptSelection'), icon: 'quote' as const }] : []),
      ...(isMarkdown && app.settings.pluginDocumentTasks
        ? [{ ...item('本文待办…', 'document.tasks'), icon: 'checklist' as const }] : []),
      'separator'
    ]
    menuBelow(event, [
      ...foldedActions,
      ...readingTools,
      ...research,
      ...writing,
      item(app.outlineVisible ? '隐藏大纲' : '显示大纲', 'view.outline'),
      item(app.sidebarVisible ? '隐藏侧边栏' : '显示侧边栏', 'view.sidebar'),
      item('关系图谱', 'view.graph'),
      'separator',
      item(app.settings.alignLeft ? '正文居中' : '正文靠左', 'view.alignLeft'),
      item('正文加宽', 'view.widerColumn'),
      item('正文变窄', 'view.narrowerColumn'),
      'separator',
      item('字号放大', 'view.zoomIn'),
      item('字号缩小', 'view.zoomOut'),
      item('字号还原', 'view.zoomReset'),
      'separator',
      item('导出…', 'file.export'),
      item(app.isDark ? '切换浅色' : '切换深色', 'view.appearance'),
      item('选择主题…', 'view.theme'),
      item('设置…', 'app.settings'),
      item('所有命令…', 'view.palette')
    ])
  }

  /** Undo / redo apply to text documents, not to plugin viewers. */
  const hasEditor = $derived(active !== null && !active.viewer)
  // Reading mode can mark text (highlight, underline), so undo works there too.
  const undoHint = $derived(tabs.history.undo ? '撤销' : '撤销（没有可撤销的操作）')
  const redoHint = $derived(tabs.history.redo ? '重做' : '重做（没有可重做的操作）')

  const keys = (spec: string) => formatKeySpec(spec, app.isMac)

  // ── Fitting: fold groups into 更多 one at a time while the tabs are cramped ──
  /** 0 all groups · 1 view folded · 2 also history · 3 also writing. */
  let fold = $state(0)
  let header: HTMLElement | undefined = $state()
  // Room for one full tab + peek so the view group stays visible on standard 1280px windows.
  const TAB_ROOM = 260
  const FOLD_GROUPS = ['.group.view', '.group.history', '.group.writing'] as const
  /** Cached widths (including toolbar gap) of each foldable group to avoid 0→3 thrashing on resize. */
  const groupWidths = [0, 0, 0]
  let fitting = false
  let refit = false
  let refitReveal = false

  function recordGroupWidths() {
    if (!header) return
    for (let i = 0; i < FOLD_GROUPS.length; i++) {
      if (fold > i) continue
      const el = header.querySelector<HTMLElement>(FOLD_GROUPS[i])
      if (el && el.offsetWidth > 0) groupWidths[i] = el.offsetWidth + 6
    }
  }

  async function fit(reveal = false) {
    if (collapsed) {
      if (fold !== 0) fold = 0
      return
    }
    if (fitting) {
      refit = true
      if (reveal) refitReveal = true
      return
    }
    fitting = true
    try {
      let shouldReveal = reveal
      do {
        refit = false
        if (refitReveal) {
          shouldReveal = true
          refitReveal = false
        }
        if (!strip) return
        const startFold = fold
        recordGroupWidths()
        while (fold < 3 && strip.clientWidth < Math.min(TAB_ROOM, strip.scrollWidth)) {
          fold++
          await tick()
        }
        if (fold === startFold && fold > 0) {
          while (fold > 0) {
            const next = fold - 1
            const cached = groupWidths[next]
            // Unfolding from 3 → 2 also restores the left/right strip arrows when overflowing.
            const extra = next === 2 && showOverflow ? 56 : 0
            const wanted = Math.min(TAB_ROOM, strip.scrollWidth)
            if (cached > 0 && strip.clientWidth - cached - extra < wanted) break
            fold--
            await tick()
            recordGroupWidths()
            if (strip.clientWidth < Math.min(TAB_ROOM, strip.scrollWidth)) {
              fold++
              await tick()
              break
            }
          }
        }
        measure()
        if (shouldReveal || fold !== startFold) {
          await tick()
          revealSelectedTab()
        }
        shouldReveal = false
      } while (refit)
    } finally {
      fitting = false
    }
  }

  $effect(() => {
    if (!header) return
    const observer = new ResizeObserver(([entry]) => {
      const width = entry.contentRect.width
      if (Math.abs(width - toolbarRoom) >= 1) toolbarRoom = width
      scheduleResize(true)
    })
    observer.observe(header)
    return () => observer.disconnect()
  })

  // Keep the available space independent of which open tab is selected.
  $effect(() => {
    void tabs.list.length
    void hasMarkdownTabs
    void hasEditorTabs
    void collapsed
    groupWidths.fill(0)
    untrack(() => { void fit(true) })
  })
</script>

<header class="toolbar" class:caption-buttons={!app.isMac} class:windows={app.info.platform === 'win32'} class:fold-1={fold >= 1} class:fold-2={fold >= 2} class:fold-3={fold >= 3} class:compact class:collapsed bind:this={header}>
  {#if showTitleControls}
    <TitleControls />
  {/if}

  {#if showOverflow}
    <button class="strip-arrow" aria-label="向左滚动标签页" disabled={edges.atStart} onclick={() => scrollPage(-1)}>
      <Icon name="chevron-left" size={14} />
    </button>
  {/if}
  <div class="tabs" class:small-set={smallSet} class:drop-ready={app.tabDropZones} class:overflowing={showOverflow} class:fade-start={showOverflow && !edges.atStart} class:fade-end={showOverflow && !edges.atEnd} role={collapsed ? 'group' : 'tablist'} aria-label="标签页" tabindex="-1" bind:this={strip} use:stripWheel onscroll={() => scheduleResize(false)} ondragover={overTabStrip} ondrop={dropOnTabStrip}>
    {#each tabs.list as tab (tab.id)}
      {@const selected = tab.id === tabs.activeId}
      <div
        class="tab"
        class:selected
        class:dirty={tab.dirty}
        data-tab={tab.id}
        title={tab.path ?? tab.title}
        role="presentation"
        oncontextmenu={(event) => {
          event.preventDefault()
          ui.showMenu(event.clientX, event.clientY, tabContextMenu(tab.id))
        }}
      >
        {#if smallSet}
          <!-- Measure the selected type weight even in the background: activating a
               tab must not move its neighbour or put Close under the pointer. -->
          <span class="tab-measure" aria-hidden="true">{tab.title}{details.has(tab.id) ? ' — ' + details.get(tab.id) : ''}</span>
        {/if}
        <button
          class="tab-main"
          role={collapsed ? 'button' : 'tab'}
          aria-selected={collapsed ? undefined : selected}
          aria-haspopup={titleOpensMenu && selected ? 'menu' : undefined}
          tabindex={collapsed || selected ? 0 : -1}
          onkeydown={navigateGroup}
          draggable={tab.markdown}
          ondragstart={(event) => { if (tab.markdown) startTabDrag(event, tab.id) }}
          ondragend={endTabDrag}
          onclick={(event) => {
            if (titleOpensMenu && selected) showAllTabs(event)
            else {
              if (!selected && event.detail > 0) clickedTab = tab.id
              tabs.activate(tab.id)
            }
          }}
          onmousedown={(event) => event.button === 1 && event.preventDefault()}
          onauxclick={(event) => event.button === 1 && tabs.close(tab.id)}
        >
          {#if tab.viewer}
            <span class="tab-icon" class:spin={tab.viewer.type === 'web' && tab.viewer.loading}>
              <Icon name={tabIcon(tab.viewer)} size={13} />
            </span>
          {/if}
          <span class="tab-title" class:warn={tab.conflict || tab.missing}>{tab.title}</span>
          {#if details.get(tab.id)}<span class="tab-detail">— {details.get(tab.id)}</span>{/if}
          {#if tab.dirty}<span class="dot" role="img" aria-label="未保存"></span>{/if}
          {#if titleOpensMenu && selected}<Icon name="chevron-down" size={12} />{/if}
        </button>
        {#if selected}
          <button class="tab-close" aria-label={`关闭 ${tab.title}`} onclick={() => tabs.close(tab.id)}>
            <Icon name="x" size={12} />
          </button>
        {/if}
      </div>
    {/each}
  </div>
  {#if showOverflow}
    <button class="strip-arrow" aria-label="向右滚动标签页" disabled={edges.atEnd} onclick={() => scrollPage(1)}>
      <Icon name="chevron" size={14} />
    </button>
    <button
      class="strip-arrow all-tabs"
      aria-label="所有标签页"
      aria-haspopup="menu"
      use:tooltip={{ text: `所有标签页（${tabs.list.length} 个，${hidden} 个不在视野内）` }}
      onclick={showAllTabs}
    >
      <Icon name="chevron-down" size={14} />
      {#if hidden}<span class="hidden-count">{hidden}</span>{/if}
    </button>
  {/if}

  <div class="drag-space" class:drop-ready={app.tabDropZones} role="presentation" ondragover={overTabStrip} ondrop={dropOnTabStrip}></div>

  <!-- Grouped by purpose: history · mode · writing · view, then 更多 with everything else. -->
  <div class="tools">
    {#if hasEditorTabs}
      <div class="group history" class:unavailable={!hasEditor} role="group" aria-label="撤销与重做">
        <button
          class="tool"
          aria-label="撤销"
          disabled={!tabs.history.undo}
          use:tooltip={{ text: undoHint, keys: keys('Mod-z') }}
          onclick={() => runCommandById('edit.undo')}
        >
          <Icon name="undo" size={17} />
        </button>
        <button
          class="tool"
          aria-label="重做"
          disabled={!tabs.history.redo}
          use:tooltip={{ text: redoHint, keys: keys(app.isMac ? 'Mod-Shift-z' : 'Mod-y') }}
          onclick={() => runCommandById('edit.redo')}
        >
          <Icon name="redo" size={17} />
        </button>
      </div>
    {/if}

    {#if active && (isMarkdown || (!compact && hasMarkdownTabs))}
      <div class="group modes" class:unavailable={!isMarkdown} role={compact ? 'group' : 'radiogroup'} aria-label="文档模式">
        {#if compact}
          <button
            class="tool segment mode-picker on"
            aria-label={`文档模式：${MODE_INFO[active.mode].label}`}
            aria-haspopup="menu"
            use:tooltip={{ text: MODE_INFO[active.mode].hint, keys: keys('Mod-Shift-m') }}
            onclick={(event) => showModes(event, active.id, active.mode)}
          >
            {MODE_INFO[active.mode].name}
            <Icon name="chevron-down" size={12} />
          </button>
        {:else}
          {#each DOCUMENT_MODES as option (option)}
            {@const info = MODE_INFO[option]}
            <button
              class="tool segment"
              class:on={active.mode === option}
              role="radio"
              aria-checked={active.mode === option}
              tabindex={active.mode === option ? 0 : -1}
              onkeydown={navigateGroup}
              aria-label={info.label}
              use:tooltip={{ text: info.hint, keys: keys('Mod-Shift-m') }}
              onclick={() => tabs.setMode(active.id, option)}
            >
              <Icon name={info.icon} size={14} />
              {info.name}
            </button>
          {/each}
        {/if}
      </div>

      <div class="group writing" class:unavailable={!isMarkdown} role="group" aria-label="写作">
        <button
          class="tool format"
          aria-label="格式与插入"
          aria-haspopup="menu"
          use:tooltip={{ text: active.mode === 'reading' ? '格式与插入（会切换到编辑模式）' : '格式与插入：标题、列表、表格、图片、公式…' }}
          onclick={openFormatMenu}
        >
          <span class="aa">Aa</span>
          <Icon name="chevron-down" size={11} />
        </button>
        <button
          class="tool"
          aria-label="清单"
          use:tooltip={{ text: '清单：所选行变成待办，再按一次取消' }}
          onclick={() => runCommandById('format.checklist')}
        >
          <Icon name="checklist" size={17} />
        </button>
      </div>
    {/if}

    <div class="group view" role="group" aria-label="视图">
      <button
        class="tool"
        class:on={app.outlineVisible}
        aria-label={app.outlineVisible ? '隐藏大纲' : '显示大纲'}
        aria-pressed={app.outlineVisible}
        disabled={!isMarkdown}
        use:tooltip={{ text: app.outlineVisible ? '隐藏大纲与反向链接' : '显示大纲与反向链接', keys: keys('Mod-Alt-1') }}
        onclick={() => runCommandById('view.outline')}
      >
        <Icon name="outline" size={17} />
      </button>
      <button
        class="tool"
        aria-label={app.isDark ? '切换浅色' : '切换深色'}
        use:tooltip={{ text: app.isDark ? '切换浅色' : '切换深色' }}
        onclick={toggleAppearance}
      >
        <Icon name={app.isDark ? 'moon' : 'sun'} size={17} />
      </button>
      <button
        class="tool"
        aria-label="导出"
        disabled={!isMarkdown}
        use:tooltip={{ text: '导出 PDF / HTML / PNG', keys: keys('Mod-Shift-e') }}
        onclick={() => runCommandById('file.export')}
      >
        <Icon name="share" size={17} />
      </button>
    </div>

    <button
      class="tool more"
      aria-label="更多"
      aria-haspopup="menu"
      use:tooltip={{ text: '更多：查找、笔记工具、排版和设置' }}
      onclick={openMoreMenu}
    >
      <Icon name="more" size={17} />
    </button>
  </div>
</header>

<style>
  .toolbar {
    display: flex;
    align-items: center;
    flex: none;
    height: var(--titlebar-height);
    padding-right: 10px;
    background: var(--bg-toolbar);
    border-bottom: 1px solid var(--separator);
    container: toolbar / inline-size;
    contain: layout style;
    user-select: none;
    -webkit-app-region: drag;
  }

  /*
   * Only interactive controls opt out of window dragging, so empty strip space,
   * group gaps and hidden placeholder groups (on PDF/web/data tabs) stay
   * draggable like a native title bar.
   */
  .tab,
  .tabs.overflowing,
  .group:not(.unavailable),
  .tools > .tool {
    -webkit-app-region: no-drag;
  }

  /*
   * Room for the native minimize / maximize / close buttons (3 x 46px) plus
   * 8px. The titlebar-area variables give their real width in CSS pixels,
   * which shrinks as the interface scale zooms the page.
   */
  .toolbar.caption-buttons:not(.windows) {
    padding-right: calc(100vw - env(titlebar-area-x, 0px) - env(titlebar-area-width, calc(100vw - 138px)) + 8px);
  }

  /* Keep the draggable rectangle clear of the Windows caption buttons. */
  .toolbar.windows {
    margin-right: var(--caption-width);
    padding-right: 8px;
  }

  .tabs {
    --tab-scrollbar-height: 6px;
    display: flex;
    align-items: center;
    gap: 2px;
    flex: 0 1 auto;
    min-width: 0;
    height: 100%;
    padding: var(--tab-scrollbar-height) 0 0 8px;
    overflow-x: auto;
    overflow-y: hidden;
  }

  /* Give short filenames their own footprint and a longer filename the room
     it needs. Cap very long names. Crowded strips keep fixed page-like steps. */
  .tabs.small-set .tab {
    flex: 0 1 auto;
    min-width: 92px;
    max-width: 312px;
  }

  .tab-measure {
    visibility: hidden;
    pointer-events: none;
    white-space: nowrap;
    overflow: hidden;
    padding-inline: 12px 28px;
    font-size: 13px;
    font-weight: 600;
  }

  .tab:has(.tab-icon) .tab-measure { padding-inline-start: 34px; }

  .small-set .tab-main { position: absolute; inset: 0; width: 100%; }
  .tabs::-webkit-scrollbar {
    height: var(--tab-scrollbar-height);
  }

  .tabs::-webkit-scrollbar-track {
    background: transparent;
  }

  /* A thin scrollbar under the tabs while some are out of sight, darker on
     hover. Its room is always kept, so tabs never move. Colors are set per
     class: Chromium doesn't repaint a scrollbar for a variable change. */
  .tabs::-webkit-scrollbar-thumb {
    /* The global thumb's 3px clear border would leave nothing of a thin bar. */
    border: 1px solid transparent;
    border-radius: 3px;
    background-clip: content-box;
    background-color: transparent;
  }

  .tabs.overflowing::-webkit-scrollbar-thumb {
    background-color: var(--scrollbar);
  }

  .tabs.overflowing:hover::-webkit-scrollbar-thumb {
    background-color: var(--scrollbar-hover);
  }

  /* Tabs fade out at an edge that hides more tabs. */
  .tabs.fade-start {
    mask-image: linear-gradient(to right, transparent, #000 8px);
  }

  .tabs.fade-end {
    mask-image: linear-gradient(to left, transparent, #000 8px);
  }

  .tabs.fade-start.fade-end {
    mask-image: linear-gradient(to right, transparent, #000 8px, #000 calc(100% - 8px), transparent);
  }

  .strip-arrow {
    -webkit-app-region: no-drag;
    display: grid;
    grid-auto-flow: column;
    align-items: center;
    gap: 1px;
    flex: none;
    min-width: 24px;
    height: 26px;
    padding: 0 4px;
    border: none;
    border-radius: 6px;
    color: var(--text-secondary);
    background: transparent;
  }

  .strip-arrow:hover:not(:disabled) {
    color: var(--text-primary);
    background: var(--bg-hover);
  }

  .strip-arrow:disabled {
    opacity: 0.3;
  }

  .strip-arrow:first-of-type {
    margin-left: 6px;
  }

  .hidden-count {
    font-size: 11px;
    font-variant-numeric: tabular-nums;
  }

  .all-tabs {
    width: 42px;
    justify-content: center;
  }

  .drag-space {
    flex: 1;
    min-width: 24px;
    height: 100%;
    -webkit-app-region: drag;
  }

  .tabs.drop-ready,
  .drag-space.drop-ready {
    -webkit-app-region: no-drag;
    box-shadow: inset 0 -2px var(--accent);
  }

  .tab {
    position: relative;
    display: flex;
    align-items: center;
    flex: 0 0 180px;
    min-width: 0;
    height: 28px;
    border-radius: 7px;
    color: var(--text-secondary);
    transition:
      background-color var(--duration-fast) var(--ease),
      color var(--duration-fast) var(--ease);
  }

  .tab:hover {
    background: var(--bg-hover);
  }

  .tab.selected {
    color: var(--text-primary);
    background: var(--bg-primary);
    box-shadow: inset 0 0 0 1px var(--border-control), 0 1px 2px color-mix(in srgb, var(--text-primary) 7%, transparent);
  }

  .tab.selected .tab-icon { color: var(--text-accent); }

  /* A hairline between two plain tabs, so each title reads as its own tab. */
  .tab + .tab::after {
    content: '';
    position: absolute;
    left: -2px;
    top: 25%;
    bottom: 25%;
    width: 1px;
    background: var(--separator);
    pointer-events: none;
  }

  .tab.selected::after,
  .tab.selected + .tab::after,
  .tab:hover::after,
  .tab:hover + .tab::after {
    opacity: 0;
  }

  :global(:root[data-theme='sakura-cream']) .tab.selected {
    border-radius: 16px;
    background: var(--bg-inline-code);
  }

  :global(:root[data-theme='sakura-cream']) .tab.selected::before {
    content: '';
    position: absolute;
    inset: 2px 3px;
    border: 1px dashed var(--inline-code-border);
    border-radius: inherit;
    transform: rotate(-1deg);
    pointer-events: none;
  }

  .tab-main {
    flex: 1;
    display: flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
    height: 100%;
    padding: 0 28px 0 12px;
    border: none;
    font-size: 12.5px;
    background: transparent;
    cursor: default;
  }

  .tab.selected .tab-main {
    font-size: 13px;
    font-weight: 600;
  }

  .tab-title {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .tab-icon {
    display: grid;
    flex: none;
    margin-right: 5px;
    color: var(--text-tertiary);
  }

  /* A web page that is loading: the globe turns slowly. */
  .tab-icon.spin {
    color: var(--text-accent);
    animation: tab-spin 1.4s linear infinite;
  }

  @keyframes tab-spin {
    to {
      transform: rotate(360deg);
    }
  }

  .tab-title.warn {
    color: var(--warning);
  }

  .tab-detail {
    flex: none;
    max-width: 32%;
    overflow: hidden;
    font-size: 11px;
    color: var(--text-tertiary);
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  /* Overlay the reserved space on the active tab so the tab itself stays one size. */
  .tab-close {
    position: absolute;
    top: 50%;
    right: 4px;
    transform: translateY(-50%);
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    padding: 0 0 0 6px;
    border: none;
    border-radius: 4px;
    color: var(--text-secondary);
    background: transparent;
  }

  .tab-close:hover {
    background: var(--bg-active);
    color: var(--text-primary);
  }

  .dot {
    position: absolute;
    top: calc(50% - 3px);
    right: 10px;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: currentColor;
    pointer-events: none;
  }

  .tab.selected .dot {
    right: 22px;
  }

  /* The tools keep their size; a crowded window scrolls the tabs instead. */
  .tools {
    display: flex;
    flex: none;
    align-items: center;
    gap: 6px;
    white-space: nowrap;
  }

  /* A cluster of related buttons; the gaps between clusters show the grouping. */
  .group {
    display: flex;
    align-items: center;
    gap: 1px;
  }

  .group.unavailable {
    visibility: hidden;
    pointer-events: none;
    -webkit-app-region: drag;
  }

  /* Edit / Reading / Source: the current mode is always visible and one click away. */
  .modes {
    padding: 2px;
    border-radius: 8px;
    background: color-mix(in srgb, var(--bg-hover) 75%, var(--bg-toolbar));
    box-shadow: inset 0 0 0 1px var(--separator);
  }

  .tool.segment {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 3px;
    width: auto;
    height: 24px;
    padding: 0 6px;
    font-size: 12px;
  }

  .tool.segment.on {
    color: var(--text-primary);
    font-weight: 600;
    background: var(--bg-primary);
    box-shadow: inset 0 0 0 1px var(--separator);
  }

  .tool.segment.on :global(svg) { color: var(--text-accent); }
  .tools .group + .group { position: relative; }
  .tools .group:not(.modes, .unavailable) + .group:not(.modes, .unavailable)::before {
    content: ''; position: absolute; left: -4px; height: 12px;
    border-left: 1px solid var(--separator); pointer-events: none;
  }
  .tool.format {
    display: flex;
    gap: 1px;
    width: auto;
    padding: 0 5px 0 7px;
  }

  /* Folded groups stay reachable from 更多, which lists them all. */
  .fold-1 .group.view,
  .fold-2 .group.history,
  .fold-3 .group.writing,
  .compact .group.view,
  .compact .group.history,
  .compact .group.writing,
  .fold-3 .strip-arrow:not(.all-tabs) {
    display: none;
  }

  .fold-2 .tools,
  .compact .tools {
    gap: 6px;
  }

  .collapsed .tabs {
    overflow: hidden;
    padding: 0 0 0 6px;
  }

  .collapsed .tabs:has(.selected) {
    flex: 1;
  }

  .collapsed:not(.compact) .tabs {
    flex: 0 1 300px;
  }

  .collapsed .tab.selected {
    flex: 1;
    padding-inline: 8px;
  }

  .collapsed .tab-main {
    padding: 0;
  }

  .collapsed:not(.compact) .tab-main {
    padding-right: 24px;
  }

  .collapsed .tab:not(.selected),
  .compact .tab-close,
  .collapsed .tab-detail {
    display: none;
  }

  .collapsed .tab-main .dot {
    position: static;
    flex: none;
  }

  .collapsed .tab-main > :global(svg) {
    flex: none;
  }

  .compact .tabs:has(.selected) ~ .drag-space {
    flex: 0 0 24px;
    min-width: 0;
  }

  /* At high interface zoom, reserve the remaining title bar for the file name. */
  @media (max-width: 460px) {
    .compact .tabs {
      padding-left: 2px;
    }

    .compact .tab.selected,
    .compact .mode-picker {
      padding-inline: 4px;
    }

    .compact .tools {
      gap: 3px;
    }

    .compact .more {
      width: 24px;
    }

    .compact .tabs:has(.selected) ~ .drag-space {
      flex-basis: 12px;
    }
  }

  .tool {
    display: grid;
    place-items: center;
    width: 28px;
    height: 26px;
    padding: 0;
    border: none;
    border-radius: 7px;
    color: var(--text-secondary);
    background: transparent;
    transition:
      background-color var(--duration-fast) var(--ease),
      color var(--duration-fast) var(--ease);
  }

  .tool:hover:not(:disabled) {
    color: var(--text-primary);
    background: var(--bg-hover);
  }

  .tool:active:not(:disabled) {
    background: var(--bg-active);
  }

  .tool.on {
    color: var(--text-accent);
  }

  .tool:disabled {
    opacity: 0.35;
  }

  .toolbar button:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: -2px;
    border-radius: 6px;
  }

  .format .aa {
    font-size: 13px;
    font-weight: 700;
    letter-spacing: -0.02em;
  }
</style>
