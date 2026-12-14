<script lang="ts">
  import { tick } from 'svelte'
  import { SvelteSet } from 'svelte/reactivity'
  import { errorMessage } from '../lib/api'
  import { basename, dirname, relativeTo } from '../lib/paths'
  import { app } from '../state/app.svelte'
  import { reveal, search, type Hit } from '../state/search'
  import { tabs } from '../state/tabs.svelte'
  import { workspace } from '../state/workspace.svelte'
  import Icon from './Icon.svelte'
  import TreeGlyph from './TreeGlyph.svelte'
  import { fileMark } from '../lib/tree-glyph'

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
    void workspace.searchRevision
    void tabs.searchRevision
    for (const tab of tabs.list) { void tab.path; void tab.id }
    const id = ++run
    folded.clear()
    hits = []
    truncated = false
    failure = ''
    busy = Boolean(query)
    if (!query) return
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const result = await search(query, controller.signal, (open) => {
          if (id === run && !controller.signal.aborted) { hits = open.hits; truncated = open.truncated }
        })
        if (id !== run || controller.signal.aborted) return
        hits = result.hits
        truncated = result.truncated
      } catch (error) {
        if (id !== run || controller.signal.aborted) return
        failure = errorMessage(error)
      } finally {
        if (id === run && !controller.signal.aborted) busy = false
      }
    }, 200)
    return () => { clearTimeout(timer); controller.abort() }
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
    if (busy) return hits.length ? `已打开文档：${hits.length} 处匹配；正在搜索文件夹…` : '正在搜索…'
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
  <div class="filter paper-field" role="search" aria-label="全文搜索">
    <Icon name="search" size={14} />
    <input aria-label="搜索文档内容" bind:this={input} bind:value={app.searchQuery} placeholder="输入并开始搜索…" spellcheck="false" onkeydown={onKey} />
    {#if app.searchQuery}
      <button class="clear" aria-label="清除" onclick={() => { app.searchQuery = ''; input?.focus() }}><Icon name="x" size={12} /></button>
    {/if}
  </div>

  <p class="status" class:error={failure} role="status">{status}</p>

  <div class="hits" aria-label="搜索结果">
    {#if !busy && !failure && app.searchQuery.trim() && groups.length === 0}
      <div class="no-hits">
        <span class="empty-mark"><Icon name="search" size={19} /></span>
        <p>试试更短的关键字，或检查字母大小写。</p>
      </div>
    {/if}
    {#each groups as group (group.key)}
      {@const open = !folded.has(group.key)}
      <button class="file" aria-expanded={open} title={group.detail || group.title} onclick={() => toggle(group.key)}>
        <span class="chevron" class:open><Icon name="chevron" size={13} /></span>
        <TreeGlyph mark={fileMark(group.title)} />
        <span class="file-name">{group.title}</span>
        {#if group.detail}<span class="detail">{group.detail}</span>{/if}
        <span class="count">{group.hits.length}</span>
      </button>
      {#if open}
        {#each group.hits as hit, i (i)}
          <button class="match" title="第 {hit.line} 行" onclick={() => reveal(hit)}>
            <span class="line" aria-hidden="true">{hit.line}</span>
            <span class="excerpt">{hit.preview.slice(0, hit.previewFrom)}<mark>{hit.preview.slice(hit.previewFrom, hit.previewTo)}</mark>{hit.preview.slice(hit.previewTo)}</span>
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
    height: 32px;
    margin: 0 10px 6px;
    padding: 0 8px;
    color: var(--text-secondary);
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
    margin: 3px 14px 8px;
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
    height: 30px;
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
    flex: 0 1 auto;
    min-width: 0;
    max-width: 68%;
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
    display: flex;
    align-items: baseline;
    gap: 8px;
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

  .line {
    flex: none;
    min-width: 2ch;
    color: var(--text-secondary);
    font: 10.5px var(--font-code);
    text-align: end;
  }

  .excerpt { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .no-hits { padding: 18px 10px; color: var(--text-secondary); line-height: 1.55; text-align: center; }
  .empty-mark {
    display: inline-grid; place-items: center; width: 36px; height: 36px;
    border: 1px solid var(--paper-control-edge); border-radius: 10px; background: var(--paper-control);
  }
  .no-hits p { margin: 9px 0 0; }
  .hits button:focus-visible { outline-offset: -2px; }

  mark {
    border-radius: 3px;
    color: var(--text-primary);
    background: var(--search-match-current);
  }
</style>
