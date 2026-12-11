<script lang="ts">
  import { tick } from 'svelte'
  import { SvelteSet } from 'svelte/reactivity'
  import { errorMessage } from '../lib/api'
  import { basename, dirname, relativeTo } from '../lib/paths'
  import { app } from '../state/app.svelte'
  import { reveal, search, type Hit } from '../state/search'
  import { workspace } from '../state/workspace.svelte'
  import Icon from './Icon.svelte'

  /*
   * The sidebar's search page, as in Obsidian: type to search every text file
   * in the folder; matches are listed under their file, click one to jump to it.
   */
  let input: HTMLInputElement | undefined = $state()
  let hits = $state<Hit[]>([])
  let truncated = $state(false)
  let busy = $state(false)
  let failure = $state('')
  /** Files whose matches are folded away. */
  const folded = new SvelteSet<string>()
  let run = 0

  $effect(() => {
    void app.searchFocus
    void tick().then(() => input?.select())
  })

  $effect(() => {
    const query = app.searchQuery.trim()
    void workspace.root
    const id = ++run
    folded.clear()
    hits = []
    truncated = false
    failure = ''
    busy = Boolean(query)
    if (!query) return
    const timer = setTimeout(async () => {
      try {
        const result = await search(query)
        if (id !== run) return
        hits = result.hits
        truncated = result.truncated
      } catch (error) {
        if (id !== run) return
        failure = errorMessage(error)
      } finally {
        if (id === run) busy = false
      }
    }, 200)
    return () => clearTimeout(timer)
  })

  /** Matches grouped by file, in the order search returns them. */
  const groups = $derived.by(() => {
    const byFile = new Map<string, { key: string; title: string; detail: string; hits: Hit[] }>()
    for (const hit of hits) {
      const key = hit.path ?? `tab:${hit.tabId}`
      let group = byFile.get(key)
      if (!group) {
        const root = workspace.root
        const detail = hit.path ? (root ? relativeTo(root, dirname(hit.path)) : dirname(hit.path)) : ''
        group = { key, title: hit.path ? basename(hit.path) : hit.title, detail, hits: [] }
        byFile.set(key, group)
      }
      group.hits.push(hit)
    }
    return [...byFile.values()]
  })

  const status = $derived.by(() => {
    if (!app.searchQuery.trim()) {
      const where = workspace.root ? `“${workspace.name}”中的全部文本文件` : '已打开的文档（未打开文件夹）'
      return `搜索${where}；含大写字母时区分大小写`
    }
    if (busy) return '正在搜索…'
    if (failure) return `搜索失败：${failure}`
    if (hits.length === 0) return '没有找到匹配'
    return `${groups.length} 个文件，${hits.length} 处匹配${truncated ? '（仅显示部分结果）' : ''}`
  })

  function onKey(event: KeyboardEvent) {
    if (event.key === 'Escape' && app.searchQuery) {
      app.searchQuery = ''
      event.stopPropagation()
    } else if (event.key === 'Enter' && hits[0]) {
      void reveal(hits[0])
    }
  }

  function toggle(key: string) {
    if (folded.has(key)) folded.delete(key)
    else folded.add(key)
  }
</script>

<div class="search-panel">
  <label class="filter">
    <Icon name="search" size={14} />
    <input bind:this={input} bind:value={app.searchQuery} placeholder="输入并开始搜索…" spellcheck="false" onkeydown={onKey} />
    {#if app.searchQuery}
      <button class="clear" aria-label="清除" onclick={() => (app.searchQuery = '')}><Icon name="x" size={12} /></button>
    {/if}
  </label>

  <p class="status" class:error={failure}>{status}</p>

  <div class="hits">
    {#each groups as group (group.key)}
      {@const open = !folded.has(group.key)}
      <button class="file" aria-expanded={open} title={group.detail || group.title} onclick={() => toggle(group.key)}>
        <span class="chevron" class:open><Icon name="chevron" size={13} /></span>
        <span class="file-name">{group.title}</span>
        {#if group.detail}<span class="detail">{group.detail}</span>{/if}
        <span class="count">{group.hits.length}</span>
      </button>
      {#if open}
        {#each group.hits as hit, i (i)}
          <button class="match" title="第 {hit.line} 行" onclick={() => reveal(hit)}>
            {hit.preview.slice(0, hit.previewFrom)}<mark>{hit.preview.slice(hit.previewFrom, hit.previewTo)}</mark>{hit.preview.slice(hit.previewTo)}
          </button>
        {/each}
      {/if}
    {/each}
  </div>
</div>

<style>
  .search-panel {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-height: 0;
  }

  .filter {
    display: flex;
    align-items: center;
    gap: 6px;
    flex: none;
    height: 28px;
    margin: 0 10px 6px;
    padding: 0 8px;
    border-radius: 7px;
    color: var(--text-tertiary);
    background: var(--bg-active);
  }

  .filter:focus-within {
    box-shadow: 0 0 0 3px var(--focus-ring);
  }

  .filter input {
    flex: 1;
    min-width: 0;
    border: none;
    font-size: 12.5px;
    color: var(--text-primary);
    background: transparent;
    outline: none;
  }

  .filter input::placeholder {
    color: var(--text-tertiary);
  }

  .clear {
    display: grid;
    place-items: center;
    width: 22px;
    height: 22px;
    margin-right: -3px;
    padding: 0;
    border: none;
    border-radius: 50%;
    color: var(--text-secondary);
    background: transparent;
    transition:
      background-color var(--duration-fast) var(--ease),
      color var(--duration-fast) var(--ease);
  }

  .clear:hover {
    color: var(--text-primary);
    background: var(--bg-active);
  }

  .status {
    flex: none;
    margin: 0 14px 6px;
    font-size: 11.5px;
    color: var(--text-tertiary);
  }

  .status.error {
    color: var(--danger);
  }

  .hits {
    flex: 1;
    min-height: 0;
    overflow: auto;
    padding: 0 10px 16px;
  }

  .file {
    display: flex;
    align-items: center;
    gap: 5px;
    width: 100%;
    height: 26px;
    padding: 0 6px;
    border: none;
    border-radius: 6px;
    text-align: left;
    color: var(--text-primary);
    background: transparent;
    cursor: default;
  }

  .file:hover,
  .match:hover {
    background: var(--bg-hover);
  }

  .chevron {
    display: grid;
    flex: none;
    color: var(--text-tertiary);
    transition: transform 0.12s ease;
  }

  .chevron.open {
    transform: rotate(90deg);
  }

  .file-name {
    flex: none;
    max-width: 70%;
    overflow: hidden;
    font-size: 13px;
    font-weight: 600;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .detail {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    font-size: 11px;
    white-space: nowrap;
    text-overflow: ellipsis;
    color: var(--text-tertiary);
  }

  .count {
    flex: none;
    margin-left: auto;
    min-width: 18px;
    padding: 0 5px;
    border-radius: 9px;
    font-size: 10.5px;
    font-weight: 600;
    line-height: 16px;
    text-align: center;
    color: var(--text-secondary);
    background: var(--bg-active);
  }

  .match {
    display: block;
    width: calc(100% - 18px);
    margin: 2px 0 2px 18px;
    padding: 4px 8px;
    border: none;
    border-radius: 6px;
    overflow: hidden;
    font-size: 12.5px;
    line-height: 1.45;
    text-align: left;
    white-space: nowrap;
    text-overflow: ellipsis;
    color: var(--text-secondary);
    background: transparent;
    cursor: default;
  }

  mark {
    border-radius: 3px;
    color: var(--text-primary);
    background: var(--search-match-current);
  }
</style>
