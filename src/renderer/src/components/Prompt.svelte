<script lang="ts">
  import { tick, untrack } from 'svelte'
  import { fade, fly } from 'svelte/transition'
  import { motion } from '../lib/motion'
  import { ui, type PromptRequest } from '../state/ui.svelte'

  let value = $state('')
  let input: HTMLInputElement | undefined = $state()
  const request = $derived(ui.prompt)

  $effect(() => {
    const req = request
    if (req) untrack(() => void open(req))
  })

  async function open(req: PromptRequest) {
    value = req.value
    await tick()
    if (!input) return
    input.focus()
    const [start, end] = req.selectRange ?? [0, req.value.length]
    input.setSelectionRange(start, end)
  }

  function submit(event: SubmitEvent) {
    event.preventDefault()
    const trimmed = value.trim()
    if (trimmed) ui.closePrompt(trimmed)
  }

  function onKeydown(event: KeyboardEvent) {
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    ui.closePrompt(null)
  }
</script>

{#if request}
  <div
    class="overlay"
    role="presentation"
    transition:fade={{ duration: motion(120) }}
    onmousedown={(event) => {
      if (event.target === event.currentTarget) ui.closePrompt(null)
    }}
  >
    <form class="prompt material" onsubmit={submit} transition:fly={{ y: -16, duration: motion(180) }}>
      <label for="prompt-input">{request.title}</label>
      <input
        id="prompt-input"
        bind:this={input}
        bind:value
        placeholder={request.placeholder}
        spellcheck="false"
        autocomplete="off"
        onkeydown={onKeydown}
      />
      <div class="buttons">
        <button type="button" class="btn" onclick={() => ui.closePrompt(null)}>Cancel</button>
        <button type="submit" class="btn primary" disabled={!value.trim()}>{request.confirmLabel}</button>
      </div>
    </form>
  </div>
{/if}

<style>
  .overlay {
    position: fixed;
    inset: 0;
    z-index: 60;
    display: flex;
    justify-content: center;
    padding-top: calc(var(--titlebar-height) + 4px);
    background: var(--overlay);
  }

  /* A macOS sheet: slides down from under the toolbar. */
  .prompt {
    display: flex;
    flex-direction: column;
    gap: 12px;
    align-self: flex-start;
    width: min(400px, calc(100vw - 48px));
    padding: 18px 18px 16px;
    border-radius: var(--radius-lg);
  }

  label {
    font-size: 13px;
    font-weight: 600;
    color: var(--text-bright);
  }

  input {
    height: 28px;
    padding: 0 8px;
    border: none;
    border-radius: var(--radius-sm);
    font-size: 13px;
    color: var(--text-primary);
    background: var(--bg-input);
    box-shadow: 0 0 0 0.5px var(--border-control), inset 0 0.5px 1px rgba(0, 0, 0, 0.06);
    outline: none;
    transition: box-shadow var(--duration-fast) var(--ease);
  }

  input:focus {
    box-shadow: 0 0 0 3.5px var(--focus-ring);
  }

  .buttons {
    display: flex;
    justify-content: flex-end;
    gap: 10px;
    margin-top: 4px;
  }
</style>
