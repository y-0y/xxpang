<script lang="ts">
  import { tick, untrack } from 'svelte'
  import { fade, scale } from 'svelte/transition'
  import appIcon from '../assets/app-icon.png'
  import { motion } from '../lib/motion'
  import { ui, type AlertRequest } from '../state/ui.svelte'

  const request = $derived(ui.alertRequest)
  let card: HTMLDivElement | undefined = $state()
  /** Element focused before the alert, restored when it closes. */
  let previousFocus: HTMLElement | null = null

  $effect(() => {
    const req = request
    if (req) untrack(() => void open(req))
  })

  async function open(req: AlertRequest) {
    if (!previousFocus) previousFocus = document.activeElement as HTMLElement | null
    await tick()
    card?.querySelector<HTMLButtonElement>(`button[data-id="${req.defaultId}"]`)?.focus()
  }

  function choose(id: string) {
    ui.closeAlert(id)
    const restore = previousFocus
    previousFocus = null
    // Only restore when no other alert took over.
    void tick().then(() => {
      if (!ui.alertRequest) restore?.focus?.()
    })
  }

  /** Captures keys so editor and app shortcuts never fire behind the alert. */
  function onKeydown(event: KeyboardEvent) {
    const req = request
    if (!req) return
    event.stopPropagation()
    if (event.key === 'Escape') {
      event.preventDefault()
      choose(req.cancelId)
    } else if (event.key === 'Tab') {
      // Keep focus inside the alert.
      const buttons = [...(card?.querySelectorAll<HTMLButtonElement>('button') ?? [])]
      if (buttons.length === 0) return
      event.preventDefault()
      const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
      const next = (index + (event.shiftKey ? -1 : 1) + buttons.length) % buttons.length
      buttons[next].focus()
    } else if (event.key === 'Enter' && !(document.activeElement instanceof HTMLButtonElement)) {
      event.preventDefault()
      choose(req.defaultId)
    } else if (event.key !== 'Enter' && event.key !== ' ' && !event.key.startsWith('Arrow')) {
      event.preventDefault()
    }
  }

  // Two buttons sit side by side (cancel on the left); three or more stack.
  const stacked = $derived((request?.buttons.length ?? 0) > 2)
</script>

<svelte:window onkeydowncapture={onKeydown} />

{#if request}
  <div
    class="overlay"
    role="presentation"
    transition:fade={{ duration: motion(120) }}
    onmousedown={(event) => {
      if (event.target === event.currentTarget) choose(request.cancelId)
    }}
  >
    <div
      class="alert material"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="alert-message"
      aria-describedby={request.detail ? 'alert-detail' : undefined}
      bind:this={card}
      transition:scale={{ start: 0.92, duration: motion(160) }}
    >
      <div class="icon">
        <img src={appIcon} alt="" draggable="false" />
        {#if request.icon === 'warning'}
          <span class="badge" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="22" height="22">
              <path d="M12 2.8 22.6 21H1.4z" fill="#ffb31a" stroke="#ffffff" stroke-width="1.6" stroke-linejoin="round" />
              <path d="M12 9v5.5" stroke="#3a2a00" stroke-width="2.2" stroke-linecap="round" />
              <circle cx="12" cy="17.6" r="1.25" fill="#3a2a00" />
            </svg>
          </span>
        {/if}
      </div>

      <h2 id="alert-message">{request.message}</h2>
      {#if request.detail}<p id="alert-detail">{request.detail}</p>{/if}
      {#if request.items?.length}
        <ul class="items">
          {#each request.items as item, index (index)}<li title={item}>{item}</li>{/each}
        </ul>
      {/if}

      <div class="buttons" class:stacked>
        {#each request.buttons as button (button.id)}
          <button
            type="button"
            data-id={button.id}
            class="choice {button.style ?? 'plain'}"
            class:default={button.id === request.defaultId}
            onclick={() => choose(button.id)}
          >
            {button.label}
          </button>
        {/each}
      </div>
    </div>
  </div>
{/if}

<style>
  .overlay {
    position: fixed;
    inset: 0;
    z-index: 90;
    display: grid;
    place-items: center;
    background: var(--overlay);
  }

  /* A macOS-style alert: icon on top, centered text, full-width buttons. */
  .alert {
    display: flex;
    flex-direction: column;
    align-items: center;
    width: min(300px, calc(100vw - 48px));
    padding: 22px 18px 16px;
    border-radius: 14px;
    text-align: center;
  }

  .icon {
    position: relative;
    width: 60px;
    height: 60px;
    margin-bottom: 12px;
  }

  .icon img {
    width: 100%;
    height: 100%;
    border-radius: 14px;
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.18);
    user-select: none;
  }

  .badge {
    position: absolute;
    right: -6px;
    bottom: -5px;
    display: grid;
    filter: drop-shadow(0 1px 1.5px rgba(0, 0, 0, 0.3));
  }

  h2 {
    margin: 0;
    font-size: 13.5px;
    font-weight: 700;
    line-height: 1.45;
    color: var(--text-bright);
    overflow-wrap: anywhere;
  }

  p {
    margin: 6px 0 0;
    font-size: 12px;
    line-height: 1.55;
    color: var(--text-secondary);
    overflow-wrap: anywhere;
  }

  .items {
    align-self: stretch;
    max-height: 104px;
    margin: 10px 0 0;
    padding: 6px 10px;
    overflow-y: auto;
    border-radius: 8px;
    font-size: 12px;
    line-height: 1.7;
    text-align: left;
    list-style: none;
    color: var(--text-primary);
    background: var(--bg-hover);
  }

  .items li {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .buttons {
    display: flex;
    align-self: stretch;
    gap: 8px;
    margin-top: 18px;
  }

  .buttons.stacked {
    flex-direction: column;
  }

  .buttons.stacked .choice {
    flex: none;
  }

  .choice {
    flex: 1;
    height: 30px;
    padding: 0 12px;
    border: none;
    border-radius: 7px;
    font-size: 13px;
    white-space: nowrap;
    color: var(--text-primary);
    background: var(--bg-active);
    box-shadow: 0 0 0 0.5px var(--border-control);
    cursor: default;
    transition:
      filter var(--duration-fast) var(--ease),
      box-shadow var(--duration-fast) var(--ease);
  }

  .choice:hover {
    filter: brightness(1.06);
  }

  .choice:active {
    filter: brightness(0.92);
  }

  .choice.primary {
    font-weight: 600;
    color: var(--text-on-accent);
    background: var(--accent);
    box-shadow: var(--shadow-control);
  }

  .choice.danger {
    font-weight: 600;
    color: var(--text-on-danger);
    background: var(--danger-fill);
    box-shadow: var(--shadow-control);
  }

  /* The default (Enter) button carries the focus ring. */
  .choice:focus-visible,
  .choice.default:focus {
    outline: none;
    box-shadow: 0 0 0 3px var(--focus-ring);
  }
</style>
