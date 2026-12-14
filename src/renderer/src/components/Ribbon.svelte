<script lang="ts">
  import { formatKeySpec } from '../lib/keys'
  import { shortcutHint } from '../lib/shortcut-hints'
  import { tooltip } from '../lib/tooltip'
  import { app, RIBBON_WIDTH } from '../state/app.svelte'
  import { runCommandById } from '../state/commands'
  import { openPluginSettings, PLUGIN_ACTIONS, PLUGINS, pluginContextMenu, type PluginInfo } from '../state/plugins'
  import { ui } from '../state/ui.svelte'
  import { notes } from '../state/notes.svelte'
  import { tabs } from '../state/tabs.svelte'
  import Icon from './Icon.svelte'
  import PluginGlyph from './PluginGlyph.svelte'

  /*
   * The ribbon: a narrow strip on the far left, always visible (also with
   * the sidebar hidden). The sidebar toggle on top, one button per enabled
   * plugin below it, settings at the bottom, as in Obsidian.
   */
  const enabled = $derived(PLUGINS.filter((plugin) => !plugin.contextual && app.settings[plugin.setting]))
  const viewer = $derived(tabs.active?.viewer?.type)
  const currentPlugin = $derived(viewer === 'web' ? 'webview' : viewer)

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

  <div class="rail-scroll">
    <div class="navigation" role="group" aria-label="导航">
      <button class="tool" aria-label="快速打开" use:tooltip={{ text: '快速打开', keys: shortcutHint('workspace.quickOpen'), side: 'right' }} onclick={() => runCommandById('workspace.quickOpen')}>
        <Icon name="search" size={18} />
      </button>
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
    <PluginGlyph id="notes" />
  </button>

  </div>
  <div class="tools" role="group" aria-label="插件">
    {#each enabled as plugin (plugin.id)}
      <button
        class="tool module"
        class:module-active={currentPlugin === plugin.id}
        aria-current={currentPlugin === plugin.id ? 'page' : undefined}
        data-plugin-id={plugin.id}
        aria-label={`${plugin.name}：${PLUGIN_ACTIONS[plugin.id].label}`}
        use:tooltip={{ text: `${plugin.name} · ${PLUGIN_ACTIONS[plugin.id].label.replace('…', '')}（右键更多）`, side: 'right' }}
        onclick={PLUGIN_ACTIONS[plugin.id].run}
        oncontextmenu={(event) => pluginMenu(event, plugin)}
      >
        <PluginGlyph id={plugin.id} />
      </button>
    {/each}
  </div>

  </div>
  <div class="bottom">
    <button class="tool" aria-label="命令面板" use:tooltip={{ text: '命令面板', keys: shortcutHint('view.palette'), side: 'right' }} onclick={() => runCommandById('view.palette')}>
      <Icon name="command" size={17} />
    </button>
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

  .rail-scroll {
    display: flex;
    flex: 1 1 0;
    flex-direction: column;
    align-items: center;
    min-height: 0;
    width: 100%;
    overflow-y: auto;
    scrollbar-width: thin;
    padding: 3px 0;
  }

  .navigation, .tools, .bottom {
    display: grid;
    justify-items: center;
    gap: 4px;
  }

  .tools:not(:empty), .bottom {
    border-top: 1px solid var(--separator);
    margin-top: 6px;
    padding-top: 6px;
  }

  .bottom { padding-bottom: 6px; }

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

  .tool.on {
    box-shadow: inset 2px 0 var(--text-accent);
    color: var(--accent);
    background: var(--accent-soft);
  }

  .tool.module-active {
    background: var(--bg-active);
    box-shadow: inset 2px 0 var(--text-accent);
  }

  .tool.module:active :global(.module-glyph),
  .tool.notes:active :global(.module-glyph) { opacity: 0.82; }

  .tool:focus-visible {
    outline: none;
    box-shadow: 0 0 0 3px var(--focus-ring);
  }
</style>
