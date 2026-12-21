<script lang="ts">
  import { tick, untrack } from 'svelte'
  import { fly } from 'svelte/transition'
  import { fuzzyMatchAliases, fuzzyMatchPath } from '../lib/fuzzy'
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

  let opener: HTMLElement | null = null
  const request = $derived(ui.picker)

  $effect(() => {
    const req = request
    if (!req) return
    untrack(() => load(req))
  })

  async function load(req: PickerRequest) {
    if (document.activeElement !== input) opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    query = ''
    index = 0
    found = []
    loading = false
    searching = false
    // A slow file index must not leave keystrokes going to the editor behind it.
    void tick().then(() => { if (ui.picker === req) input?.focus() })
    if (typeof req.items === 'function') {
      loading = true
      items = []
      try {
        const loaded = await req.items()
        if (ui.picker !== req) return
        items = loaded
      } catch (error) {
        if (ui.picker !== req) return
        items = []
        ui.toast(String(error instanceof Error ? error.message : error), 'error')
      } finally {
        if (ui.picker === req) loading = false
      }
    } else {
      items = req.items
    }
    if (ui.picker !== req) return
    if (req.initialId) index = Math.max(0, items.findIndex((item) => item.id === req.initialId))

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
          if (token === searchToken && ui.picker === req) ui.toast(String(error instanceof Error ? error.message : error), 'error')
        } finally {
          if (token === searchToken && ui.picker === req) searching = false
        }
      }, 180)
    })
    return () => { if (searchTimer) clearTimeout(searchTimer); ++searchToken }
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
      const match = req.matchPaths ? fuzzyMatchPath(q, item.label, item.detail ?? '') : fuzzyMatchAliases(q, item.label, item.aliases)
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

  function dismiss() {
    ui.closePicker()
    if (document.activeElement === input || document.activeElement === document.body) opener?.focus({ preventScroll: true })
  }

  function pick(i: number) {
    const req = request
    const result = results[i]
    if (!req || !result) return
    dismiss()
    req.onPick(result.item)
  }

  function cancel() {
    const req = request
    dismiss()
    req?.onCancel?.()
  }

  function onKeydown(event: KeyboardEvent) {
    if (event.isComposing || event.keyCode === 229) return
    const count = results.length
    switch (event.key) {
      case 'ArrowDown':
        if (count) index = (index + 1) % count
        break
      case 'ArrowUp':
        if (count) index = (index - 1 + count) % count
        break
      case 'PageDown':
        if (count) index = Math.min(count - 1, index + 10)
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
      if (event.target === event.currentTarget) { event.preventDefault(); cancel() }
    }}
  >
    <div class="picker material" role="dialog" aria-label={request.placeholder} transition:fly={{ y: -6, duration: motion(140) }}>
      <div class="field">
        <Icon name="search" size={20} />
        <input
        role="combobox"
        aria-label={request.placeholder}
        aria-expanded="true"
        aria-controls="picker-results"
        aria-autocomplete="list"
        aria-activedescendant={results[index] ? 'picker-option-' + index : undefined}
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
      <div class="results" id="picker-results" role="listbox" aria-label="匹配项" aria-busy={loading || searching} bind:this={list}>
        {#each results as result, i (result.item.id)}
          <div
            class="result"
            class:selected={i === index}
            role="option"
            tabindex="-1"
            aria-selected={i === index}
            id={"picker-option-" + i}
            data-index={i}
            onmousemove={() => (index = i)}
            onmousedown={(event) => {
              event.preventDefault()
              pick(i)
            }}
          >
            {#if result.item.group}<span class="group">{result.item.group}</span>{/if}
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
            {#if loading || searching}{request.search ? '正在搜索…' : '正在载入…'}{:else if request.search && query.trim()}没有找到“{query.trim()}”{:else}{request.emptyText ?? '没有匹配项'}{/if}
          </div>
        {/each}
      </div>
      {#if results[index]?.item.outlinePreview}
        <section class="template-preview" aria-label="笔记结构预览">
          <div class="preview-caption">笔记结构 <span>新建后可自由修改</span></div>
          <ol>{#each results[index].item.outlinePreview ?? [] as heading}<li>{heading}</li>{/each}</ol>
        </section>
      {/if}
      <footer class="guide" aria-hidden="true">
        <span><kbd>↑</kbd><kbd>↓</kbd> 选择</span>
        <span><kbd>Enter</kbd> {results[index]?.item.outlinePreview ? '新建笔记' : '打开'}</span>
        <span><kbd>Esc</kbd> 关闭</span>
      </footer>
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
    font-size: 17px;
    font-weight: 450;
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

  .template-preview { flex: 0 1 auto; overflow: auto; border-top: 1px solid var(--separator); padding: 12px 18px 16px; }
  .preview-caption { color: var(--text-primary); font-size: 12px; font-weight: 600; }
  .preview-caption span { margin-inline-start: 8px; color: var(--text-secondary); font-weight: 400; }
  .template-preview ol { display: flex; flex-wrap: wrap; gap: 5px 16px; margin: 9px 0 0; padding: 0; list-style: none; counter-reset: section; }
  .template-preview li { counter-increment: section; font-size: 12px; color: var(--text-secondary); }
  .template-preview li::before { content: counter(section, decimal-leading-zero); color: var(--text-tertiary); font-variant-numeric: tabular-nums; margin-right: 5px; }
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

  .group { flex: none; width: 3.5em; font-size: 11px; white-space: nowrap; color: var(--text-secondary); }
  .result:has(.group) .label { flex: 0 1 auto; min-width: 0; max-width: none; }
  .result kbd { flex: none; white-space: nowrap; }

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
    background: var(--sidebar-active);
    box-shadow: inset 2px 0 var(--accent);
  }
  .result.selected .label { color: var(--sidebar-active-text); font-weight: 600; }
  .guide {
    display: flex; flex-wrap: wrap; align-items: center; gap: 6px 14px;
    padding: 7px 14px; border-top: 1px solid var(--separator);
    background: var(--bg-sidebar-solid); color: var(--text-secondary); font-size: 11px;
  }
  .guide span { display: inline-flex; align-items: center; gap: 4px; }
  .guide kbd { padding: 1px 4px; background: var(--bg-elevated); border: 1px solid var(--border-control); border-radius: 4px; line-height: 1.25; }
  @media (max-height: 360px) { .guide { display: none; } }
  @media (forced-colors: active) { .result.selected { outline: 2px solid Highlight; outline-offset: -2px; } }

  .empty {
    padding: 12px;
    color: var(--text-tertiary);
  }
</style>
