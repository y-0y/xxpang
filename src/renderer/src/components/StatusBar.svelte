<script lang="ts">
  import { tabs } from '../state/tabs.svelte'
  import { workspace } from '../state/workspace.svelte'

  const tab = $derived(tabs.active)
  const status = $derived.by(() => {
    if (!tab) return null
    if (tab.saving) return { text: '正在保存…', kind: 'saving' }
    if (tab.missing) return { text: '文件已在磁盘上删除', kind: 'warn' }
    if (tab.conflict) return { text: '磁盘上的文件已更改', kind: 'warn' }
    if (tab.dirty) return { text: tab.path ? '已编辑' : '未保存', kind: 'dirty' }
    return { text: tab.path ? '已保存' : '', kind: 'saved' }
  })
  const MODE_LABEL = { edit: '', reading: '阅读模式', source: '源码模式' } as const
  const words = $derived(
    tabs.stats.selectedWords > 0
      ? `已选 ${tabs.stats.selectedWords.toLocaleString()} / ${tabs.stats.words.toLocaleString()} 字`
      : `${tabs.stats.words.toLocaleString()} 字`
  )
</script>

{#if tab?.viewer}
  <footer class="statusbar">
    <div class="group">
      <span class="badge">{tab.viewer.type === 'web' ? '网页视图' : tab.viewer.type === 'html' ? 'HTML 查看器' : tab.viewer.type === 'data' ? '数据查看器' : tab.viewer.type === 'graph' ? '关系图谱' : 'PDF 阅读器'}</span>
      {#if tab.viewer.type === 'web' && tab.viewer.loading}<span>正在加载…</span>{/if}
    </div>
    <div class="group">
      <span class="ellipsis">{tab.viewer.type === 'web' ? tab.viewer.url : tab.viewer.type === 'graph' ? (workspace.root ?? '') : tab.viewer.path}</span>
    </div>
  </footer>
{:else if tab}
  <footer class="statusbar">
    <div class="group">
      {#if status?.text}<span class="save-state" data-kind={status.kind} title={status.text}>{status.text}</span>{/if}
      {#if tab.markdown && MODE_LABEL[tab.mode]}<span class="badge">{MODE_LABEL[tab.mode]}</span>{/if}
    </div>
    <div class="group">
      <span class="cursor-position">第 {tabs.stats.line} 行，第 {tabs.stats.column} 列</span>
      {#if tabs.stats.selections > 1}<span>{tabs.stats.selections} 个光标</span>{/if}
      <span class="word-count">{words}</span>
      <span class="document-detail">{tab.language}</span>
      <span class="document-detail">{tab.eol === '\r\n' ? 'CRLF' : 'LF'}</span>
    </div>
  </footer>
{/if}

<style>
  .statusbar {
    container-type: inline-size;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex: none;
    height: var(--statusbar-height);
    padding: 0 16px;
    font-size: 11px;
    color: var(--text-tertiary);
    background: var(--bg-toolbar);
    border-top: 1px solid var(--separator);
    font-variant-numeric: tabular-nums;
    user-select: none;
  }

  .group {
    display: flex;
    align-items: center;
    gap: clamp(7px, 1.3cqw, 14px);
    min-width: 0;
    white-space: nowrap;
  }

  .save-state {
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .save-state::before {
    display: inline-block;
    content: '';
    width: 5px;
    height: 5px;
    margin-right: 6px;
    vertical-align: 2px;
    border-radius: 50%;
    background: currentColor;
  }

  .save-state[data-kind="saved"]::before {
    background: var(--text-accent);
  }

  .group + .group {
    overflow: hidden;
  }

  @container (max-width: 410px) {
    .document-detail {
      display: none;
    }
  }

  @container (max-width: 265px) {
    .cursor-position,
    .word-count {
      display: none;
    }
  }

  .save-state[data-kind="dirty"]::before, .save-state[data-kind="saving"]::before {
    background: transparent;
    border: 1px solid currentColor;
  }

  .save-state[data-kind="warn"] {
    color: var(--warning);
  }

  .ellipsis {
    max-width: 60vw;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .badge {
    flex: none;
    padding: 0 6px;
    border-radius: 4px;
    line-height: 16px;
    color: var(--text-secondary);
    background: var(--paper-well);
    box-shadow: inset 0 0 0 1px var(--separator);
  }
</style>
