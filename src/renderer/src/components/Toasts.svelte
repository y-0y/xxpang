<script lang="ts">
  import { fly } from 'svelte/transition'
  import { motion } from '../lib/motion'
  import { ui } from '../state/ui.svelte'
  import Icon from './Icon.svelte'
</script>

<div class="toasts" aria-live="polite">
  {#each ui.toasts as toast (toast.id)}
    <div
      class="toast material {toast.kind}"
      role="status"
      transition:fly={{ x: 24, duration: motion(220) }}
      onmouseenter={() => ui.pauseToast(toast.id)}
      onmouseleave={() => ui.resumeToast(toast.id)}
      onfocusin={() => ui.pauseToast(toast.id)}
      onfocusout={() => ui.resumeToast(toast.id)}
    >
      <span class="stamp" aria-hidden="true">
        {#if toast.kind === 'success'}<Icon name="check" size={13} />
        {:else if toast.kind === 'error'}<Icon name="x" size={13} />
        {:else if toast.kind === 'warning'}!{:else}i{/if}
      </span>
      <span class="message">{toast.message}</span>
      {#if toast.action}
        {@const action = toast.action}
        <button
          class="action"
          onclick={() => {
            ui.dismissToast(toast.id)
            action.run()
          }}>{action.label}</button
        >
      {/if}
      <button class="icon-btn" aria-label="关闭通知" onclick={() => ui.dismissToast(toast.id)}>
        <Icon name="x" size={13} />
      </button>
    </div>
  {/each}
</div>

<style>
  /* macOS-style notification banners, top right below the toolbar. */
  .toasts {
    position: fixed;
    top: calc(var(--titlebar-height) + 10px);
    right: 14px;
    z-index: 80;
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 8px;
    pointer-events: none;
  }

  /* Below a viewer's top bar (PDF, web, HTML, data), never over its buttons. */
  :global(body:has(:is(.pdf, .html, .web, .data):not(.hidden) > .bar)) .toasts {
    top: calc(var(--titlebar-height) + 48px);
  }

  .toast {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    width: min(360px, calc(100vw - 28px));
    padding: 11px 8px 11px 14px;
    border-radius: 14px;
    pointer-events: auto;
  }

  /* Shape and punctuation distinguish severity without relying on colour. */
  .stamp {
    --ink: var(--text-secondary);
    flex: none; display: grid; place-items: center; width: 18px; height: 19px;
    border: 1px solid color-mix(in srgb, var(--ink) 55%, var(--border-control)); border-radius: 5px;
    background: color-mix(in srgb, var(--ink) 7%, var(--bg-elevated));
    color: var(--ink); font: 700 13px/1 Georgia, serif;
  }
  .success .stamp { --ink: color-mix(in srgb, var(--success) 65%, var(--text-primary)); }
  .warning .stamp { --ink: color-mix(in srgb, var(--warning) 55%, var(--text-primary)); }
  .error .stamp { --ink: var(--danger); }

  .message {
    flex: 1;
    min-width: 0; overflow-wrap: anywhere; line-height: 1.45;
  }

  .action {
    flex: none;
    height: 24px;
    margin-top: -2px;
    padding: 0 10px;
    border: none;
    border-radius: 6px;
    font-size: 12px;
    font-weight: 600;
    color: var(--text-on-accent);
    background: var(--accent);
    cursor: default;
  }

  .action:hover {
    background: var(--accent-hover);
  }

  .icon-btn {
    width: 24px;
    height: 24px;
    margin-top: -3px;
  }
</style>
