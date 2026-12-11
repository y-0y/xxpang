<script lang="ts">
  import { formatKeySpec } from '../lib/keys'
  import { tooltip } from '../lib/tooltip'
  import { app, RIBBON_WIDTH } from '../state/app.svelte'
  import { runCommandById } from '../state/commands'
  import { openPluginSettings, PLUGIN_ACTIONS, PLUGINS, pluginContextMenu, type PluginInfo } from '../state/plugins'
  import { ui } from '../state/ui.svelte'
  import { notes } from '../state/notes.svelte'
  import Icon from './Icon.svelte'

  /*
   * The ribbon: a narrow strip on the far left, always visible (also with
   * the sidebar hidden). The sidebar toggle on top, one button per enabled
   * plugin below it, settings at the bottom, as in Obsidian.
   */
  const enabled = $derived(PLUGINS.filter((plugin) => app.settings[plugin.setting]))

  /** Menus open to the right of the strip. */
  function menuAt(event: MouseEvent, items: Parameters<typeof ui.showMenu>[2]) {
    event.preventDefault()
    event.stopPropagation()
    const target = (event.currentTarget as HTMLElement).getBoundingClientRect()
    // Past the ribbon's edge, not just the button's, so the menu never overlaps the strip.
    ui.showMenu(RIBBON_WIDTH + 4, event.type === 'contextmenu' && target.height > 60 ? event.clientY : target.top, items)
  }

  function pluginMenu(event: MouseEvent, plugin: PluginInfo) {
    menuAt(event, pluginContextMenu(plugin))
  }
</script>

<nav
  class="ribbon"
  style:width="{RIBBON_WIDTH}px"
  aria-label="功能区"
  oncontextmenu={(event) => menuAt(event, [{ label: '插件设置…', run: openPluginSettings }])}
>
  <!-- On macOS the traffic lights sit here; the toggle stays in the title row. -->
  <div class="top">
    {#if !app.isMac}
      <button
        class="tool"
        aria-label={app.sidebarVisible ? '隐藏侧边栏' : '显示侧边栏'}
        use:tooltip={{ text: app.sidebarVisible ? '隐藏侧边栏' : '显示侧边栏', keys: formatKeySpec('Mod-\\', app.isMac), side: 'right' }}
        onclick={() => runCommandById('view.sidebar')}
      >
        <Icon name="sidebar" size={17} />
      </button>
    {/if}
  </div>

  <!-- Notes: always here, above the plugins. -->
  <button
    class="tool notes"
    class:on={app.sidebarVisible && app.sidebarView === 'notes'}
    aria-label="备忘录"
    aria-pressed={app.sidebarVisible && app.sidebarView === 'notes'}
    use:tooltip={{ text: '备忘录（右键新建）', side: 'right' }}
    onclick={() => notes.toggle()}
    oncontextmenu={(event) => menuAt(event, [{ label: '新建备忘录', hint: formatKeySpec('Mod-Alt-n', app.isMac), run: () => void notes.create() }])}
  >
    <Icon name="notes" size={18} />
  </button>

  <div class="tools">
    {#each enabled as plugin (plugin.id)}
      <button
        class="tool"
        aria-label={`${plugin.name}：${PLUGIN_ACTIONS[plugin.id].label}`}
        use:tooltip={{ text: `${plugin.name} · ${PLUGIN_ACTIONS[plugin.id].label.replace('…', '')}（右键更多）`, side: 'right' }}
        onclick={PLUGIN_ACTIONS[plugin.id].run}
        oncontextmenu={(event) => pluginMenu(event, plugin)}
      >
        <Icon name={plugin.icon} size={18} />
      </button>
    {/each}
  </div>

  <div class="bottom">
    <button
      class="tool"
      aria-label="设置"
      use:tooltip={{ text: '设置', keys: formatKeySpec('Mod-,', app.isMac), side: 'right' }}
      onclick={() => (ui.settingsOpen = true)}
    >
      <Icon name="gear" size={18} />
    </button>
  </div>
</nav>

<style>
  .ribbon {
    position: relative;
    z-index: 2;
    display: flex;
    flex-direction: column;
    align-items: center;
    flex: none;
    height: 100%;
    background: var(--bg-sidebar);
    border-right: 1px solid var(--separator);
    user-select: none;
  }

  /* Lines up with the toolbar; the empty part drags the window. */
  .top {
    display: grid;
    place-items: center;
    flex: none;
    width: 100%;
    height: var(--titlebar-height);
    -webkit-app-region: drag;
  }

  .tools {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    padding-top: 6px;
  }

  .bottom {
    margin-top: auto;
    padding-bottom: 10px;
  }

  .tool {
    -webkit-app-region: no-drag;
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    padding: 0;
    border: none;
    border-radius: 8px;
    color: var(--text-secondary);
    background: transparent;
    transition:
      background-color var(--duration-fast) var(--ease),
      color var(--duration-fast) var(--ease);
  }

  .tool:hover {
    color: var(--text-primary);
    background: var(--bg-hover);
  }

  .tool:active {
    background: var(--bg-active);
  }

  /* Notes sits on its own above the plugins, separated by a short rule. */
  .tool.notes {
    margin-top: 6px;
  }

  .tool.notes::after {
    content: '';
    position: absolute;
    bottom: -6px;
    width: 18px;
    border-top: 1px solid var(--separator);
  }

  .tool.notes {
    position: relative;
  }

  .tool.on {
    color: var(--accent);
    background: var(--accent-soft);
  }

  .tool:focus-visible {
    outline: none;
    box-shadow: 0 0 0 3px var(--focus-ring);
  }
</style>
