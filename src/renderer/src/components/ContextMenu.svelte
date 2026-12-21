<script lang="ts">
  import { tick, untrack } from 'svelte'
  import { fade } from 'svelte/transition'
  import { motion } from '../lib/motion'
  import { tabs } from '../state/tabs.svelte'
  import { ui, type MenuChoiceRow, type MenuItem } from '../state/ui.svelte'
  import Icon from './Icon.svelte'
  import ReadingGlyph from './ReadingGlyph.svelte'

  let returnFocus: Element | null = null
  let menuEl: HTMLDivElement | undefined = $state()
  let left = $state(0)
  let top = $state(0)
  const menu = $derived(ui.menu)

  $effect(() => {
    const request = menu
    if (!request) return
    returnFocus = document.activeElement
    const toolbarBottom = document.querySelector('.toolbar')?.getBoundingClientRect().bottom ?? 0
    const safeTop = toolbarBottom + 8
    left = request.x
    top = Math.max(safeTop, request.y)
    void tick().then(() => {
      if (!menuEl || menu !== request) return
      const rect = menuEl.getBoundingClientRect()
      const anchor = request.presentation === 'tabs' ? request.x - rect.width : request.x
      left = Math.max(8, Math.min(anchor, window.innerWidth - rect.width - 8))
      top = Math.max(safeTop, Math.min(request.y, window.innerHeight - rect.height - 8))
      const first = menuEl.querySelector<HTMLButtonElement>('button')
      const initial = request.presentation === 'tabs' && first?.classList.contains('danger')
        ? menuEl.querySelector<HTMLButtonElement>('[aria-checked="true"]')
        : first
      initial?.focus()
    })
  })

  // A menu belongs to what was under the pointer; switching tabs (e.g. by a
  // shortcut) must not leave it acting on another document.
  let menuTab: string | null = null
  $effect(() => {
    menuTab = menu ? untrack(() => tabs.activeId) : null
  })
  $effect(() => {
    const active = tabs.activeId
    if (untrack(() => menu) && active !== menuTab) ui.closeMenu()
  })

  function run(item: MenuItem) {
    ui.closeMenu()
    if (returnFocus instanceof HTMLElement && returnFocus.isConnected) returnFocus.focus({ preventScroll: true })
    item.run()
  }

  function pick(row: MenuChoiceRow, id: string, checked: boolean) {
    ui.closeMenu()
    row.pick(checked ? null : id)
  }

  function onKeydown(event: KeyboardEvent) {
    const buttons = [...(menuEl?.querySelectorAll<HTMLButtonElement>('button') ?? [])]
    const current = buttons.indexOf(document.activeElement as HTMLButtonElement)
    if (event.key === 'Home') buttons[0]?.focus()
    else if (event.key === 'End') buttons.at(-1)?.focus()
    else if (event.key === 'Escape') {
      ui.closeMenu()
      if (returnFocus instanceof HTMLElement && returnFocus.isConnected) returnFocus.focus({ preventScroll: true })
    }
    else if (event.key === 'ArrowDown' || event.key === 'ArrowRight') buttons[(current + 1) % buttons.length]?.focus()
    else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') buttons[(current - 1 + buttons.length) % buttons.length]?.focus()
    else return
    event.preventDefault()
    event.stopPropagation()
  }
</script>

<svelte:window onblur={() => ui.closeMenu()} onresize={() => ui.closeMenu()} />

{#if menu}
  <div
    class="layer"
    role="presentation"
    onmousedown={() => ui.closeMenu()}
    oncontextmenu={(event) => {
      event.preventDefault()
      ui.closeMenu()
    }}
  >
    <div
      class="menu material"
      class:tabs-menu={menu.presentation === 'tabs'}
      role="menu"
      aria-label={menu.presentation === 'tabs' ? '所有标签页' : undefined}
      tabindex="-1"
      bind:this={menuEl}
      style:left="{left}px"
      style:top="{top}px"
      onmousedown={(event) => event.stopPropagation()}
      onkeydown={onKeydown}
      transition:fade={{ duration: motion(90) }}
    >
      {#each menu.items as item, i (i)}
        {#if item === 'separator'}
          <div class="separator" role="separator"></div>
        {:else if 'choices' in item}
          <div class="choice-row" role="group" aria-label={item.label}>
            <span class="choice-label">{item.label}</span>
            <span class="choices">
              {#each item.choices as choice (choice.id)}
                <button
                  class="choice"
                  role="menuitemradio"
                  aria-checked={choice.checked}
                  title={choice.checked ? `再点一次清除「${choice.label}」` : choice.label}
                  onclick={() => pick(item, choice.id, choice.checked)}
                >
                  {#if choice.glyph}<ReadingGlyph status={choice.glyph} size={13} />{/if}
                  {choice.label}
                </button>
              {/each}
            </span>
          </div>
        {:else}
          <button
            class="item"
            class:danger={item.danger}
            role={item.checked === undefined ? 'menuitem' : 'menuitemradio'}
            aria-checked={item.checked}
            onclick={() => run(item)}
          >
            {#if item.icon}<Icon name={item.icon} size={16} />{/if}
            <span class="item-label" title={item.label}>{item.label}</span>
            {#if item.hint}<kbd>{item.hint}</kbd>{/if}
            {#if item.checked}<span class="check" aria-hidden="true">✓</span>{/if}
          </button>
        {/if}
      {/each}
    </div>
  </div>
{/if}

<style>
  .layer {
    position: fixed;
    inset: 0;
    z-index: 70;
  }

  .menu {
    position: fixed;
    width: max-content;
    min-width: 210px;
    max-width: min(300px, calc(100vw - 16px));
    max-height: calc(100vh - var(--titlebar-height) - 16px);
    overflow-x: hidden;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 5px;
    border-radius: 9px;
    outline: none;
  }

  .item {
    display: flex;
    align-items: center;
    justify-content: flex-start;
    gap: 9px;
    width: 100%;
    min-height: 28px;
    padding: 0 10px;
    border: none;
    border-radius: 5px;
    font-size: 13px;
    text-align: left;
    background: transparent;
    white-space: nowrap;
    cursor: default;
    outline: none;
  }

  .item-label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .item-label { flex: 1; }

  .item :is(kbd, .check) {
    flex: none;
  }

  .tabs-menu {
    width: min(360px, calc(100vw - 16px));
    min-width: 0;
    max-width: none;
    padding: 7px;
    border: 1px solid var(--border-subtle);
    border-radius: 12px;
  }

  .tabs-menu .item {
    justify-content: flex-start;
    gap: 9px;
    height: 30px;
    padding-inline: 9px;
    border-radius: 6px;
  }

  .tabs-menu .item[aria-checked='true'] {
    font-weight: 600;
    background: var(--bg-active);
  }

  .tabs-menu .check {
    margin-left: auto;
  }

  .tabs-menu .separator {
    margin: 5px 9px;
  }

  :global(:root[data-look='retro']) .tabs-menu {
    border-color: color-mix(in srgb, var(--retro-outline) 40%, transparent);
    background: color-mix(in srgb, var(--retro-button) 93%, var(--retro-frame));
  }

  .tabs-menu .item[aria-checked='true']:is(:hover, :focus-visible),
  .item:hover,
  .item:focus-visible {
    color: var(--sidebar-active-text);
    background: var(--sidebar-active);
  }

  .item:focus-visible,
  .choice:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: -2px;
  }

  .item:hover kbd,
  .item:focus-visible kbd {
    color: inherit;
  }

  .item.danger {
    color: var(--danger);
  }

  .item.danger:hover,
  .item.danger:focus-visible {
    color: var(--text-on-danger);
    background: var(--danger-fill);
    outline-color: currentColor;
  }

  .check {
    font-weight: 700;
  }

  .choice-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    height: 30px;
    padding: 0 3px 0 10px;
    font-size: 13px;
    white-space: nowrap;
  }

  .choices {
    display: flex;
    gap: 2px;
    padding: 2px;
    border-radius: 7px;
    background: color-mix(in srgb, var(--text-primary) 6%, transparent);
  }

  .choice {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 22px;
    padding: 0 7px 0 6px;
    border: none;
    border-radius: 5px;
    font-size: 12px;
    color: var(--text-secondary);
    background: transparent;
    cursor: default;
    outline: none;
  }

  .choice:hover,
  .choice:focus-visible {
    color: var(--text-primary);
    background: color-mix(in srgb, var(--text-primary) 8%, transparent);
  }

  .choice[aria-checked='true'] {
    color: var(--text-primary);
    font-weight: 600;
    background: var(--bg-primary);
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--text-primary) 10%, transparent), 0 1px 2px rgb(0 0 0 / 0.08);
  }

  .separator {
    height: 1px;
    margin: 5px 10px;
    background: var(--separator);
  }
</style>
