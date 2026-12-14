<script lang="ts">
  import { onMount, tick, untrack } from 'svelte'
  import { folderIconColor, folderIconDesign, ICON_GROUPS, ICON_INFO, matchFolderIcons, PLAIN_FOLDER, type FolderGlyph } from '../../../shared/folder-icons'
  import { basename } from '../lib/paths'
  import { app } from '../state/app.svelte'
  import { ui } from '../state/ui.svelte'
  import { workspace } from '../state/workspace.svelte'
  import Icon from './Icon.svelte'
  import TreeGlyph from './TreeGlyph.svelte'

  let { path }: { path: string } = $props()
  const current = $derived(folderIconDesign(workspace.folderIcon(path))?.id ?? PLAIN_FOLDER)
  type Choice = FolderGlyph | typeof PLAIN_FOLDER
  const label = (id: Choice) => id === PLAIN_FOLDER ? '普通文件夹' : ICON_INFO[id][0]
  let draft = $state<Choice>(untrack(() => current))
  let query = $state('')
  let group = $state<'全部' | typeof ICON_GROUPS[number]>('全部')
  let matches = $derived(matchFolderIcons(query, group === '全部' ? undefined : group))
  let dialog: HTMLDialogElement
  let search: HTMLInputElement
  let grid: HTMLDivElement

  function close() {
    dialog.close()
    ui.folderIconTarget = null
    void tick().then(() => document.querySelector<HTMLElement>('.tree[role="tree"]')?.focus({ preventScroll: true }))
  }

  function apply() {
    // The folder could have been removed externally while the sheet was open.
    if (workspace.rows.some((r) => r.entry.kind === 'dir' && r.entry.path === path)) workspace.setFolderIcon(path, draft)
    else ui.toast('文件夹已移动或不存在，未更改图标。', 'warning')
    close()
  }

  function keys(event: KeyboardEvent) {
    // Editing keys inside the modal must never trigger app-wide shortcuts.
    event.stopPropagation()
    if (event.isComposing) return
    const from = event.target
    if (!(from instanceof HTMLButtonElement) || !grid?.contains(from)) {
      if (from === search && event.key === 'ArrowDown') {
        event.preventDefault()
        grid?.querySelector('button')?.focus()
      }
      return
    }
    const cells = Array.from(grid.querySelectorAll('button'))
    const index = cells.indexOf(from)
    const columns = getComputedStyle(grid).gridTemplateColumns.split(' ').length
    const move: Record<string, number> = { ArrowLeft: index - 1, ArrowRight: index + 1,
      ArrowUp: index - columns, ArrowDown: index + columns, Home: 0, End: cells.length - 1 }
    if (Object.hasOwn(move, event.key)) {
      event.preventDefault()
      cells[Math.max(0, Math.min(cells.length - 1, move[event.key]))]?.focus()
    }
  }

  onMount(() => { dialog.showModal(); search.focus() })
</script>

<dialog bind:this={dialog} class="icon-picker" aria-labelledby="folder-icon-title"
  onkeydown={keys} oncancel={(e) => { e.preventDefault(); close() }}
  onpointerdown={(e) => {
    const box = dialog.getBoundingClientRect()
    if (e.target === dialog && (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom)) close()
  }}>
  <header>
    <span class="preview">
      <TreeGlyph mark="folder" size={35} emblem={draft === PLAIN_FOLDER ? undefined : draft}
        pigment={draft === PLAIN_FOLDER ? undefined : folderIconColor(folderIconDesign(draft)!, app.theme.dark)} />
    </span>
    <div class="heading"><h2 id="folder-icon-title">选择文件夹图标</h2><p title={path}>{basename(path)}</p></div>
    <button class="close" aria-label="关闭" onclick={close}><Icon name="x" size={16}/></button>
  </header>
  <label class="search"><Icon name="search" size={16}/><input bind:this={search} bind:value={query} aria-label="搜索文件夹图标" placeholder="搜索图标，如「书本」或 book" spellcheck="false" /></label>
  <div class="groups" role="group" aria-label="图标类别">
    {#each ['全部', ...ICON_GROUPS] as category}
      <button aria-pressed={category === group} onclick={() => group = category as typeof group}>{category}</button>
    {/each}
  </div>
  <div class="body">
    <div bind:this={grid} class="choices" role="group" aria-label="可选图标">
      {#each matches as design (design.id)}
        <button data-choice={design.id} aria-pressed={draft === design.id}
          aria-label={label(design.id) + (current === design.id ? '，当前图标' : '')}
          onclick={() => draft = design.id}>
          <TreeGlyph mark="folder" size={30} emblem={design.id} pigment={folderIconColor(design, app.theme.dark)} />
          <span>{label(design.id)}</span>
          {#if draft === design.id}<i aria-hidden="true"><Icon name="check" size={11}/></i>{/if}
        </button>
      {/each}
    </div>
    {#if !matches.length}
      <p class="empty">没有匹配的图标。<button onclick={() => { group = '全部'; query = ''; search.focus() }}>清除筛选</button></p>
    {/if}
  </div>
  <div class="details" aria-live="polite">
    <span>当前：{label(current)}</span>{#if draft !== current}<span>预览：{label(draft)}</span>{/if}
  </div>
  {#if !app.settings.folderIcons}<small>侧栏已关闭彩色文件夹图标；开启后会显示你的选择。</small>{/if}
  <footer>
    <button class="plain" data-action="random" onclick={() => { draft = workspace.suggestFolderIcon(path, draft); query = ''; group = '全部' }}>随机试试</button>
    <button class="plain" data-action="default" onclick={() => draft = PLAIN_FOLDER}>恢复默认</button>
    <span class="spacer"></span>
    <button data-action="cancel" onclick={close}>取消</button>
    <button class="apply" data-action="apply" disabled={draft === current} onclick={apply}>应用</button>
  </footer>
</dialog>

<style>
  .icon-picker { box-sizing:border-box; width:min(434px,calc(100vw - 24px)); max-height:calc(100dvh - 24px); overflow-y:auto; margin:auto; padding:18px;
    border:1px solid var(--border-control); border-radius:16px; background:var(--bg-elevated); color:var(--text-primary); box-shadow:var(--shadow-popover);
    -webkit-app-region:no-drag; }
  .icon-picker[open] { display:flex; flex-direction:column; gap:11px; }
  .icon-picker::backdrop { background:var(--overlay); }
  header,footer,.search,.details,.groups { display:flex; align-items:center; gap:8px; }
  .heading { min-width:0; flex:1; }
  h2,p { margin:0; }
  h2 { font-size:16px; color:var(--text-bright); }
  .heading p { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--text-secondary); font-size:12px; margin-top:3px; }
  .preview { display:grid; place-items:center; flex:none; width:38px; height:40px; }
  button { color:inherit; font:inherit; border:1px solid transparent; border-radius:7px; background:transparent; }
  button:hover:not(:disabled) { background:var(--bg-hover); }
  button:focus-visible,.search:focus-within { outline:2px solid var(--accent); outline-offset:1px; }
  .close { display:grid; place-items:center; width:30px; height:30px; }
  .search { border:1px solid var(--border-control); border-radius:8px; padding:7px 10px; color:var(--text-secondary); }
  input { appearance:none; width:100%; padding:0; border:0; outline:0; color:var(--text-primary); background:transparent; font:inherit; }
  .groups { flex-wrap:wrap; gap:3px; }
  .groups button { padding:4px 7px; color:var(--text-secondary); font-size:12px; }
  .groups [aria-pressed=true] { background:var(--bg-active); color:var(--text-primary); font-weight:600; }
  .body { overflow-y:auto; min-height:60px; padding:3px; margin:-3px; }
  .choices { display:grid; grid-template-columns:repeat(5,minmax(0,1fr)); gap:5px; }
  .choices button { position:relative; display:grid; justify-items:center; align-content:center; gap:4px; font-size:12px; min-height:64px; border-radius:10px; }
  .choices button[aria-pressed=true] { border-color:var(--accent); background:var(--bg-active); }
  .choices i { position:absolute; right:4px; top:3px; color:var(--accent); }
  @media (max-width: 360px) {
    .choices { grid-template-columns:repeat(4,minmax(0,1fr)); }
  }
  @media (max-height: 530px) {
    .icon-picker[open] { padding:12px; gap:7px; }
    .choices button { min-height:55px; gap:1px; }
  }
  .empty { text-align:center; padding:15px 6px; color:var(--text-secondary); }
  .empty button { text-decoration:underline; }
  .details,small { font-size:12px; color:var(--text-secondary); flex-wrap:wrap; }
  footer { flex-wrap:wrap; gap:4px; padding-top:10px; border-top:1px solid var(--border-subtle); }
  footer button { padding:5px 10px; font-size:12px; }
  .plain { color:var(--text-secondary); }
  .spacer { flex:1; }
  footer .apply { color:var(--text-on-accent); background:var(--accent); }
  footer .apply:hover:not(:disabled) { background:var(--accent); filter:brightness(1.06); }
  footer .apply:disabled { opacity:.48; }
</style>
