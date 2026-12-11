<script lang="ts">
  import appIcon from '../assets/app-icon.png'
  import { basename, samePath } from '../lib/paths'
  import { shortcutHint } from '../lib/shortcut-hints'
  import { openFolder } from '../state/actions'
  import { runCommandById } from '../state/commands'
  import { workspace } from '../state/workspace.svelte'
  import Icon, { type IconName } from './Icon.svelte'

  const TILES: { id: string; title: string; detail: string; icon: IconName }[] = [
    { id: 'file.new', title: '新建笔记', detail: '空白的 Markdown 文档', icon: 'file-plus' },
    { id: 'file.open', title: '打开文件', detail: 'Markdown、文本或 PDF', icon: 'file' },
    { id: 'file.openFolder', title: '打开文件夹', detail: '在侧栏浏览整个笔记库', icon: 'folder' }
  ]

  const SHORTCUTS: { id: string; title: string; icon: IconName }[] = [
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
    <div class="hero">
      <span class="halo"></span>
      <img class="icon" src={appIcon} alt="" width="104" height="104" draggable="false" />
    </div>
    <h1>{greeting}，写点什么吧</h1>
    <p class="tagline">xxpang · 安静的本地 Markdown 笔记</p>

    <div class="tiles">
      {#each TILES as tile (tile.id)}
        {@const keys = shortcutHint(tile.id)}
        <button class="tile" class:primary={tile.id === 'file.new'} onclick={() => runCommandById(tile.id)}>
          <span class="tile-head">
            <span class="tile-icon"><Icon name={tile.icon} size={20} /></span>
            {#if keys}<kbd>{keys}</kbd>{/if}
          </span>
          <span class="tile-text">
            <span class="tile-title">{tile.title}</span>
            <span class="tile-detail">{tile.detail}</span>
          </span>
        </button>
      {/each}
    </div>

    {#if lastFolder}
      <button class="continue-workspace" title={lastFolder} onclick={() => void openFolder(lastFolder)}>
        <span class="tile-icon"><Icon name="folder" size={18} /></span>
        <span class="continue-text">
          <span class="continue-label">继续上次的文件夹</span>
          <span class="continue-name">{basename(lastFolder)}</span>
        </span>
        <Icon name="chevron" size={15} />
      </button>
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

    {#if recent.length}
      <div class="recent">
        <div class="recent-title">最近的文件夹</div>
        {#each recent as path (path)}
          <button class="recent-row" title={path} onclick={() => void openFolder(path)}>
            <Icon name="folder" size={18} />
            <span class="recent-name">{basename(path)}</span>
            <span class="recent-path">{path}</span>
          </button>
        {/each}
      </div>
    {/if}
  </div>
</section>

<style>
  .welcome {
    position: absolute;
    inset: 0;
    container: welcome / inline-size;
    display: flex;
    overflow-y: auto;
    background: var(--bg-primary);
    user-select: none;
  }

  .inner {
    display: flex;
    flex-direction: column;
    align-items: center;
    flex: none;
    width: min(780px, calc(100% - 36px));
    margin: auto;
    padding: 40px 0;
  }

  .hero {
    position: relative;
    display: grid;
    place-items: center;
    width: 160px;
    height: 160px;
  }

  /* A soft accent halo behind the app icon. */
  .halo {
    position: absolute;
    inset: 0;
    border-radius: 50%;
    background: radial-gradient(circle, color-mix(in srgb, var(--accent) 26%, transparent) 0%, transparent 68%);
  }

  .icon {
    position: relative;
    border-radius: 24px;
    box-shadow:
      0 10px 24px -8px color-mix(in srgb, var(--accent) 55%, rgba(0, 0, 0, 0.4)),
      0 0 0 1px rgba(255, 255, 255, 0.4);
  }

  h1 {
    margin: 8px 0 0;
    font-size: 30px;
    font-weight: 700;
    letter-spacing: 0.01em;
    text-align: center;
    text-wrap: balance;
    color: var(--text-bright);
  }

  .tagline {
    margin: 8px 0 34px;
    font-size: 15px;
    text-align: center;
    color: var(--text-tertiary);
  }

  .tiles {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 12px;
    width: 100%;
  }

  .tile {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 12px;
    min-width: 0;
    padding: 16px;
    border: none;
    border-radius: 14px;
    text-align: left;
    background: color-mix(in srgb, var(--bg-elevated) 70%, transparent);
    box-shadow:
      inset 0 0 0 1px color-mix(in srgb, var(--accent) 12%, var(--separator)),
      0 1px 2px rgba(0, 0, 0, 0.04);
    cursor: default;
    transition:
      transform var(--duration-fast) var(--ease),
      box-shadow var(--duration-fast) var(--ease),
      background-color var(--duration-fast) var(--ease);
  }

  .tile-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px;
  }

  .tile:hover {
    background: var(--bg-elevated);
    box-shadow:
      inset 0 0 0 1px color-mix(in srgb, var(--accent) 35%, transparent),
      0 6px 16px -8px color-mix(in srgb, var(--accent) 50%, transparent);
    transform: translateY(-1px);
  }

  .tile:active {
    transform: translateY(0);
  }

  .tile.primary {
    background: color-mix(in srgb, var(--accent) 8%, var(--bg-elevated));
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent) 28%, transparent);
  }

  .tile.primary:hover {
    background: color-mix(in srgb, var(--accent) 13%, var(--bg-elevated));
  }

  .tile-icon {
    display: grid;
    place-items: center;
    flex: none;
    width: 38px;
    height: 38px;
    border-radius: 10px;
    color: var(--text-accent);
    background: color-mix(in srgb, var(--accent) 12%, transparent);
  }

  .tile-text {
    display: flex;
    flex-direction: column;
    gap: 4px;
    flex: 1;
    min-width: 0;
  }

  .tile-title {
    font-size: 15px;
    font-weight: 600;
    color: var(--text-primary);
  }

  .tile-detail {
    font-size: 12.5px;
    line-height: 1.45;
    color: var(--text-secondary);
  }

  kbd {
    flex: none;
    padding: 2px 6px;
    border-radius: 5px;
    font-size: 11px;
    background: var(--bg-hover);
  }

  .continue-workspace {
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    min-height: 52px;
    margin-top: 10px;
    padding: 8px 14px;
    border: 1px solid var(--separator);
    border-radius: 11px;
    text-align: left;
    color: var(--text-secondary);
    background: var(--bg-hover);
  }

  .continue-workspace:hover {
    background: var(--bg-active);
  }

  .continue-workspace .tile-icon {
    width: 32px;
    height: 32px;
    border-radius: 8px;
  }

  .continue-text {
    display: flex;
    flex: 1;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 2px 12px;
    min-width: 0;
  }

  .continue-label {
    font-size: 12px;
  }

  .continue-name {
    min-width: 0;
    overflow: hidden;
    color: var(--text-primary);
    font-size: 14px;
    font-weight: 600;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .shortcuts {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 4px 8px;
    width: 100%;
    margin-top: 14px;
  }

  .shortcut {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 30px;
    padding: 0 8px;
    border: none;
    border-radius: 7px;
    color: var(--text-secondary);
    background: transparent;
  }

  .shortcut:hover {
    color: var(--text-primary);
    background: var(--bg-hover);
  }

  .recent {
    width: 100%;
    margin-top: 20px;
  }

  .recent-title {
    margin: 0 4px 8px;
    font-size: 13px;
    font-weight: 600;
    letter-spacing: 0.04em;
    color: var(--text-tertiary);
  }

  .recent-row {
    display: flex;
    align-items: center;
    gap: 11px;
    width: 100%;
    height: 40px;
    padding: 0 12px;
    border: none;
    border-radius: 9px;
    text-align: left;
    font-size: 14.5px;
    color: var(--text-accent);
    background: transparent;
    cursor: default;
  }

  .recent-row:hover {
    background: var(--bg-hover);
  }

  .recent-name {
    flex: 0 1 auto;
    min-width: 0;
    max-width: 65%;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    font-weight: 500;
    color: var(--text-primary);
  }

  .recent-path {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    font-size: 13px;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-tertiary);
  }

  @container welcome (max-width: 680px) {
    .inner {
      padding: 20px 0;
    }

    .hero {
      width: 108px;
      height: 108px;
    }

    .icon {
      width: 76px;
      height: 76px;
      border-radius: 18px;
    }

    h1 {
      font-size: 24px;
    }

    .tagline {
      margin-bottom: 18px;
      font-size: 13px;
    }

    .tiles {
      grid-template-columns: 1fr;
      gap: 8px;
    }

    .tile {
      flex-direction: row;
      align-items: center;
      gap: 10px;
      padding: 10px 12px;
    }

    .tile-head {
      display: contents;
    }

    .tile-head kbd {
      order: 2;
    }

    .tile-text {
      order: 1;
    }

    .tile-detail {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .tile-icon {
      width: 34px;
      height: 34px;
      border-radius: 8px;
    }

    .continue-text {
      display: block;
    }

    .continue-label,
    .continue-name {
      display: block;
    }
  }

  @container welcome (max-width: 300px) {
    kbd {
      display: none;
    }
  }

  @media (max-height: 480px) {
    @container welcome (max-width: 680px) {
      .inner {
        padding: 12px 0;
      }

      .hero {
        width: 78px;
        height: 78px;
      }

      .icon {
        width: 64px;
        height: 64px;
        border-radius: 16px;
      }

      h1 {
        margin-top: 4px;
        font-size: 22px;
      }

      .tagline {
        margin: 4px 0 12px;
      }

      .tiles {
        gap: 6px;
      }

      .tile {
        padding: 7px 10px;
      }

      .continue-workspace {
        min-height: 46px;
        margin-top: 8px;
        padding: 5px 10px;
      }
    }
  }
</style>
