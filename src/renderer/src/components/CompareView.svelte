<script lang="ts">
  import { tick } from 'svelte'
  import { fade, scale } from 'svelte/transition'
  import { diffStats, sideBySide, type DiffRow } from '../lib/line-diff'
  import { motion } from '../lib/motion'
  import { tooltip } from '../lib/tooltip'
  import { ui } from '../state/ui.svelte'
  import Icon from './Icon.svelte'

  /**
   * Two versions side by side: left the older (another file, or a saved
   * snapshot), right the current document. Unchanged stretches are folded
   * to a few lines of context; ↑/↓ (or F7 / Shift+F7) step through changes.
   */
  const CONTEXT = 3

  const request = $derived(ui.compare)
  const rows: DiffRow[] = $derived(request ? sideBySide(request.left, request.right) : [])
  const stats = $derived(diffStats(rows))
  /** Indices of rows that start a change block. */
  const changeStarts = $derived(rows.flatMap((row, i) => (row.kind !== 'equal' && (i === 0 || rows[i - 1].kind === 'equal') ? [i] : [])))

  let onlyChanges = $state(true)
  let expanded = $state(new Set<number>())
  let current = $state(-1)
  let body: HTMLDivElement | undefined = $state()
  let dialog: HTMLDivElement | undefined = $state()
  // A comparison is read-only. Keep tab navigation inside it, and return to
  // the original document or command when the comparison is dismissed.
  $effect(() => {
    const req = request
    if (!req) return
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    void tick().then(() => { if (ui.compare === req) dialog?.focus({ preventScroll: true }) })
    return () => { if (!ui.compare && previous?.isConnected) previous.focus({ preventScroll: true }) }
  })

  $effect(() => {
    // A new comparison starts folded, at its first change.
    void request
    expanded = new Set()
    onlyChanges = true
    current = -1
    void tick().then(() => (changeStarts.length ? goTo(0) : undefined))
  })

  type Item = { type: 'row'; row: DiffRow; index: number } | { type: 'fold'; from: number; count: number }

  /** Rows to draw: unchanged runs longer than the context are folded. */
  const items: Item[] = $derived.by(() => {
    if (!onlyChanges) return rows.map((row, index) => ({ type: 'row', row, index }))
    const near = new Set<number>()
    rows.forEach((row, i) => {
      if (row.kind === 'equal') return
      for (let j = Math.max(0, i - CONTEXT); j <= Math.min(rows.length - 1, i + CONTEXT); j++) near.add(j)
    })
    const out: Item[] = []
    for (let i = 0; i < rows.length; ) {
      if (near.has(i)) {
        out.push({ type: 'row', row: rows[i], index: i })
        i++
        continue
      }
      const from = i
      while (i < rows.length && !near.has(i)) i++
      if (expanded.has(from)) for (let j = from; j < i; j++) out.push({ type: 'row', row: rows[j], index: j })
      else out.push({ type: 'fold', from, count: i - from })
    }
    return out
  })

  function unfold(from: number) {
    expanded = new Set([...expanded, from])
  }

  async function goTo(n: number) {
    if (!changeStarts.length) return
    current = (n + changeStarts.length) % changeStarts.length
    await tick()
    body?.querySelector<HTMLElement>(`[data-row="${changeStarts[current]}"]`)?.scrollIntoView({ block: 'center' })
  }

  function close() {
    ui.compare = null
  }

  function onKeydown(event: KeyboardEvent) {
    if (!request || ui.alertRequest || event.isComposing) return
    if (event.key === 'Tab') {
      const controls = [...(dialog?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)') ?? [])]
      const n = controls.indexOf(document.activeElement as HTMLElement)
      if (controls.length && (n < 0 || (!event.shiftKey && n === controls.length - 1) || (event.shiftKey && n === 0))) {
        controls[event.shiftKey ? controls.length - 1 : 0].focus()
        event.preventDefault()
      }
      return
    }
    if (event.key === 'Escape') close()
    else if (event.key === 'ArrowDown' || (event.key === 'F7' && !event.shiftKey)) void goTo(current + 1)
    else if (event.key === 'ArrowUp' || (event.key === 'F7' && event.shiftKey)) void goTo(current - 1)
    else return
    event.preventDefault()
    event.stopPropagation()
  }
</script>

<svelte:window onkeydowncapture={onKeydown} />

{#if request}
  <div class="overlay" transition:fade={{ duration: motion(140) }}>
    <div class="viewer material" role="dialog" aria-modal="true" aria-label="比较版本" tabindex="-1" bind:this={dialog} transition:scale={{ start: 0.97, duration: motion(170) }}>
      <header>
        <span class="title"><Icon name="layers" size={16} />版本比较</span>
        <span class="stats" role="status">
          {#if stats.changes === 0}
            两个版本内容相同
          {:else}
            <span class="added" title="新增行数">+{stats.added}</span>
            <span class="removed" title="移除行数">−{stats.removed}</span>
            · {stats.changes} 处修改{current >= 0 ? `（第 ${current + 1} 处）` : ''}
          {/if}
        </span>
        <div class="tools">
          <button class="tool" aria-label="上一处修改" disabled={!stats.changes} use:tooltip={{ text: '上一处修改', keys: '↑ / Shift+F7' }} onclick={() => goTo(current - 1)}>
            <Icon name="chevron-up" size={15} />
          </button>
          <button class="tool" aria-label="下一处修改" disabled={!stats.changes} use:tooltip={{ text: '下一处修改', keys: '↓ / F7' }} onclick={() => goTo(current + 1)}>
            <Icon name="chevron-down" size={15} />
          </button>
          <label class="check">
            <input type="checkbox" bind:checked={onlyChanges} />
            只显示修改处
          </label>
          {#if request.restore}
            <button class="text-btn primary" onclick={() => request.restore?.run()}>{request.restore.label}</button>
          {/if}
          <button class="tool" aria-label="关闭" use:tooltip={{ text: '关闭', keys: 'Esc' }} onclick={close}>
            <Icon name="x" size={14} />
          </button>
        </div>
      </header>
      <div class="columns">
        <div class="col-title old" title={request.leftTitle}><span class="folio" aria-hidden="true">A</span>{request.leftTitle}</div>
        <div class="col-title new" title={request.rightTitle}><span class="folio" aria-hidden="true">B</span>{request.rightTitle}</div>
      </div>
      <div class="body" bind:this={body}>
        {#each items as item (item.type === 'row' ? `r${item.index}` : `f${item.from}`)}
          {#if item.type === 'fold'}
            <button class="fold" onclick={() => unfold(item.from)}>
              <Icon name="chevron-down" size={12} /> 展开 {item.count} 行相同内容
            </button>
          {:else}
            {@const row = item.row}
            <div class="row {row.kind}" class:current={changeStarts[current] === item.index} data-row={item.index}>
              <span class="num">{row.leftLine ?? ''}</span>
              <span class="cell left">
                {#each row.left ?? [] as part, p (p)}{#if part.changed && row.kind === 'change'}<mark class="del">{part.text}</mark>{:else}{part.text}{/if}{/each}
              </span>
              <span class="num">{row.rightLine ?? ''}</span>
              <span class="cell right">
                {#each row.right ?? [] as part, p (p)}{#if part.changed && row.kind === 'change'}<mark class="ins">{part.text}</mark>{:else}{part.text}{/if}{/each}
              </span>
            </div>
          {/if}
        {/each}
      </div>
    </div>
  </div>
{/if}

<style>
  .overlay {
    position: fixed;
    inset: 0;
    z-index: 70;
    display: grid;
    place-items: center;
    background: var(--overlay);
  }

  .viewer {
    display: flex;
    flex-direction: column;
    width: calc(100vw - 48px);
    height: calc(100vh - 56px);
    overflow: hidden;
    border-radius: 14px;
  }

  header {
    display: flex;
    align-items: center;
    gap: 14px;
    flex: none;
    min-height: 44px;
    padding: 6px 10px 6px 16px;
    box-sizing: border-box;
    border-bottom: 1px solid var(--separator);
  }

  .title {
    display: inline-flex; align-items: center; gap: 7px; flex: none;
    font-size: 13px;
    font-weight: 600;
    color: var(--text-bright);
  }

  .stats {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    font-size: 12px;
    white-space: nowrap;
    text-overflow: ellipsis;
    color: var(--text-secondary);
  }

  .added {
    font-weight: 600;
    color: var(--success);
  }

  .removed {
    margin-left: 4px;
    font-weight: 600;
    color: var(--danger);
  }

  .tools {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .tool {
    display: grid;
    place-items: center;
    width: 28px;
    height: 26px;
    padding: 0;
    border: none;
    border-radius: 6px;
    color: var(--text-secondary);
    background: transparent;
  }

  .tool:hover:not(:disabled),
  .text-btn:hover {
    color: var(--text-primary);
    background: var(--bg-hover);
  }

  .tool:disabled {
    opacity: 0.35;
  }

  .check {
    display: flex;
    align-items: center;
    gap: 5px;
    margin: 0 6px;
    font-size: 12px;
    color: var(--text-secondary);
    user-select: none;
  }

  .text-btn {
    height: 26px;
    padding: 0 12px;
    border: none;
    border-radius: 6px;
    font-size: 12px;
    color: var(--text-secondary);
    background: transparent;
  }

  .text-btn.primary {
    font-weight: 600;
    color: var(--text-on-accent);
    background: var(--accent);
  }

  .text-btn.primary:hover {
    color: var(--text-on-accent);
    background: color-mix(in srgb, var(--accent) 85%, black);
  }

  .viewer { outline: none; }
  .viewer :is(button,input):focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
  .folio {
    display: inline-grid; place-items: center; width: 19px; height: 19px;
    margin-right: 7px; border: 1px solid var(--border-control); border-radius: 4px;
    font: 600 11px/1 var(--font-code); color: var(--text-secondary);
    background: var(--bg-elevated);
  }
  .columns {
    background: var(--bg-toolbar);
    display: grid;
    grid-template-columns: 1fr 1fr;
    flex: none;
    border-bottom: 1px solid var(--separator);
  }

  .col-title {
    overflow: hidden;
    padding: 6px 16px;
    font-size: 12px;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-secondary);
  }

  .col-title.old {
    border-right: 1px solid var(--separator);
  }

  .body {
    flex: 1;
    overflow: auto;
    font-family: var(--font-code);
    font-size: 12.5px;
    line-height: 1.6;
  }

  .row {
    display: grid;
    grid-template-columns: 44px minmax(0,1fr) 44px minmax(0,1fr);
    min-height: 1.6em;
  }

  .num {
    padding-right: 8px;
    text-align: right;
    font-variant-numeric: tabular-nums;
    color: var(--text-tertiary);
    user-select: none;
  }

  .cell {
    padding: 0 12px 0 6px;
    white-space: pre-wrap;
    word-break: break-word;
    color: var(--text-primary);
  }

  .cell.left {
    border-right: 1px solid var(--separator);
  }

  .row.delete .left,
  .row.change .left {
    background: color-mix(in srgb, var(--danger) 10%, transparent);
  }

  .row.insert .right,
  .row.change .right {
    background: color-mix(in srgb, var(--success) 12%, transparent);
  }

  .row.current {
    box-shadow: inset 3px 0 0 var(--accent);
  }

  mark {
    border-radius: 3px;
    color: inherit;
  }

  mark.del {
    background: color-mix(in srgb, var(--danger) 32%, transparent);
    text-decoration: line-through;
    text-decoration-color: color-mix(in srgb, var(--danger) 60%, transparent);
  }

  mark.ins {
    background: color-mix(in srgb, var(--success) 34%, transparent);
  }

  .fold {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    width: 100%;
    height: 26px;
    border: none;
    border-top: 1px dashed var(--separator);
    border-bottom: 1px dashed var(--separator);
    font-family: var(--font-ui);
    font-size: 11.5px;
    color: var(--text-tertiary);
    background: color-mix(in srgb, var(--bg-hover) 50%, transparent);
  }

  .fold:hover {
    color: var(--text-primary);
    background: var(--bg-hover);
  }
  @media (max-width: 650px) {
    .viewer { width: calc(100vw - 16px); height: calc(100vh - 24px); }
    header { flex-wrap: wrap; gap: 3px 10px; padding: 6px 10px; }
    .tools { flex-wrap: wrap; }
    .stats { flex-basis: 50%; }
    .row { grid-template-columns: 28px minmax(0,1fr) 28px minmax(0,1fr); }
    .num { padding-right: 3px; }
    .col-title { padding-inline: 6px; }
  }
</style>
