<script lang="ts">
  import { tick, untrack } from 'svelte'
  import { syntaxTree, syntaxTreeAvailable } from '@codemirror/language'
  import type { Text } from '@codemirror/state'
  import { toggleTaskAt } from '../editor/widgets'
  import { filteredTasks, indexDocumentTasks, type DocumentTask, type TaskFilter } from '../lib/document-tasks'
  import { tooltip } from '../lib/tooltip'
  import { app } from '../state/app.svelte'
  import { closeDocumentTasks, documentTasks } from '../state/document-tasks.svelte'
  import { tabs } from '../state/tabs.svelte'
  import Icon from './Icon.svelte'

  const filters = [{ id: 'open', title: '待完成' }, { id: 'done', title: '已完成' }, { id: 'all', title: '全部' }] as const
  const batch = 100
  let filter = $state<TaskFilter>('open')
  let limit = $state(batch)
  let snapshot = $state.raw<{ id: string; doc: Text; tasks: DocumentTask[] } | null>(null)
  let filtersBar: HTMLElement
  const rows = $derived(snapshot?.id === tabs.activeId ? snapshot?.tasks ?? [] : [])
  const done = $derived(rows.reduce((n, t) => n + Number(t.done), 0))
  const filtered = $derived(filteredTasks(rows, filter))
  const shown = $derived(filtered.slice(0, limit))
  const editable = $derived(tabs.active?.mode !== 'reading')

  function refresh(id: string) {
    if (tabs.activeId !== id) return
    const state = tabs.stateOf(id)
    if (!state || snapshot?.doc === state.doc && snapshot.id === id) return
    const tree = syntaxTreeAvailable(state, state.doc.length) ? syntaxTree(state) : undefined
    snapshot = { id, doc: state.doc, tasks: indexDocumentTasks(state.doc, tree) }
  }

  $effect(() => {
    const id = tabs.activeId
    void tabs.searchRevision
    if (!id) return
    // Parse only while the panel is open. Don't rebuild the list on every keystroke.
    if (untrack(() => snapshot?.id !== id)) {
      limit = batch
      untrack(() => refresh(id))
      return
    }
    const timer = setTimeout(() => refresh(id), 160)
    return () => clearTimeout(timer)
  })

  $effect(() => {
    void documentTasks.focusRequest
    untrack(() => filtersBar?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus({ preventScroll: true }))
  })

  function selectFilter(value: TaskFilter) {
    filter = value
    limit = batch
  }

  function act(task: DocumentTask, toggle: boolean) {
    const view = tabs.view
    // A pending refresh, external reload or tab change invalidates every offset.
    if (!snapshot || !view || tabs.activeId !== snapshot.id || view.state.doc !== snapshot.doc || !snapshot.tasks.includes(task)) {
      if (tabs.activeId) refresh(tabs.activeId)
      return
    }
    if (toggle) {
      if (view.state.readOnly || !editable) return
      const spec = toggleTaskAt(view.state, task.marker)
      if (!spec) return
      view.dispatch(spec)
      refresh(snapshot.id)
      void tick().then(() => {
        if (document.activeElement === document.body)
          filtersBar?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus({ preventScroll: true })
      })
    } else {
      if (app.floatingPanel === 'outline') app.floatingPanel = null
      tabs.revealOffset(task.marker)
    }
  }
</script>

<section class="tasks" aria-label="本文待办">
  <header>
    <button class="back" aria-label="返回大纲" use:tooltip={{ text: '返回大纲' }} onclick={closeDocumentTasks}><Icon name="arrow-left" size={14} /></button>
    <h2>本文待办</h2>
    <Icon name="task-list" size={16} />
  </header>
  <div class="overview">
    <div class="summary"><span>完成进度</span><span class="numbers"><b>{done}</b> / {rows.length}</span></div>
    <progress max={rows.length || 1} value={done} aria-label="本文待办完成进度"></progress>
    <div class="filters" role="group" aria-label="筛选待办" bind:this={filtersBar}>
      {#each filters as f (f.id)}
        <button aria-pressed={f.id === filter} onclick={() => selectFilter(f.id)}>{f.title}</button>
      {/each}
    </div>
  </div>
  <div class="task-list" aria-label="待办列表">
    {#each shown as task, index (task.marker)}
      {#if index === 0 || shown[index - 1].sectionAt !== task.sectionAt}
        <h3 title={task.section}>{task.section}</h3>
      {/if}
      <div class="row" class:done={task.done}>
        {#if editable}
          <button class="box-hit" role="checkbox" aria-checked={task.done}
            aria-label={'标记' + task.title + (task.done ? '为待完成' : '为已完成')}
            onclick={() => act(task, true)}><span class="mark">{#if task.done}<Icon name="check" size={11} />{/if}</span></button>
        {:else}
          <span class="box-hit" aria-hidden="true"><span class="mark">{#if task.done}<Icon name="check" size={11} />{/if}</span></span>
        {/if}
        <button class="locate" aria-label={task.title + '，' + (task.done ? '已完成' : '待完成') + '，跳转到第 ' + task.line + ' 行'}
          title={task.title + ' · 第 ' + task.line + ' 行'} onclick={() => act(task, false)}>
          <span class="label">{task.title}</span><span class="line">L{task.line}</span>
        </button>
      </div>
    {:else}
      <div class="empty">
        <strong>{!rows.length ? '本文还没有待办' : filter === 'done' ? '还没有已完成的事项' : '本文待办已全部完成'}</strong>
        <p>{!rows.length ? '在 Markdown 列表里写一行 - [ ] 事项，就会出现在这里。' : '可以切换上方筛选，查看其他事项。'}</p>
      </div>
    {/each}
    {#if filtered.length > limit}<button class="more" onclick={() => limit += batch}>再显示 {Math.min(batch, filtered.length - limit)} 项</button>{/if}
  </div>
  <footer><Icon name={editable ? 'pencil' : 'bookmark'} size={12} /><span>{editable ? '勾选可撤销 · 点文字定位' : '只读清单 · 点文字定位'}</span></footer>
</section>

<style>
  .tasks { display:flex; flex-direction:column; flex:1; min-height:0; color:var(--text-primary); }
  header,.summary,.row,footer { display:flex; align-items:center; }
  header { gap:6px; padding:6px 10px; border-bottom:1px solid var(--separator); color:var(--text-secondary); }
  h2,h3,p { margin:0; }
  h2 { flex:1; font-size:13px; font-weight:600; color:var(--text-primary); }
  button { border:0; background:transparent; color:inherit; font:inherit; }
  .back { width:24px; height:24px; border-radius:var(--radius-sm); display:grid; place-items:center; }
  .back:hover,.box-hit:is(button):hover,.more:hover { background:var(--bg-hover); }
  .overview { padding:14px 12px 8px; }
  .summary { justify-content:space-between; gap:6px; font-size:11px; color:var(--text-secondary); }
  .numbers,.line { font-family:var(--font-code); font-variant-numeric:tabular-nums; }
  .numbers b { color:var(--text-primary); font-weight:600; }
  progress { display:block; width:100%; height:3px; border:0; appearance:none; margin:6px 0 12px; }
  progress::-webkit-progress-bar { border-radius:3px; background:var(--separator); }
  progress::-webkit-progress-value { border-radius:3px; background:var(--text-accent); }
  .filters { display:flex; padding:2px; border-radius:var(--radius-sm); border:1px solid var(--separator); }
  .filters button { flex:1; padding:3px 0; line-height:17px; font-size:11.5px; border-radius:3px; color:var(--text-secondary); }
  .filters button[aria-pressed=true] { color:var(--text-accent); background:var(--accent-soft); font-weight:600; }
  .filters button:not([aria-pressed=true]):hover { background:var(--bg-hover); }
  .task-list { min-height:0; flex:1; overflow:auto; padding:0 8px 10px; }
  h3 { font-size:11px; font-weight:600; color:var(--text-secondary); padding:10px 5px 4px; text-overflow:ellipsis; white-space:nowrap; overflow:hidden; }
  .row { border-radius:var(--radius-sm); align-items:flex-start; }
  .row:hover,.row:focus-within { background:var(--bg-hover); }
  .locate { display:flex; flex:1; align-items:baseline; gap:6px; min-width:0; min-height:30px; text-align:start; padding:5px 5px 5px 0; }
  .label { flex:1; min-width:0; overflow-wrap:anywhere; font-size:12.5px; line-height:20px; }
  .done .label { color:var(--text-secondary); }
  .line { font-size:10px; color:var(--text-secondary); white-space:nowrap; }
  .box-hit { flex:none; width:24px; height:30px; display:grid; place-items:center; border-radius:var(--radius-sm); }
  .mark { display:grid; place-items:center; width:12px; height:12px; border:1px solid var(--text-secondary); border-radius:3px; }
  .done .mark { color:var(--text-accent); border-color:currentColor; background:var(--accent-soft); }
  footer { flex:none; gap:6px; border-top:1px solid var(--separator); padding:8px 12px; font-size:11px; color:var(--text-secondary); }
  .empty { margin:16px 5px; font-size:12px; color:var(--text-secondary); line-height:1.6; }
  .empty strong { color:var(--text-primary); }
  .empty p { margin-top:4px; overflow-wrap:anywhere; }
  .more { width:100%; padding:6px; font-size:12px; border-radius:var(--radius-sm); color:var(--text-accent); }
  button:focus-visible { outline:2px solid var(--focus-ring); outline-offset:-2px; }
</style>
