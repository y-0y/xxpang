<script lang="ts">
  import { tick, untrack } from 'svelte'
  import { fly } from 'svelte/transition'
  import { fuzzyMatch, fuzzyMatchPath } from '../lib/fuzzy'
  import { motion } from '../lib/motion'
  import { ui, type PickerItem, type PickerRequest } from '../state/ui.svelte'
  import Icon from './Icon.svelte'

  const MAX_RESULTS = 200

  interface Result {
    item: PickerItem
    indices: number[]
  }

  let query = $state('')
  let items = $state.raw<PickerItem[]>([])
  let loading = $state(false)
  let index = $state(0)
  let input: HTMLInputElement | undefined = $state()
  let list: HTMLDivElement | undefined = $state()

  const request = $derived(ui.picker)

  $effect(() => {
    const req = request
    if (!req) return
    untrack(() => load(req))
  })

  async function load(req: PickerRequest) {
    query = ''
    index = 0
    found = []
    if (typeof req.items === 'function') {
      loading = true
      items = []
      try {
        const loaded = await req.items()
        if (ui.picker !== req) return
        items = loaded
      } catch (error) {
        if (ui.picker === req) items = []
        ui.toast(String(error instanceof Error ? error.message : error), 'error')
      } finally {
        if (ui.picker === req) loading = false
      }
    } else {
      items = req.items
    }
    if (req.initialId) index = Math.max(0, items.findIndex((item) => item.id === req.initialId))
    await tick()
    input?.focus()
  }

  // ── Live search (request.search): results come from the caller ─────────
  let found = $state.raw<PickerItem[]>([])
  let searching = $state(false)
  let searchTimer: ReturnType<typeof setTimeout> | null = null
  let searchToken = 0

  $effect(() => {
    const req = request
    const q = query
    if (!req?.search) return
    untrack(() => {
      if (searchTimer) clearTimeout(searchTimer)
      const token = ++searchToken
      if (!q.trim()) {
        found = []
        searching = false
        return
      }
      searching = true
      searchTimer = setTimeout(async () => {
        try {
          const items = await req.search!(q)
          if (token === searchToken && ui.picker === req) found = items
        } catch (error) {
          if (token === searchToken) ui.toast(String(error instanceof Error ? error.message : error), 'error')
        } finally {
          if (token === searchToken) searching = false
        }
      }, 180)
    })
  })

  /** Highlight ranges as the per-character indices the list draws. */
  function rangeIndices(ranges: [number, number][] | undefined): number[] {
    return (ranges ?? []).flatMap(([from, to]) => Array.from({ length: Math.max(0, to - from) }, (_, i) => from + i))
  }

  const results: Result[] = $derived.by(() => {
    const req = request
    if (!req) return []
    if (req.search) return found.slice(0, MAX_RESULTS).map((item) => ({ item, indices: rangeIndices(item.highlights) }))
    const q = query.trim()
    if (!q) return items.slice(0, MAX_RESULTS).map((item) => ({ item, indices: [] }))
    const scored: (Result & { score: number })[] = []
    for (const item of items) {
      const match = req.matchPaths ? fuzzyMatchPath(q, item.label, item.detail ?? '') : fuzzyMatch(q, item.label)
      if (match) scored.push({ item, indices: match.indices, score: match.score })
    }
    scored.sort((a, b) => b.score - a.score)
    return scored.slice(0, MAX_RESULTS)
  })

  $effect(() => {
    const highlighted = results[index]?.item ?? null
    const req = request
    untrack(() => req?.onHighlight?.(highlighted))
  })

  $effect(() => {
    const i = index
    if (!list) return
    list.querySelector<HTMLElement>(`[data-index="${i}"]`)?.scrollIntoView({ block: 'nearest' })
  })

  function segments(label: string, indices: number[]): { text: string; hit: boolean }[] {
    if (indices.length === 0) return [{ text: label, hit: false }]
    const hits = new Set(indices)
    const out: { text: string; hit: boolean }[] = []
    for (let i = 0; i < label.length; i++) {
      const hit = hits.has(i)
      const last = out[out.length - 1]
      if (last && last.hit === hit) last.text += label[i]
      else out.push({ text: label[i], hit })
    }
    return out
  }

  function pick(i: number) {
    const req = request
    const result = results[i]
    if (!req || !result) return
    ui.closePicker()
    req.onPick(result.item)
  }

  function cancel() {
    const req = request
    ui.closePicker()
    req?.onCancel?.()
  }

  function onKeydown(event: KeyboardEvent) {
    const count = results.length
    switch (event.key) {
      case 'ArrowDown':
        if (count) index = (index + 1) % count
        break
      case 'ArrowUp':
        if (count) index = (index - 1 + count) % count
        break
      case 'PageDown':
        index = Math.min(count - 1, index + 10)
        break
      case 'PageUp':
        index = Math.max(0, index - 10)
        break
      case 'Enter':
        pick(index)
        break
      case 'Escape':
        cancel()
        break
      default:
        return
    }
    event.preventDefault()
    event.stopPropagation()
  }
</script>

{#if request}
  <div
    class="overlay"
    role="presentation"
    onmousedown={(event) => {
      if (event.target === event.currentTarget) cancel()
    }}
  >
    <div class="picker material" role="dialog" aria-label={request.placeholder} transition:fly={{ y: -6, duration: motion(140) }}>
      <div class="field">
        <Icon name="search" size={20} />
        <input
        bind:this={input}
        bind:value={query}
        placeholder={request.placeholder}
        spellcheck="false"
        autocomplete="off"
        onkeydown={onKeydown}
        oninput={() => (index = 0)}
        onblur={() => setTimeout(() => ui.picker === request && document.activeElement !== input && cancel(), 0)}
        />
      </div>
      <div class="results" role="listbox" bind:this={list}>
        {#each results as result, i (result.item.id)}
          <div
            class="result"
            class:selected={i === index}
            role="option"
            tabindex="-1"
            aria-selected={i === index}
            data-index={i}
            onmousemove={() => (index = i)}
            onmousedown={(event) => {
              event.preventDefault()
              pick(i)
            }}
          >
            <span class="label">
              {#each segments(result.item.label, result.indices) as segment, s (s)}
                {#if segment.hit}<mark>{segment.text}</mark>{:else}{segment.text}{/if}
              {/each}
            </span>
            {#if result.item.detail}<span class="detail">{result.item.detail}</span>{/if}
            {#if result.item.hint}<kbd>{result.item.hint}</kbd>{/if}
          </div>
        {:else}
          <div class="empty">
            {#if loading || searching}{request.search ? '正在搜索…' : 'Loading…'}{:else if request.search && query.trim()}没有找到“{query.trim()}”{:else}{request.emptyText ?? 'No matches'}{/if}
          </div>
        {/each}
      </div>
    </div>
  </div>
{/if}

<style>
  .overlay {
    position: fixed;
    inset: 0;
    z-index: 50;
    display: flex;
    justify-content: center;
    padding-top: 14vh;
  }

  .picker {
    display: flex;
    flex-direction: column;
    align-self: flex-start;
    width: min(640px, calc(100vw - 48px));
    max-height: 62vh;
    overflow: hidden;
    border-radius: 14px;
  }

  .field {
    display: flex;
    align-items: center;
    gap: 10px;
    flex: none;
    height: 54px;
    padding: 0 18px;
    color: var(--text-tertiary);
  }

  input {
    flex: 1;
    min-width: 0;
    height: 100%;
    border: none;
    font-size: 20px;
    font-weight: 300;
    color: var(--text-primary);
    background: transparent;
    outline: none;
  }

  input::placeholder {
    color: var(--text-tertiary);
  }

  .results {
    overflow-y: auto;
    padding: 6px;
    border-top: 1px solid var(--separator);
  }

  .results:empty {
    display: none;
  }

  .result {
    display: flex;
    align-items: baseline;
    gap: 10px;
    height: 34px;
    padding: 0 12px;
    line-height: 34px;
    border-radius: var(--radius-md);
    cursor: default;
  }

  .label {
    flex: none;
    max-width: 70%;
    overflow: hidden;
    font-size: 13.5px;
    white-space: nowrap;
    text-overflow: ellipsis;
    color: var(--text-primary);
  }

  mark {
    font-weight: 600;
    color: inherit;
    background: none;
  }

  .detail {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    font-size: 12px;
    white-space: nowrap;
    text-overflow: ellipsis;
    color: var(--text-tertiary);
  }

  kbd {
    margin-left: auto;
  }

  .result.selected {
    background: var(--accent);
  }

  .result.selected .label,
  .result.selected .detail,
  .result.selected kbd {
    color: var(--text-on-accent);
  }

  .result.selected .detail,
  .result.selected kbd {
    opacity: 0.8;
  }

  .empty {
    padding: 12px;
    color: var(--text-tertiary);
  }
</style>
