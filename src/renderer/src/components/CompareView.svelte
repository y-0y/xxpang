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
    if (!request) return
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
    <div class="viewer material" role="dialog" aria-label="比较版本" transition:scale={{ start: 0.97, duration: motion(170) }}>
      <header>
        <span class="title">比较</span>
        <span class="stats">
          {#if stats.changes === 0}
            两个版本内容相同
          {:else}
            <span class="added">+{stats.added}</span>
            <span class="removed">−{stats.removed}</span>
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
        <div class="col-title old" title={request.leftTitle}>{request.leftTitle}</div>
        <div class="col-title new" title={request.rightTitle}>{request.rightTitle}</div>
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
    height: 44px;
    padding: 0 10px 0 16px;
    border-bottom: 1px solid var(--separator);
  }

  .title {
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
    color: var(--text-tertiary);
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

  .columns {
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
    grid-template-columns: 44px 1fr 44px 1fr;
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
</style>
