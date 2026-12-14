<script lang="ts">
  import appIcon from '../assets/app-icon.png'
  import { basename, samePath } from '../lib/paths'
  import { shortcutHint } from '../lib/shortcut-hints'
  import { openFolder } from '../state/actions'
  import { runCommandById } from '../state/commands'
  import { workspace } from '../state/workspace.svelte'
  import Icon, { type IconName } from './Icon.svelte'
  import TreeGlyph from './TreeGlyph.svelte'
  import type { FileMark } from '../lib/tree-glyph'

  const TILES: { id: string; title: string; detail: string; mark: FileMark | 'folder' }[] = [
    { id: 'file.new', title: '新建笔记', detail: '空白的 Markdown 文档', mark: 'markdown' },
    { id: 'file.open', title: '打开文件', detail: 'Markdown、文本或 PDF', mark: 'file' },
    { id: 'file.openFolder', title: '打开文件夹', detail: '在侧栏浏览整个笔记库', mark: 'folder' }
  ]

  const SHORTCUTS: { id: string; title: string; icon: IconName }[] = [
    { id: 'file.fromTemplate', title: '从模板新建笔记…', icon: 'book' },
    { id: 'workspace.quickOpen', title: '快速打开', icon: 'search' },
    { id: 'view.palette', title: '命令面板', icon: 'command' },
    { id: 'app.settings', title: '设置', icon: 'gear' }
  ]

  const greeting = (() => {
    const hour = new Date().getHours()
    if (hour < 5) return '夜深了'
    if (hour < 11) return '早上好'
    if (hour < 13) return '中午好'
    if (hour < 18) return '下午好'
    return '晚上好'
  })()

  const lastFolder = $derived(workspace.lastOpened ?? workspace.recent.at(-1))
  const recent = $derived(workspace.recent.filter((path) => !samePath(path, lastFolder)).reverse().slice(0, 3))
</script>

<section class="welcome">
  <div class="inner">
    <header class="masthead">
      <img class="icon" src={appIcon} alt="" width="44" height="44" draggable="false" />
      <span>xxpang <i>/</i> 写作台</span>
    </header>
    <h1>{greeting}，写点什么吧</h1>
    <p class="tagline">从一篇新笔记开始，或打开已有文档继续写作。</p>

    <div class="tiles">
      {#each TILES as tile (tile.id)}
        {@const keys = shortcutHint(tile.id)}
        <button class="tile" class:primary={tile.id === 'file.new'} onclick={() => runCommandById(tile.id)}>
          <span class="tile-head">
            <span class="tile-icon"><TreeGlyph mark={tile.mark} /></span>
            {#if keys}<kbd>{keys}</kbd>{/if}
          </span>
          <span class="tile-text">
            <span class="tile-title">{tile.title}</span>
            <span class="tile-detail">{tile.detail}</span>
          </span>
          <span class="action-arrow"><Icon name="chevron" size={14} /></span>
        </button>
      {/each}
    </div>

    {#if lastFolder}
      <button class="continue-workspace" title={lastFolder} onclick={() => void openFolder(lastFolder)}>
        <span class="tile-icon"><TreeGlyph mark="folder" open /></span>
        <span class="continue-text">
          <span class="continue-label">继续上次的文件夹</span>
          <span class="continue-name">{basename(lastFolder)}</span>
        </span>
        <Icon name="chevron" size={15} />
      </button>
    {/if}

    {#if recent.length}
      <div class="recent">
        <div class="recent-title">最近的文件夹</div>
        {#each recent as path (path)}
          <button class="recent-row" title={path} onclick={() => void openFolder(path)}>
            <TreeGlyph mark="folder" />
            <span class="recent-name">{basename(path)}</span>
            <span class="recent-path">{path}</span>
          </button>
        {/each}
      </div>
    {/if}
    <div class="shortcuts">
      {#each SHORTCUTS as action (action.id)}
        {@const keys = shortcutHint(action.id)}
        <button class="shortcut" onclick={() => runCommandById(action.id)}>
          <Icon name={action.icon} size={15} />
          {action.title}
          {#if keys}<kbd>{keys}</kbd>{/if}
        </button>
      {/each}
    </div>

  </div>
</section>

<style>
  .welcome {
    position: absolute; inset: 0;
    container: welcome / inline-size;
    display: flex; overflow: auto; background: var(--bg-primary);
    user-select: none;
  }
  .inner {
    width: min(760px, calc(100% - 48px)); min-width: 0;
    margin: auto; padding-block: clamp(20px, 5vh, 60px);
  }
  .masthead { display: flex; align-items: center; gap: 10px; font-weight: 600; color: var(--text-secondary); }
  .masthead i { margin-inline: 4px; color: var(--text-tertiary); font-style: normal; font-weight: 400; }
  .icon { width: 36px; height: 36px; border-radius: 9px; }
  h1 { margin: 22px 0 6px; color: var(--text-bright); font-size: clamp(24px, 4.5cqw, 38px); line-height: 1.3; letter-spacing: -.025em; text-wrap: balance; }
  .tagline { margin: 0 0 25px; color: var(--text-secondary); line-height: 1.6; }
  .tiles { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
  .tile, .continue-workspace {
    min-width: 0; border: 1px solid var(--separator); border-radius: 11px;
    background: var(--paper-control);
    text-align: left; color: var(--text-primary);
    transition: background-color var(--duration-fast) var(--ease), border-color var(--duration-fast) var(--ease);
  }
  .tile { position: relative; display: grid; align-content: start; gap: 17px; padding: 13px; }
  .tile-text { padding-inline-end: 14px; }
  .action-arrow { position: absolute; inset: auto 12px 15px auto; color: var(--text-secondary); }
  .tile:hover .action-arrow, .tile:focus-visible .action-arrow { color: var(--text-accent); }

  .tile.primary { background: color-mix(in srgb, var(--accent) 6%, var(--bg-elevated)); border-color: color-mix(in srgb, var(--accent) 34%, var(--separator)); }
  .tile:hover, .continue-workspace:hover { background: var(--bg-hover); border-color: color-mix(in srgb, var(--accent) 45%, var(--separator)); }
  .tile-head, .continue-workspace, .shortcut, .recent-row { display: flex; align-items: center; gap: 10px; }
  .tile-head { justify-content: space-between; }
  .tile-icon { flex: none; display: grid; place-items: center; width: 34px; height: 34px; border-radius: 9px; color: var(--text-accent); background: var(--paper-well); border: 1px solid var(--paper-control-edge); }
  .tile-text, .continue-text { display: grid; min-width: 0; gap: 4px; }
  .tile-title, .continue-name { font-weight: 600; font-size: 15px; }
  .tile-detail, .continue-label, .recent-title { font-size: 12px; line-height: 1.45; color: var(--text-secondary); }
  kbd {
    flex: none; padding: 1px 5px; border: 1px solid var(--paper-control-edge);
    border-radius: 5px; background: var(--paper-control);
    color: var(--text-secondary); font: inherit; font-size: 10.5px;
  }
  .continue-workspace { width: 100%; margin-top: 12px; padding: 10px 14px; }
  .continue-text { flex: 1; }
  .continue-name, .recent-name, .recent-path { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .recent { margin-top: 20px; }
  .recent-title { margin: 0 8px 4px; font-weight: 600; }
  .recent-row, .shortcut { min-width: 0; border: 0; border-radius: 6px; color: var(--text-secondary); background: transparent; }
  .recent-row:hover, .shortcut:hover { background: var(--bg-hover); color: var(--text-primary); }
  .recent-row { width: 100%; padding: 8px; text-align: left; }
  .recent-row :global(svg) { flex: none; }
  .recent-name { max-width: 64%; color: var(--text-primary); }
  .recent-path { flex: 1; font-size: 12px; }
  .shortcuts { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 20px; padding-top: 9px; border-top: 1px solid var(--separator); }
  .shortcut { min-height: 30px; padding-inline: 8px; gap: 6px; }
  .welcome button:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
  @container welcome (max-width: 600px) {
    .inner { width: calc(100% - 28px); }
    .tiles { grid-template-columns: 1fr; gap: 7px; }
    .tile { display: flex; align-items: center; gap: 10px; padding: 9px 12px; }
    .tile-head { display: contents; }
    .tile-head kbd { order: 2; }
    .tile-text { flex: 1; gap: 0; padding-inline-end: 0; }
    .action-arrow { display: none; }
    h1 { margin-top: 12px; }
    .tagline { margin-bottom: 15px; }
  }
  /* Minimum window at enlarged UI scale: keep all four entry points visible
     above the fold, while leaving recent folders and shortcuts scrollable. */
  @media (max-height: 510px) {
    @container welcome (max-width: 600px) {
      .inner { padding-block: 10px; }
      .icon { width: 25px; height: 25px; }
      h1 { margin: 6px 0 2px; font-size: 23px; }
      .tagline { margin-bottom: 8px; font-size: 12px; }
      .tile { padding-block: 6px; }
      .tile-detail { font-size: 11px; }
      .continue-workspace { margin-top: 7px; padding-block: 6px; }
    }
  }
  @container welcome (max-width: 275px) {
    kbd { display: none; }
    .inner { width: calc(100% - 16px); }
  }
</style>
