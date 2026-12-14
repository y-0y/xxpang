<script lang="ts">
  import { tick } from 'svelte'
  import { groupNotes, type NoteSummary } from '../../../shared/notes'
  import { call } from '../lib/api'
  import { keyWidth, startPanelResize } from '../lib/panel-resize'
  import { tooltip } from '../lib/tooltip'
  import { app } from '../state/app.svelte'
  import { notes } from '../state/notes.svelte'
  import { tabs } from '../state/tabs.svelte'
  import { ui } from '../state/ui.svelte'
  import Icon from './Icon.svelte'
  import TitleControls from './TitleControls.svelte'

  // The note in front is always in sight, also when it was opened elsewhere
  // (a tab, Go to File) or the list was just shown.
  let panel: HTMLElement | undefined = $state()
  let searchInput: HTMLInputElement | undefined = $state()
  $effect(() => {
    const path = notes.activePath
    void notes.list
    if (!path || !panel) return
    void tick().then(() => panel?.querySelector<HTMLElement>('.note.selected')?.scrollIntoView({ block: 'nearest' }))
  })

  /*
   * The sidebar in Notes mode, after the note list of Notes on the Mac:
   * search on top, pinned notes first, then Today / Yesterday / Previous 7
   * days / Previous 30 days / months; each row shows the title, then the
   * date and the first words. The selected note uses a soft theme tint.
   */
  const LIMITS = { min: 180, max: 520 }

  const groups = $derived(groupNotes(notes.shown, Date.now(), notes.query))
  const count = $derived(notes.list.length)
  const tabStop = $derived.by(() => {
    const shown = groups.flatMap((group) => group.notes)
    return shown.find((note) => notes.isActive(note.path))?.path ?? shown[0]?.path
  })

  function navigateNotes(event: KeyboardEvent) {
    if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    const rows = [...(panel?.querySelectorAll<HTMLButtonElement>('.note') ?? [])]
    const index = rows.indexOf(event.currentTarget as HTMLButtonElement)
    if (index < 0) return
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? rows.length - 1
      : Math.max(0, Math.min(rows.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1)))
    event.preventDefault()
    event.stopPropagation()
    rows[next]?.focus()
  }

  $effect(() => {
    void notes.refresh()
  })

  // A note saved (dirty -> clean) or closed: read the list again for its new time.
  let lastKey = ''
  $effect(() => {
    const key = tabs.list
      .filter((t) => tabs.isNote(t.path))
      .map((t) => `${t.path}:${t.dirty}`)
      .join('|')
    if (key === lastKey) return
    const first = lastKey === ''
    lastKey = key
    if (!first) void notes.refresh()
  })

  const pad = (n: number) => String(n).padStart(2, '0')
  /** Time for today's notes, a weekday this week, the date otherwise. */
  function when(ms: number): string {
    const d = new Date(ms)
    const now = new Date()
    if (d.toDateString() === now.toDateString()) return `${pad(d.getHours())}:${pad(d.getMinutes())}`
    if (now.getTime() - ms < 7 * 86_400_000) return ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'][d.getDay()]
    return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`
  }

  function onContext(event: MouseEvent, note: NoteSummary) {
    event.preventDefault()
    ui.showMenu(event.clientX, event.clientY, notes.menu(note))
  }

  function onResizeKey(event: KeyboardEvent) {
    const width = keyWidth(app.sidebarWidth, event.key, event.shiftKey, 'right', LIMITS)
    if (width === null) return
    app.sidebarWidth = width
    event.preventDefault()
  }
</script>

<aside class="notes-panel" style:width="{app.sidebarWidth}px" style:max-width="{app.sidebarMaxWidth}px" aria-label="备忘录" bind:this={panel}>
  <div class="titlebar">
    {#if app.isMac}<TitleControls />{/if}
  </div>

  <div class="notes-surface">
    <header>
      <div class="heading">
        <span class="heading-mark"><Icon name="compose" size={16} /></span>
        <span class="name">备忘录</span>
        <span class="count">{count} 条</span>
      </div>
      <button class="new" aria-label="新建备忘录" use:tooltip={{ text: '新建备忘录' }} onclick={() => notes.create()}>
        <Icon name="compose" size={18} />
      </button>
    </header>

    <div class="search paper-field" role="search" aria-label="筛选备忘录">
      <Icon name="search" size={14} />
      <input bind:this={searchInput} aria-label="搜索备忘录" bind:value={notes.query} placeholder="搜索备忘录" spellcheck="false" />
      {#if notes.query}
        <button class="clear" aria-label="清除搜索" onclick={() => { notes.query = ''; searchInput?.focus() }}><Icon name="x" size={12} /></button>
      {/if}
    </div>

    <div class="list" role="listbox" aria-label="备忘录列表">
      {#each groups as group (group.label)}
        <div class="note-group" data-period={group.label} role="group" aria-label={group.label}>
          <div class="group" aria-hidden="true">
            {#if group.label === '置顶'}<Icon name="pin" size={12} />{/if}
            {group.label}
          </div>
          {#each group.notes as note (note.path)}
            {@const selected = notes.isActive(note.path)}
            <button
              class="note"
              class:selected
              role="option"
              aria-selected={selected}
              tabindex={note.path === tabStop ? 0 : -1}
              onkeydown={navigateNotes}
              data-path={note.path}
              onclick={() => notes.open(note.path)}
              oncontextmenu={(event) => onContext(event, note)}
            >
              <span class="title">{note.title}</span>
              <span class="meta">
                <span class="date">{when(note.mtimeMs)}</span>
                <span class="preview">{note.preview || '无附加文本'}</span>
              </span>
            </button>
          {/each}
        </div>
      {:else}
        <div class="empty">
          {#if notes.query}
            没有找到“{notes.query}”
          {:else if notes.loaded}
            <p>还没有备忘录</p>
            <button class="btn" onclick={() => notes.create()}>新建备忘录</button>
          {/if}
        </div>
      {/each}
    </div>

    <div class="footer">
      <button
        class="folder"
        aria-label="打开备忘录文件夹"
        use:tooltip={{ text: app.notesDir ?? '' }}
        onclick={() => app.notesDir && call('shell:reveal', app.notesDir)}
      >
        <Icon name="folder" size={14} />
        <span>打开文件夹</span>
      </button>
      <button class="back" onclick={() => (app.sidebarView = 'files')}><Icon name="chevron-left" size={12} />返回文件</button>
    </div>
  </div>

  <button
    class="resizer"
    aria-label="调整侧边栏宽度（方向键）"
    onpointerdown={(event) => startPanelResize(event, app.sidebarWidth, 'right', LIMITS, (width) => (app.sidebarWidth = width))}
    onkeydown={onResizeKey}
  ></button>
</aside>

<style>
  .notes-panel {
    position: relative;
    display: flex;
    flex-direction: column;
    flex: none;
    min-height: 0;
    user-select: none;
  }

  .titlebar {
    flex: none;
    height: var(--titlebar-height);
    background: var(--bg-sidebar);
    border-right: 1px solid var(--separator);
    -webkit-app-region: drag;
  }

  .notes-surface {
    --notes-gutter: 10px;
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
    overflow: hidden;
    background: var(--bg-sidebar);
    border-right: 1px solid var(--separator);
  }

  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    flex: none;
    padding: 8px var(--notes-gutter);
  }

  .heading {
    display: flex;
    align-items: center;
    min-width: 0;
    gap: 7px;
  }

  .heading-mark {
    flex: none; display: grid; place-items: center; width: 25px; height: 25px;
    border: 1px solid var(--paper-control-edge); border-radius: 7px;
    color: var(--text-accent); background: var(--paper-control);
  }

  .name {
    font-size: 16px;
    font-weight: 650;
    color: var(--text-primary);
  }

  .count {
    padding: 1px 6px; border-radius: 6px; background: var(--bg-hover);
    font-variant-numeric: tabular-nums;
    font-size: 11px;
    color: var(--text-secondary);
    white-space: nowrap;
  }

  .new {
    display: grid;
    place-items: center;
    flex: none;
    width: 30px;
    height: 30px;
    padding: 0;
    border: none;
    border-radius: 7px;
    color: var(--text-secondary);
    background: var(--paper-control);
    box-shadow: inset 0 0 0 1px var(--paper-control-edge);
  }

  .new:hover {
    color: var(--text-primary);
    background: var(--bg-hover);
  }

  .search {
    display: flex;
    align-items: center;
    gap: 6px;
    flex: none;
    height: 32px;
    margin: 0 var(--notes-gutter) 6px;
    padding: 0 8px;
    color: var(--text-secondary);
  }

  .search input {
    flex: 1;
    min-width: 0;
    border: none;
    outline: none;
    font: inherit;
    font-size: 13px;
    color: var(--text-primary);
    background: transparent;
  }

  .search input::placeholder {
    color: var(--text-secondary);
  }

  .clear {
    display: grid;
    place-items: center;
    width: 22px; height: 22px; margin-right: -3px; padding: 0;
    border: none; border-radius: 50%;
    color: inherit;
    background: transparent;
  }

  .clear:hover { background: var(--bg-hover); color: var(--text-primary); }

  .list {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 0 var(--notes-gutter) 8px;
  }

  .group {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 10px 8px 5px;
    font-size: 12px;
    font-weight: 600;
    color: var(--text-secondary);
  }

  .note {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 2px;
    width: 100%;
    padding: 8px 10px;
    border: none;
    border-radius: 8px;
    text-align: left;
    color: var(--text-primary);
    background: transparent;
    cursor: default;
  }

  /* A hairline between rows, hidden next to the selected one. */
  .note + .note::before {
    content: '';
    position: absolute;
    top: 0;
    left: 10px;
    right: 10px;
    border-top: 1px solid var(--separator);
  }

  .note.selected::before,
  .note.selected + .note::before {
    display: none;
  }

  .note:hover {
    background: var(--bg-hover);
  }

  :global(:root:not([data-look="retro"])) .note.selected::after {
    position: absolute; inset: 6px auto 6px 2px; width: 2px;
    content: ''; border-radius: 2px; background: var(--text-accent); pointer-events: none;
  }

  .note.selected {
    background: var(--accent-soft);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent) 22%, transparent);
  }

  .title,
  .preview {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .title {
    font-size: 13.5px;
    font-weight: 600;
  }

  .meta {
    display: flex;
    gap: 8px;
    min-width: 0;
    font-size: 12px;
  }

  .date {
    flex: none;
    color: var(--text-primary);
  }

  .preview {
    color: var(--text-secondary);
  }

  .note.selected .preview {
    color: var(--text-primary);
  }

  .empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
    padding: 40px 12px;
    font-size: 13px;
    color: var(--text-tertiary);
    text-align: center;
  }

  .empty p {
    margin: 0;
  }

  .btn {
    padding: 5px 12px;
    border: none;
    border-radius: 7px;
    font-size: 13px;
    color: var(--text-on-accent);
    background: var(--accent);
  }

  .footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 2px;
    flex: none;
    margin: 0 var(--notes-gutter);
    padding: 4px 0;
    border-top: 1px solid var(--separator);
  }

  .folder,
  .back {
    display: flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
    height: 28px;
    padding: 0 4px;
    border: none;
    border-radius: 6px;
    font-size: 12px;
    color: var(--text-secondary);
    background: transparent;
    white-space: nowrap;
  }

  .folder :global(svg),
  .back {
    flex: none;
  }

  .folder span {
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .folder:hover,
  .back:hover {
    color: var(--text-primary);
    background: var(--bg-hover);
  }

  .notes-panel button:not(.resizer):focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: -2px;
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
</style>
