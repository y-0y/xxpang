<script lang="ts">
  import { formatKeySpec } from '../lib/keys'
  import { tooltip } from '../lib/tooltip'
  import { app } from '../state/app.svelte'
  import { runCommandById } from '../state/commands'
  import Icon from './Icon.svelte'

  /*
   * macOS only: the sidebar toggle beside the traffic lights, which leave no
   * room for it in the ribbon. Elsewhere the ribbon carries the toggle and
   * the plugin buttons.
   */
</script>

<div class="title-controls">
  <button
    class="tool"
    aria-label={app.sidebarVisible ? '隐藏侧边栏' : '显示侧边栏'}
    use:tooltip={{ text: app.sidebarVisible ? '隐藏侧边栏' : '显示侧边栏', keys: formatKeySpec('Mod-\\', app.isMac) }}
    onclick={() => runCommandById('view.sidebar')}
  >
    <Icon name="sidebar" size={17} />
  </button>
</div>

<style>
  .title-controls {
    display: flex;
    align-items: center;
    height: 100%;
    /* The traffic lights reach past the ribbon (44 px) to about 78 px. */
    padding-left: 34px;
  }

  .tool {
    -webkit-app-region: no-drag;
    display: grid;
    place-items: center;
    width: 30px;
    height: 26px;
    padding: 0;
    border: none;
    border-radius: 6px;
    color: var(--text-secondary);
    background: transparent;
    transition: background-color var(--duration-fast) var(--ease);
  }

  .tool:hover {
    background: var(--bg-hover);
  }

  .tool:active {
    background: var(--bg-active);
  }
</style>
