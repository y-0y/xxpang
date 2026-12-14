<script lang="ts">
  import { tick, untrack } from 'svelte'
  import { fade } from 'svelte/transition'
  import { formatPanel, type PanelItem } from '../lib/format-panel'
  import { motion } from '../lib/motion'
  import { shortcutHint } from '../lib/shortcut-hints'
  import { tooltip } from '../lib/tooltip'
  import { app } from '../state/app.svelte'
  import { runCommandById } from '../state/commands'
  import { tabs } from '../state/tabs.svelte'
  import { ui } from '../state/ui.svelte'
  import Icon, { type IconName } from './Icon.svelte'

  let panelEl: HTMLDivElement | undefined = $state()
  let left = $state(0)
  let top = $state(0)
  const request = $derived(ui.formatPanel)
  const sections = $derived(formatPanel({ anchors: app.settings.pluginAnchor }))
  const section = (kind: string) => sections.find((s) => s.kind === kind)?.items ?? []

  /** The paragraph style of the cursor's line, marked in the style row. */
  let currentStyle = $state('format.paragraph')
  $effect(() => {
    if (!request) return
    const state = untrack(() => tabs.view?.state)
    const line = state ? state.doc.lineAt(state.selection.main.head).text : ''
    const level = /^(#{1,6})\s/.exec(line)?.[1].length ?? 0
    currentStyle = level ? `format.heading${level}` : 'format.paragraph'
  })

  // Below the button, kept inside the window and under the title bar.
  $effect(() => {
    const at = request
    if (!at) return
    const safeTop = (document.querySelector('.toolbar')?.getBoundingClientRect().bottom ?? 0) + 4
    left = at.x
    top = Math.max(safeTop, at.y)
    void tick().then(() => {
      if (!panelEl || ui.formatPanel !== at) return
      const rect = panelEl.getBoundingClientRect()
      left = Math.max(8, Math.min(at.x, window.innerWidth - rect.width - 8))
      top = Math.max(safeTop, Math.min(at.y, window.innerHeight - rect.height - 8))
      // Focus for the keyboard, without drawing a ring a click didn't ask for.
      panelEl.querySelector<HTMLButtonElement>('button')?.focus({ focusVisible: false } as FocusOptions)
    })
  })

  // The panel acts on the open document; another tab closes it.
  let panelTab: string | null = null
  $effect(() => {
    panelTab = request ? untrack(() => tabs.activeId) : null
  })
  $effect(() => {
    const active = tabs.activeId
    if (untrack(() => ui.formatPanel) && active !== panelTab) ui.closeFormatPanel()
  })

  function run(entry: PanelItem) {
    ui.closeFormatPanel()
    ui.tooltip = null
    runCommandById(entry.id)
  }

  const tip = (entry: PanelItem) => ({ text: entry.label, keys: shortcutHint(entry.id) })

  /** Arrow keys walk the buttons in reading order; Escape closes. */
  function onKeydown(event: KeyboardEvent) {
    const buttons = [...(panelEl?.querySelectorAll<HTMLButtonElement>('button') ?? [])]
    const current = buttons.indexOf(document.activeElement as HTMLButtonElement)
    const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0
    if (event.key === 'Escape') {
      ui.closeFormatPanel()
      tabs.view?.focus()
    }
    else if (step) buttons[(current + step + buttons.length) % buttons.length]?.focus()
    else return
    event.preventDefault()
    event.stopPropagation()
  }

  const icon = (entry: PanelItem) => ('icon' in entry.glyph ? (entry.glyph.icon as IconName) : 'file')
</script>

<svelte:window onblur={() => ui.closeFormatPanel()} onresize={() => ui.closeFormatPanel()} />

{#snippet glyph(entry: PanelItem)}
  {#if 'swatch' in entry.glyph}
    <span class="swatch {entry.glyph.swatch}"></span>
  {:else if 'icon' in entry.glyph}
    <Icon name={icon(entry)} size={16} />
  {:else}
    <span class="text {entry.glyph.style ?? ''}">{entry.glyph.text}</span>
  {/if}
{/snippet}

{#if request}
  <div class="layer" role="presentation" onmousedown={() => ui.closeFormatPanel()}>
    <div
      class="panel material"
      role="dialog"
      aria-label="格式与插入"
      tabindex="-1"
      bind:this={panelEl}
      style:left="{left}px"
      style:top="{top}px"
      onmousedown={(event) => event.stopPropagation()}
      onkeydown={onKeydown}
      transition:fade={{ duration: motion(90) }}
    >
      <span class="caption" aria-hidden="true">段落与文字</span>
      <div class="styles" role="group" aria-label="段落样式">
        {#each section('styles') as entry (entry.id)}
          <button class="cell" class:on={currentStyle === entry.id} aria-pressed={currentStyle === entry.id} aria-label={entry.label} data-command={entry.id} use:tooltip={tip(entry)} onclick={() => run(entry)}>{@render glyph(entry)}</button>
        {/each}
      </div>

      <div class="row" role="group" aria-label="文字样式">
        {#each section('inline') as entry (entry.id)}
          <button class="cell" aria-label={entry.label} data-command={entry.id} use:tooltip={tip(entry)} onclick={() => run(entry)}>{@render glyph(entry)}</button>
        {/each}
      </div>

      <div class="mark-groups">
        {#each [['colors', '高亮'], ['blocks', '列表与引用']] as [kind, name]}
          <div class="mark-group" role="group" aria-label={name}>
            <span class="caption" aria-hidden="true">{name}</span>
            <div class="row">
              {#each section(kind) as entry (entry.id)}
                <button class="cell" aria-label={entry.label} data-command={entry.id} use:tooltip={tip(entry)} onclick={() => run(entry)}>{@render glyph(entry)}</button>
              {/each}
            </div>
          </div>
        {/each}
      </div>

      <span class="caption section" aria-hidden="true">插入</span>
      <div class="tiles" role="group" aria-label="插入">
        {#each section('insert') as entry (entry.id)}
          <button class="tile" aria-label={'插入' + entry.label} data-command={entry.id} use:tooltip={tip(entry)} onclick={() => run(entry)}>
            {@render glyph(entry)}
            <span class="tile-label">{entry.label}</span>
          </button>
        {/each}
      </div>

      <span class="caption section" aria-hidden="true">文档工具</span>

      <div class="tools" role="group" aria-label="文档工具">
        {#each section('tools') as entry (entry.id)}
          <button class="line" aria-label={entry.label} data-command={entry.id} onclick={() => run(entry)}>
            <span class="line-glyph">{@render glyph(entry)}</span>
            <span>{entry.label}</span>
          </button>
        {/each}
      </div>
    </div>
  </div>
{/if}

<style>
  /* One formatting surface at a time: the bar above the selection waits. */
  :global(body:has(.panel[aria-label='格式与插入']) .cm-tooltip:has(> .cm-format-bar)) {
    visibility: hidden;
  }

  .layer {
    position: fixed;
    inset: 0;
    z-index: 70;
  }

  .panel {
    position: fixed;
    display: flex;
    flex-direction: column;
    gap: 5px;
    width: min(304px, calc(100vw - 16px));
    box-sizing: border-box;
    max-height: calc(100vh - var(--titlebar-height) - 16px);
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 10px;
    border: 1px solid var(--border-control);
    border-radius: 12px;
    outline: none;
    user-select: none;
  }

  button {
    border: none;
    color: var(--text-primary);
    background: transparent;
    cursor: default;
    outline: none;
  }

  button:hover,
  button:focus-visible {
    background: var(--bg-hover);
  }

  button:active {
    background: var(--bg-active);
  }

  /* Paragraph styles: one segmented row, like Apple Notes' Title / Heading / Body. */
  .styles {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 2px;
    padding: 2px;
    border-radius: 8px;
    background: var(--bg-hover);
  }

  .styles .cell {
    width: auto;
    height: 28px;
    font-size: 12.5px;
    font-weight: 600;
  }

  .styles .cell {
    color: var(--text-secondary);
  }

  .styles .cell:hover,
  .styles .cell:focus-visible {
    color: var(--text-primary);
    background: color-mix(in srgb, var(--bg-primary) 60%, transparent);
  }

  /* The cursor's current paragraph style. */
  .styles .cell.on {
    color: var(--text-primary);
    background: var(--bg-primary);
    box-shadow: 0 1px 2px color-mix(in srgb, #000 14%, transparent);
  }

  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .caption {
    display: block;
    flex: none;
    margin: 0;
    padding: 0 4px;
    font-size: 11px;
    font-weight: 620;
    line-height: 17px;
    color: var(--text-secondary);
  }
  .section { padding-top: 8px; border-top: 1px solid var(--separator); }
  .mark-groups { display: grid; grid-template-columns: 5fr 4fr; gap: 10px; }
  .mark-group { min-width: 0; }
  .mark-group + .mark-group { border-left: 1px solid var(--separator); padding-left: 6px; }
  .mark-group .cell { width: auto; flex: 1; min-width: 0; }
  .panel > *, .mark-groups { flex-shrink: 0; }
  .panel button:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; }


  .cell {
    display: grid;
    place-items: center;
    width: 32px;
    height: 30px;
    padding: 0;
    border-radius: 6px;
  }

  .text {
    font-size: 14px;
    line-height: 1;
  }

  .text.bold {
    font-weight: 800;
  }

  .text.italic {
    font-style: italic;
    font-family: Georgia, 'Times New Roman', serif;
  }

  .text.strike {
    text-decoration: line-through;
  }

  .text.underline {
    text-decoration: underline;
    text-underline-offset: 3px;
  }

  .swatch {
    width: 16px;
    height: 16px;
    border-radius: 50%;
    box-shadow: inset 0 0 0 1px var(--border-subtle);
  }

  .swatch.yellow { background: var(--hl-yellow); }
  .swatch.green { background: var(--hl-green); }
  .swatch.blue { background: var(--hl-blue); }
  .swatch.red { background: var(--hl-red); }

  /* "No highlight": an empty ring crossed out. */
  .swatch.clear {
    background: linear-gradient(135deg, transparent 45%, var(--text-tertiary) 45%, var(--text-tertiary) 55%, transparent 55%);
    box-shadow: inset 0 0 0 1.5px var(--text-tertiary);
  }


  /* Inserts: labeled tiles, since an icon alone doesn't say "table" or "rule". */
  .tiles {
    display: grid;
    grid-template-columns: repeat(5, 1fr);
    gap: 2px;
  }

  .tile {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 3px;
    padding: 7px 0 5px;
    border-radius: 7px;
    color: var(--text-secondary);
  }

  .tile:hover,
  .tile:focus-visible {
    color: var(--text-primary);
  }

  .tile-label {
    font-size: 11px;
    white-space: nowrap;
  }

  .tools {
    display: flex;
    flex-direction: column;
  }

  .line {
    display: flex;
    align-items: center;
    gap: 8px;
    height: 26px;
    padding: 0 8px;
    border-radius: 6px;
    font-size: 12.5px;
    text-align: left;
    white-space: nowrap;
    color: var(--text-secondary);
  }

  .line:hover,
  .line:focus-visible {
    color: var(--text-primary);
  }

  .line-glyph {
    display: grid;
    place-items: center;
    width: 16px;
    color: var(--text-tertiary);
  }

  .line-glyph .text {
    font-size: 12px;
    font-family: var(--font-mono, monospace);
  }
</style>
