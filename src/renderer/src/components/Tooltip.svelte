<script lang="ts">
  import { fade } from 'svelte/transition'
  import { motion } from '../lib/motion'
  import { ui } from '../state/ui.svelte'

  let el: HTMLDivElement | undefined = $state()
  let left = $state(0)
  let top = $state(0)

  $effect(() => {
    const tip = ui.tooltip
    if (!tip || !el) return
    const width = el.offsetWidth
    const height = el.offsetHeight
    if (tip.side === 'right') {
      left = Math.max(6, Math.min(tip.rect.right + 8, window.innerWidth - width - 6))
      top = Math.max(6, Math.min(tip.rect.top + tip.rect.height / 2 - height / 2, window.innerHeight - height - 6))
      return
    }
    const below = tip.rect.bottom + 6
    left = Math.max(6, Math.min(tip.rect.left + tip.rect.width / 2 - width / 2, window.innerWidth - width - 6))
    top = Math.max(6, below + height > window.innerHeight - 6 ? tip.rect.top - height - 6 : below)
  })
</script>

{#if ui.tooltip}
  <div
    class="tooltip"
    class:arrow={ui.tooltip.arrow}
    class:right={ui.tooltip.side === 'right'}
    role="tooltip"
    bind:this={el}
    style:left="{left}px"
    style:top="{top}px"
    transition:fade={{ duration: motion(90) }}
  >
    <span>{ui.tooltip.text}</span>
    {#if ui.tooltip.keys}<kbd>{ui.tooltip.keys}</kbd>{/if}
  </div>
{/if}

<style>
  .tooltip {
    position: fixed;
    z-index: 100;
    display: flex;
    align-items: center;
    gap: 8px;
    max-width: min(320px, calc(100vw - 12px));
    padding: 4px 8px;
    border-radius: 6px;
    font-size: 12px;
    line-height: 1.35;
    color: var(--text-primary);
    background: var(--bg-popover);
    border: 1px solid var(--border-subtle);
    backdrop-filter: blur(12px);
    box-shadow: var(--shadow-popover);
    pointer-events: none;
  }

  /* Line breaks in the text start new lines (file times in the sidebar). */
  span {
    min-width: 0; overflow-wrap: anywhere; white-space: pre-line;
  }

  kbd {
    flex: none;
    white-space: nowrap;
  }

  /* Sidebar file times, as in Obsidian: centered lines, an arrow at the row. */
  .tooltip.arrow {
    padding: 6px 12px;
    border-radius: 8px;
    font-size: 12.5px;
    line-height: 1.5;
  }

  .tooltip.arrow span {
    text-align: center;
  }

  .tooltip.arrow.right::before {
    content: '';
    position: absolute;
    top: 50%;
    left: -6px;
    margin-top: -6px;
    border-width: 6px 6px 6px 0;
    border-style: solid;
    border-color: transparent var(--bg-popover) transparent transparent;
  }

  kbd {
    padding: 1px 5px;
    border-radius: 4px;
    font-size: 11px;
    color: var(--text-secondary);
    background: var(--bg-active);
  }
</style>
