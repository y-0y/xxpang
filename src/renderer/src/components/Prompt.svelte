<script lang="ts">
  import { tick, untrack } from 'svelte'
  import { fade, fly } from 'svelte/transition'
  import { ApiError, errorMessage } from '../lib/api'
  import { motion } from '../lib/motion'
  import { ui, type PromptRequest } from '../state/ui.svelte'

  let value = $state('')
  let opener: HTMLElement | null = null
  let busy = $state(false)
  const request = $derived(ui.prompt)
  let failure = $state('')
  const error = $derived(failure || (value.trim() && request?.validate?.(value)) || '')
  let input: HTMLInputElement | undefined = $state()

  $effect(() => {
    const req = request
    if (req) untrack(() => void open(req))
  })

  async function open(req: PromptRequest) {
    opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    failure = ''
    busy = false
    value = req.value
    await tick()
    if (!input) return
    input.focus()
    const [start, end] = req.selectRange ?? [0, req.value.length]
    input.setSelectionRange(start, end)
  }

  function close(value: string | null) {
    if (busy) return
    ui.closePrompt(value)
    opener?.focus({ preventScroll: true })
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault()
    const trimmed = value.trim()
    const req = request
    if (!req || !trimmed || busy || error) return
    busy = true
    let result: string
    try {
      result = req.submit ? await req.submit(trimmed) : trimmed
    } catch (cause) {
      if (req !== ui.prompt) return
      failure = cause instanceof ApiError && ['EPERM', 'EACCES'].includes(cause.code)
        ? '没有写入权限，请检查文件夹权限。' : errorMessage(cause)
      input?.focus()
      return
    } finally {
      if (req === ui.prompt) busy = false
    }
    if (req === ui.prompt) close(result)
  }

  function onKeydown(event: KeyboardEvent) {
    if (event.isComposing || event.keyCode === 229) return
    if (event.key === 'Tab') {
      const nodes = Array.from((event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('input,button:not(:disabled)'))
      const at = nodes.indexOf(document.activeElement as HTMLElement)
      if (event.shiftKey && at === 0) { event.preventDefault(); nodes.at(-1)?.focus() }
      else if (!event.shiftKey && at === nodes.length - 1) { event.preventDefault(); nodes[0]?.focus() }
    }
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    close(null)
  }
</script>

{#if request}
  <div
    class="overlay"
    role="presentation"
    transition:fade={{ duration: motion(120) }}
    onmousedown={(event) => {
      if (event.target === event.currentTarget) { event.preventDefault(); close(null) }
    }}
  >
    <div role="dialog" aria-modal="true" aria-labelledby="prompt-heading" class="prompt-sheet material" onkeydown={onKeydown} tabindex="-1" transition:fly={{ y: -16, duration: motion(180) }}>
      <form class="prompt" onsubmit={submit}>
        <label id="prompt-heading" for="prompt-input">{request.title}</label>
        <input
          id="prompt-input"
          bind:this={input}
          bind:value
          readonly={busy}
          aria-invalid={!!error}
          aria-describedby={error ? 'prompt-error' : undefined}
          oninput={() => failure = ''}
          placeholder={request.placeholder}
          spellcheck="false"
          autocomplete="off"
        />
        {#if error}<div id="prompt-error" role="alert">{error}</div>{/if}
        <div class="buttons">
          <button type="button" class="btn" disabled={busy} onclick={() => close(null)}>取消</button>
          <button type="submit" class="btn primary" disabled={busy || !!error || !value.trim()}>{request.confirmLabel}</button>
        </div>
      </form>
    </div>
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
  .prompt-sheet {
    display: flex;
    flex-direction: column;
    gap: 12px;
    align-self: flex-start;
    width: min(400px, calc(100vw - 48px));
    padding: 16px;
    border-radius: var(--radius-lg);
  }

  form { display: grid; gap: 12px; }

  label {
    font-size: 15px;
    font-weight: 600;
    color: var(--text-bright);
  }

  input {
    height: 34px;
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

  #prompt-error { color: var(--danger); font-size: 13px; overflow-wrap: anywhere; }

  .buttons {
    display: flex;
    justify-content: flex-end;
    gap: 10px;
    margin-top: 4px;
  }
</style>
