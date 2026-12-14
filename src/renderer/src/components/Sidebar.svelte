<script lang="ts">
  import { tick, untrack } from 'svelte'
  import { keyWidth, startPanelResize } from '../lib/panel-resize'
  import type { DirEntry } from '../../../shared/ipc'
  import { FILE_SORTS, type FileSort } from '../../../shared/file-sort'
  import { READING_STATUSES } from '../../../shared/reading-status'
  import { basename, dirname, extname, markdownLink, samePath } from '../lib/paths'
  import { tooltip } from '../lib/tooltip'
  import { sidebarFor } from '../lib/sidebar-follow'
  import { call } from '../lib/api'
  import { fileInfoText } from '../lib/file-info'
  import { fileMark, FILE_MARKS } from '../lib/tree-glyph'
  import TreeGlyph from './TreeGlyph.svelte'
  import { folderBranches } from '../lib/folder-branches'
  import { folderIconColor, folderIconDesign } from '../../../shared/folder-icons'
  import {
    canMoveInto,
    createEntry,
    entryMenu,
    moveEntryTo,
    openFolderDialog,
    renameEntry,
    starMenu,
    trashEntry,
    workspaceMenu
  } from '../state/actions'
  import { app } from '../state/app.svelte'
  import { tabs } from '../state/tabs.svelte'
  import { ui } from '../state/ui.svelte'
  import { workspace, type TreeRow } from '../state/workspace.svelte'
  import { searchInFiles } from '../state/search'
  import { readingStatusFor } from '../state/reading-status.svelte'
  import Icon from './Icon.svelte'
  import ReadingGlyph from './ReadingGlyph.svelte'
  import SearchPanel from './SearchPanel.svelte'
  import TitleControls from './TitleControls.svelte'

  const LIMITS = { min: 180, max: 520 }

  let tree: HTMLDivElement | undefined = $state()
  let treeFocused = $state(false)
  let starsOpen = $state(true)

  function navigateViewTabs(event: KeyboardEvent) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const button = event.currentTarget as HTMLButtonElement
    const next = event.key === 'Home' ? 'files' : event.key === 'End' ? 'search'
      : event.key === 'ArrowRight' || event.key === 'ArrowLeft'
        ? button.dataset.view === 'files' ? 'search' : 'files' : null
    if (!next) return
    event.preventDefault()
    event.stopPropagation()
    // Manual activation: arrows explore; Enter/Space opens the focused view.
    // Opening Search still places the caret in its field, as it does by mouse.
    button.closest('[role=tablist]')?.querySelector<HTMLButtonElement>(`[data-view="${next}"]`)?.focus()
  }

  function showMenu(event: MouseEvent, items: ReturnType<typeof starMenu>) {
    event.preventDefault()
    event.stopPropagation()
    ui.showMenu(event.clientX, event.clientY, items)
  }

  const SORT_LABELS: Record<FileSort, string> = {
    'name-asc': '文件名（A-Z）',
    'name-desc': '文件名（Z-A）',
    'mtime-desc': '编辑时间（从新到旧）',
    'mtime-asc': '编辑时间（从旧到新）',
    'birth-desc': '创建时间（从新到旧）',
    'birth-asc': '创建时间（从旧到新）'
  }

  function showSortMenu(event: MouseEvent) {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
    const items = FILE_SORTS.map((order) => ({
      label: SORT_LABELS[order],
      checked: app.settings.fileSort === order,
      run: () => void app.updateSettings({ fileSort: order })
    }))
    ui.showMenu(rect.left, rect.bottom + 4, [items[0], items[1], 'separator', items[2], items[3], 'separator', items[4], items[5]])
  }

  /** The file in the foreground, including files opened in a viewer. */
  const activePath = $derived(tabs.fileOf(tabs.active))

  // Top-level folder each row belongs to; Retroma draws each as a sleeve.
  const branches = $derived(
    folderBranches(workspace.rows, { isOpen: (path) => workspace.expanded.has(path), activePath })
  )
  // Every folder that comes into view gets its own random icon (kept afterwards).
  $effect(() => workspace.assignFolderIcons(workspace.rows))
  const currentIndex = $derived(activePath ? workspace.rows.findIndex((row) => samePath(row.entry.path, activePath)) : -1)
  const selectedIndex = $derived(workspace.rows.findIndex((row) => samePath(row.entry.path, workspace.selected)))

  // The selection follows the document in front, as in Finder-style source
  // lists: its folders open and the row scrolls into sight. A document from
  // elsewhere (a note, a file outside the folder) leaves nothing selected, so
  // the tree never points at a file that is no longer in front.
  $effect(() => {
    const { select } = sidebarFor(activePath, { root: workspace.root, notesDir: null })
    // Opening a folder clears the tree; select the document in front again.
    void workspace.opened
    untrack(() => {
      if (!select) {
        workspace.selected = null
        return
      }
      void workspace.reveal(select).then(async (shown) => {
        if (!shown || !samePath(workspace.selected, select)) return
        await tick()
        tree?.querySelector<HTMLElement>('.row.selected')?.scrollIntoView({ block: 'nearest' })
      })
    })
  })

  function activate(row: TreeRow) {
    workspace.selected = row.entry.path
    if (row.entry.kind === 'dir') void workspace.toggle(row.entry.path)
    else void tabs.openPath(row.entry.path)
  }

  /*
   * Moving entries by dragging them inside the sidebar. The drag carries our
   * own type (so the window's file-drop overlay ignores it) plus a Markdown
   * link as text, so dropping a row into a document inserts a link to it.
   * Ctrl at the drop copies instead of moving, as in Explorer.
   */
  const ENTRY_TYPE = 'application/x-xxpang-entry'
  let dragged: DirEntry | null = $state(null)
  let scroller: HTMLDivElement | undefined = $state()
  let expandTimer: ReturnType<typeof setTimeout> | undefined
  let expandDir: string | null = null
  let scrollFrame = 0
  let scrollSpeed = 0

  function onRowDragStart(event: DragEvent, entry: DirEntry) {
    const transfer = event.dataTransfer
    if (!transfer) return
    dragged = entry
    workspace.selected = entry.path
    const doc = tabs.active?.markdown ? tabs.active.path : null
    transfer.setData(ENTRY_TYPE, entry.path)
    transfer.setData('text/plain', markdownLink(doc ? dirname(doc) : null, entry.path))
    transfer.effectAllowed = 'copyMove'
  }

  function isEntryDrag(event: DragEvent): boolean {
    return Boolean(dragged && event.dataTransfer?.types.includes(ENTRY_TYPE))
  }

  /** Folder under the pointer: a folder row, a file row's folder, the root header or empty tree space. */
  function dropTargetOf(event: DragEvent): string | null {
    const marked = (event.target as Element | null)?.closest?.<HTMLElement>('[data-drop-dir]')
    if (marked) return marked.dataset.dropDir ?? null
    return (event.target as Element | null)?.closest?.('.tree') ? workspace.root : null
  }

  function onSidebarDragOver(event: DragEvent) {
    if (!isEntryDrag(event) || !dragged) return
    autoScroll(event.clientY)
    const dir = dropTargetOf(event)
    const copy = event.ctrlKey
    holdToExpand(event, dir)
    if (!dir || !canMoveInto(dragged.path, dir, copy)) {
      ui.dropDir = null
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'none'
      return
    }
    event.preventDefault()
    if (event.dataTransfer) event.dataTransfer.dropEffect = copy ? 'copy' : 'move'
    ui.dropDir = dir
  }

  function onSidebarDrop(event: DragEvent) {
    if (!isEntryDrag(event) || !dragged) return
    event.preventDefault()
    const entry = dragged
    const dir = dropTargetOf(event)
    endDrag()
    if (dir) void moveEntryTo(entry.path, dir, { copy: event.ctrlKey })
  }

  function endDrag() {
    dragged = null
    ui.dropDir = null
    clearTimeout(expandTimer)
    expandDir = null
    autoScroll(null)
  }

  /** Hovering a closed folder for a moment opens it. */
  function holdToExpand(event: DragEvent, dir: string | null) {
    const row = (event.target as Element | null)?.closest?.<HTMLElement>('.row[data-kind="dir"]')
    const closedDir = row && dir && !workspace.expanded.has(dir) ? dir : null
    if (closedDir === expandDir) return
    clearTimeout(expandTimer)
    expandDir = closedDir
    if (closedDir) expandTimer = setTimeout(() => void workspace.expand(closedDir), 650)
  }

  /** Scrolls the list while dragging near its top or bottom edge. */
  function autoScroll(clientY: number | null) {
    const box = scroller?.getBoundingClientRect()
    const edge = 36
    scrollSpeed =
      clientY === null || !box ? 0 : clientY < box.top + edge ? -8 : clientY > box.bottom - edge ? 8 : 0
    if (scrollSpeed && !scrollFrame) {
      const step = () => {
        if (!scrollSpeed || !scroller) {
          scrollFrame = 0
          return
        }
        scroller.scrollTop += scrollSpeed
        scrollFrame = requestAnimationFrame(step)
      }
      scrollFrame = requestAnimationFrame(step)
    }
  }

  function onRowContext(event: MouseEvent, entry: DirEntry | null) {
    event.preventDefault()
    event.stopPropagation()
    if (entry) workspace.selected = entry.path
    const items = entryMenu(entry)
    if (items.length > 0) ui.showMenu(event.clientX, event.clientY, items)
  }

  function select(index: number) {
    const rows = workspace.rows
    const clamped = Math.max(0, Math.min(rows.length - 1, index))
    const row = rows[clamped]
    if (!row) return
    workspace.selected = row.entry.path
    tree?.querySelector<HTMLElement>(`[data-index="${clamped}"]`)?.scrollIntoView({ block: 'nearest' })
  }

  function onTreeKey(event: KeyboardEvent) {
    const rows = workspace.rows
    const row = rows[selectedIndex]
    if (row && (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10'))) {
      event.preventDefault()
      const box = tree?.querySelector(`[data-index="${selectedIndex}"]`)?.getBoundingClientRect()
      if (box) ui.showMenu(box.left + 24, box.bottom, entryMenu(row.entry))
      return
    }
    switch (event.key) {
      case 'ArrowDown':
        select(selectedIndex + 1)
        break
      case 'ArrowUp':
        select(selectedIndex <= 0 ? 0 : selectedIndex - 1)
        break
      case 'ArrowRight':
        if (row?.entry.kind === 'dir') {
          if (!workspace.expanded.has(row.entry.path)) void workspace.toggle(row.entry.path)
          else select(selectedIndex + 1)
        }
        break
      case 'ArrowLeft':
        if (row?.entry.kind === 'dir' && workspace.expanded.has(row.entry.path)) {
          void workspace.toggle(row.entry.path)
        } else if (row) {
          for (let i = selectedIndex - 1; i >= 0; i--) {
            if (rows[i].depth < row.depth) {
              select(i)
              break
            }
          }
        }
        break
      case 'Enter':
        if (row) activate(row)
        break
      case 'F2':
        if (row) void renameEntry(row.entry)
        break
      case 'Delete':
        if (row) void trashEntry(row.entry)
        break
      default:
        return
    }
    event.preventDefault()
  }

  function startResize(event: PointerEvent) {
    startPanelResize(event, app.sidebarWidth, 'right', LIMITS, (width) => (app.sidebarWidth = width))
  }

  function onResizeKey(event: KeyboardEvent) {
    const width = keyWidth(app.sidebarWidth, event.key, event.shiftKey, 'right', LIMITS)
    if (width === null) return
    app.sidebarWidth = width
    event.preventDefault()
  }
</script>

{#snippet readingBadge(path: string)}
  {@const status = readingStatusFor(path)}
  {#if status}
    <span class="reading-status" role="img" aria-label={`阅读状态：${READING_STATUSES[status]}`} use:tooltip={{ text: READING_STATUSES[status] }}><ReadingGlyph {status} /></span>
  {/if}
{/snippet}

<aside
  class="sidebar"
  style:width="{app.sidebarWidth}px"
  style:max-width="{app.sidebarMaxWidth}px"
  ondragover={onSidebarDragOver}
  ondrop={onSidebarDrop}
  ondragleave={(event) => {
    if (dragged && !(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) ui.dropDir = null
  }}
>
  {#snippet viewTabs()}
  <div class="view-tabs" role="tablist" aria-label="侧边栏">
    <button
      class="mini view-tab"
      role="tab"
      aria-label="文件"
      data-view="files"
      tabindex={app.sidebarTab === 'files' ? 0 : -1}
      onkeydown={navigateViewTabs}
      aria-selected={app.sidebarTab === 'files'}
      use:tooltip={{ text: '文件' }}
      onclick={() => (app.sidebarTab = 'files')}
    >
      <Icon name="folder" size={15} /><span>文件</span>
    </button>
    <button
      class="mini view-tab"
      role="tab"
      aria-label="搜索"
      data-view="search"
      tabindex={app.sidebarTab === 'search' ? 0 : -1}
      onkeydown={navigateViewTabs}
      aria-selected={app.sidebarTab === 'search'}
      use:tooltip={{ text: '搜索' }}
      onclick={searchInFiles}
    >
      <Icon name="search" size={15} /><span>搜索</span>
    </button>
  </div>
  {/snippet}

  <!-- The title row holds the page tabs; on macOS it keeps the toggle beside the traffic lights. -->
  <div class="titlebar" class:with-tabs={!app.isMac}>
    {#if app.isMac}<TitleControls />{:else}{@render viewTabs()}{/if}
  </div>
  {#if app.isMac}{@render viewTabs()}{/if}

  {#if app.sidebarTab === 'search'}
    <SearchPanel />
  {:else}
  {#if workspace.root}
    {@const root = workspace.root}
    <div class="tree-tools" role="group" aria-label="文件操作">
      <div class="tool-cluster">
        <button class="mini" aria-label="新建文件" use:tooltip={{ text: '新建文件' }} onclick={() => createEntry(root, 'file')}>
          <Icon name="file-plus" size={15} />
        </button>
        <button class="mini" aria-label="新建文件夹" use:tooltip={{ text: '新建文件夹' }} onclick={() => createEntry(root, 'folder')}>
          <Icon name="folder-plus" size={15} />
        </button>
      </div>
      <span class="tool-rule" aria-hidden="true"></span>
      <div class="tool-cluster">
        <button class="mini" aria-label="排序" use:tooltip={{ text: '排序' }} onclick={showSortMenu}>
          <Icon name="sort" size={15} />
        </button>
        <button class="mini" aria-label="刷新" use:tooltip={{ text: '刷新' }} onclick={() => workspace.refresh()}>
          <Icon name="refresh" size={15} />
        </button>
        <button class="mini" aria-label="全部折叠" use:tooltip={{ text: '全部折叠' }} onclick={() => workspace.expanded.clear()}>
          <Icon name="collapse" size={15} />
        </button>
      </div>
    </div>
  {/if}

  <div class="scroll" bind:this={scroller}>
      {#if workspace.starred.length > 0}
        <button class="group" aria-expanded={starsOpen} onclick={() => (starsOpen = !starsOpen)}>
          <span class="chevron" class:open={starsOpen}><Icon name="chevron" size={13} /></span>
          <span class="kind star"><Icon name="star" size={15} /></span>
          <span class="group-name">星标文件</span>
          <span class="badge">{workspace.starred.length}</span>
        </button>
        {#if starsOpen}
          {#each workspace.starred as path (path)}
            <button
              class="row star-row"
              class:active={samePath(path, activePath)}
              aria-current={samePath(path, activePath) ? 'page' : undefined}
              title={path}
              onclick={() => tabs.openPath(path)}
              oncontextmenu={(event) => showMenu(event, starMenu(path))}
            >
              <span class="kind"><TreeGlyph mark={fileMark(path)} /></span>
              <span class="name">{basename(path)}</span>
              {@render readingBadge(path)}
            </button>
          {/each}
        {/if}
      {/if}

      {#if workspace.root}
          <div
            class="tree"
            class:drop-target={samePath(ui.dropDir, workspace.root)}
            class:focused={treeFocused && app.windowFocused}
            role="tree"
            aria-label="文件列表"
            tabindex="0"
            bind:this={tree}
            onfocusin={() => (treeFocused = true)}
            onfocusout={() => (treeFocused = false)}
            onkeydown={onTreeKey}
            oncontextmenu={(event) => onRowContext(event, null)}
          >
            {#each workspace.rows as row, index (row.entry.path)}
              {@const isDir = row.entry.kind === 'dir'}
              {@const open = isDir && workspace.expanded.has(row.entry.path)}
              {@const mark = isDir ? 'folder' : fileMark(row.entry.path)}
              {@const typeLabel = mark === 'folder' ? '文件夹' : FILE_MARKS[mark][0]}
              {@const count = isDir ? workspace.countFor(row.entry.path) : 0}
              {@const branch = branches[index]}
              {@const design = isDir && app.settings.folderIcons ? folderIconDesign(workspace.folderIcon(row.entry.path)) : undefined}
              {@const suffix = isDir ? 0 : extname(row.entry.name).length}
              <div
                class="row"
                data-branch={branch?.branch}
                class:branch-first={branch?.first}
                class:branch-last={branch?.last}
                class:branch-open={branch?.open}
                class:branch-current={branch?.current}
                class:selected={index === selectedIndex}
                class:active={!isDir && index === currentIndex}
                aria-current={!isDir && index === currentIndex ? 'page' : undefined}
                class:drop-target={isDir && samePath(ui.dropDir, row.entry.path)}
                data-drop-dir={isDir ? row.entry.path : dirname(row.entry.path)}
                data-kind={row.entry.kind}
                draggable="true"
                class:dragging={samePath(dragged?.path, row.entry.path)}
                ondragstart={(event) => onRowDragStart(event, row.entry)}
                ondragend={endDrag}
                role="treeitem"
                tabindex="-1"
                aria-level={row.depth + 1}
                aria-selected={index === selectedIndex}
                aria-expanded={isDir ? open : undefined}
                data-index={index}
                style:--tree-indent="{row.depth * 16}px"
                use:tooltip={{ text: typeLabel, side: 'right', arrow: true, load: () => call('fs:stat', row.entry.path).then((info) => typeLabel + '\n' + fileInfoText(info)) }}
                onclick={() => activate(row)}
                onkeydown={(event) => {
                  if (event.key === 'Enter') {
                    event.stopPropagation()
                    activate(row)
                  }
                }}
                oncontextmenu={(event) => onRowContext(event, row.entry)}
              >
                <span class="chevron" class:open class:hidden={!isDir}><Icon name="chevron" size={13} /></span>
                <span class="row-label">
                  <span class="kind" class:folder={isDir} data-icon={design?.id}>
                    <TreeGlyph {mark} {open} emblem={design?.id} pigment={design ? folderIconColor(design, app.theme.dark) : undefined} />
                  </span>
                  <span class="name">{#if suffix}{row.entry.name.slice(0, -suffix)}<span class="file-ext">{row.entry.name.slice(-suffix)}</span>{:else}{row.entry.name}{/if}</span>
                </span>
                {#if !isDir && workspace.isStarred(row.entry.path)}
                  <span class="starred"><Icon name="star" size={12} /></span>
                {/if}
                {#if !isDir}{@render readingBadge(row.entry.path)}{/if}
                {#if count}<span class="badge">{count}</span>{/if}
              </div>
            {:else}
              <p class="hint">此文件夹为空。</p>
            {/each}
          </div>
      {/if}

      {#if !workspace.root}
        <div class="empty">
          <span class="empty-mark"><TreeGlyph mark="folder" /></span>
          <strong>没有打开的文件夹</strong>
          <p>打开文件夹，在这里浏览和管理笔记。</p>
          <button class="btn" class:primary={Boolean(tabs.active)} onclick={openFolderDialog}>打开文件夹…</button>
        </div>
      {/if}
  </div>
  {/if}

  <div class="footer">
    <button
      class="switcher"
      aria-haspopup="menu"
      title={workspace.root ?? undefined}
      onclick={(event) => {
        const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
        ui.showMenu(rect.left + 6, rect.top - 6, workspaceMenu())
      }}
    >
      <span class="switcher-mark"><TreeGlyph mark="folder" /></span>
      <span class="switcher-text">
        <span class="switcher-caption">工作区</span>
        <span class="switcher-name">{workspace.root ? workspace.name : '选择文件夹'}</span>
      </span>
      <Icon name="chevrons-updown" size={13} />
    </button>
  </div>

  <button
    class="resizer"
    aria-label="调整侧边栏宽度（方向键）"
    onpointerdown={startResize}
    onkeydown={onResizeKey}
  ></button>
</aside>

<style>
  .sidebar {
    position: relative;
    display: flex;
    flex-direction: column;
    flex: none;
    min-width: 0;
    background: var(--bg-sidebar);
    border-right: 1px solid var(--separator);
    user-select: none;
  }

  .titlebar {
    flex: none;
    height: var(--titlebar-height);
    -webkit-app-region: drag;
  }

  .titlebar.with-tabs {
    display: flex;
    align-items: center;
    padding: 0 10px;
  }

  /* Page tabs (files / search), as in Obsidian's sidebar header. */
  .view-tabs {
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 2px;
    box-shadow: inset 0 0 0 1px var(--separator);
    background: var(--paper-well);
    border-radius: 8px;
    -webkit-app-region: no-drag;
  }

  .titlebar:not(.with-tabs) + .view-tabs {
    margin: 0 10px 6px;
  }

  .mini.view-tab {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    width: auto;
    height: 26px;
    padding-inline: 8px;
    font-size: 12px;
  }

  .view-tab[aria-selected='true'] {
    color: var(--text-primary);
    background: var(--bg-primary);
    box-shadow: inset 0 0 0 1px var(--separator);
    font-weight: 600;
  }

  .scroll {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-height: 0;
    overflow: auto;
    padding: 0 10px 16px;
  }

  /* Section headers: starred files and each folder. */
  .group {
    display: flex;
    align-items: center;
    gap: 5px;
    width: 100%;
    height: 28px;
    padding: 0 6px;
    border: none;
    border-radius: 6px;
    font-size: 11.5px;
    font-weight: 700;
    letter-spacing: 0.03em;
    text-align: left;
    color: var(--text-secondary);
    background: transparent;
    cursor: default;
  }

  button.group:hover {
    background: var(--bg-hover);
  }

  .group-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    text-transform: uppercase;
  }

  .badge {
    flex: none;
    min-width: 18px;
    padding: 0 5px;
    border-radius: 9px;
    font-size: 10.5px;
    font-weight: 600;
    line-height: 16px;
    text-align: center;
    color: var(--text-secondary);
    background: var(--bg-active);
  }

  .reading-status {
    display: grid;
    flex: none;
    place-items: center;
    width: 16px;
    height: 16px;
  }

  /* File actions get their own row, so the folder name keeps its full width. */
  .tree-tools {
    display: flex;
    flex: none;
    justify-content: space-between;
    align-items: center;
    gap: 2px;
    margin: 2px 10px 7px;
    padding: 2px 0 7px;
    border-bottom: 1px solid var(--separator);
  }

  .tool-cluster { display: flex; gap: 2px; }

  .tool-rule {
    flex: none;
    height: 14px;
    width: 1px;
    background: var(--separator);
  }

  .tree-tools .mini {
    width: 28px;
    height: 26px;
  }

  .kind.star,
  .starred {
    color: var(--star);
  }

  .starred {
    display: grid;
    flex: none;
  }

  .star-row {
    width: 100%;
    padding-left: 28px;
    border: none;
    text-align: left;
    background: transparent;
  }

  .row.active,
  .row:hover,
  .star-row:hover {
    background: var(--bg-hover);
  }

  .mini {
    display: grid;
    place-items: center;
    width: 22px;
    height: 22px;
    padding: 0;
    border: none;
    border-radius: 5px;
    color: var(--text-secondary);
    background: transparent;
  }

  .mini:hover {
    background: var(--bg-hover);
  }

  /* Fills the rest, so its empty space takes drops and right-clicks for the folder itself. */
  .tree {
    flex: 1 0 auto;
    border-radius: 6px;
    outline: none;
  }

  .row {
    display: flex;
    align-items: center;
    gap: 5px;
    position: relative;
    height: 26px;
    padding-right: 8px;
    border-radius: 6px;
    color: var(--text-primary);
    cursor: default;
  }

  .tree .row {
    padding-left: calc(12px + var(--tree-indent));
  }

  .row-label {
    display: contents;
  }

  .row.selected {
    background: var(--bg-selected-muted);
  }

  /* A narrow ink mark identifies the open file even when focus is elsewhere. */
  .row.active::before {
    content: '';
    position: absolute;
    inset: 5px auto 5px 2px;
    width: 2px;
    border-radius: 2px;
    background: var(--text-accent);
    pointer-events: none;
  }
  .row.active .name { font-weight: 600; }
  .file-ext { font-weight: 400; }
  .row:not(.selected) .file-ext { color: var(--text-secondary); }
  .tree.focused .row.active.selected::before { background: currentColor; }
  @media (forced-colors: active) {
    .row.active::before { background: Highlight; forced-color-adjust: none; }
    .tree.focused .row.active.selected::before { background: HighlightText; }
  }

  /* Focused keyboard selection retains the theme's contrast-protected colors. */
  .tree.focused .row.selected {
    color: var(--sidebar-active-text);
    background: var(--sidebar-active);
  }

  .tree.focused .row.selected .chevron {
    color: var(--sidebar-active-text);
  }

  .chevron {
    display: grid;
    place-items: center;
    width: 13px;
    color: var(--text-tertiary);
    transition: transform var(--duration-medium) var(--ease);
  }

  .chevron.open {
    transform: rotate(90deg);
  }

  .chevron.hidden {
    visibility: hidden;
  }

  .kind {
    display: grid;
    flex: none;
    place-items: center;
    width: 22px;
    color: var(--text-secondary);
  }

  .name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    font-size: 13px;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .hint {
    margin: 10px 8px;
    color: var(--text-tertiary);
  }

  .empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
    padding: 48px 20px;
    text-align: center;
    color: var(--text-tertiary);
  }

  .empty-mark {
    width: 42px; height: 42px; display: grid; place-items: center;
    border: 1px solid var(--paper-control-edge); border-radius: 12px; background: var(--paper-control);
  }

  .empty strong { color: var(--text-primary); font-weight: 600; }

  .empty p {
    margin: 0 0 4px;
    line-height: 1.5;
  }

  .footer {
    display: flex;
    align-items: center;
    gap: 4px;
    flex: none;
    margin: 0 8px 6px;
    padding-top: 4px;
    border-top: 1px solid var(--separator);
  }

  .switcher {
    display: flex;
    align-items: center;
    gap: 8px;
    flex: 1;
    min-width: 0;
    min-height: 40px;
    padding: 3px 8px;
    border: none;
    border-radius: var(--radius-md);
    font-size: 12px;
    font-weight: 600;
    letter-spacing: 0.02em;
    text-align: left;
    color: var(--text-secondary);
    background: transparent;
  }

  .switcher:hover {
    color: var(--text-primary);
    background: var(--bg-hover);
    border-radius: 6px;
  }

  .sidebar button:not(.resizer):focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: -2px;
  }

  .switcher-mark { flex: none; display: grid; place-items: center; }
  .switcher-text { display: grid; gap: 1px; min-width: 0; flex: 1; }
  .switcher-caption { color: var(--text-secondary); font-size: 10px; font-weight: 500; }
  .switcher-name {
    color: var(--text-primary);
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .resizer {
    position: absolute;
    top: 0;
    right: -3px;
    bottom: 0;
    width: 6px;
    z-index: 2;
    padding: 0;
    border: none;
    background: transparent;
    cursor: col-resize;
    outline: none;
  }

  .resizer:focus-visible {
    background: var(--focus-ring);
  }

  /* Folder a file drag would copy into (see DropOverlay). */
  .tree.drop-target,
  .row.drop-target {
    background: var(--accent-soft);
    box-shadow: inset 0 0 0 1.5px var(--accent);
  }

  /* The row being dragged. */
  .row.dragging {
    opacity: 0.45;
  }
</style>
