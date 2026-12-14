import type { DraftInfo } from '../../../shared/drafts'
import { call, errorMessage } from '../lib/api'
import { tabs } from './tabs.svelte'
import { ui } from './ui.svelte'

let working = false

export async function offerDraftRecovery(silent: boolean): Promise<void> {
  if (working) return
  working = true
  try {
    const items = await call('drafts:list')
    if (!items.length) {
      if (!silent) ui.toast('没有待恢复的草稿。恢复列表在主窗口中显示。', 'info')
      return
    }
    if (silent && await ui.alert({
      message: '发现上次未保存的草稿', detail: '查看后可选择恢复为新标签，不会覆盖原文件。也可以稍后在命令面板中打开。',
      items: items.slice(0, 6).map(x => x.title), buttons: [{ id: 'later', label: '稍后' }, { id: 'list', label: '查看草稿（' + items.length + '）', style: 'primary' }],
      defaultId: 'list', cancelId: 'later'
    }) !== 'list') return
    ui.openPicker({
      placeholder: '选择要处理的恢复草稿…', items: items.map(x => ({ id: x.id, label: x.title,
        detail: [x.savedAt ? new Date(x.savedAt).toLocaleString() : '', x.sourcePath ?? '未命名文档'].filter(Boolean).join(' · ') })),
      onPick: selected => {
        const item = items.find(x => x.id === selected.id)
        if (item) void act(item)
      }
    })
  } catch (e) { ui.toast('无法列出恢复草稿：' + errorMessage(e), 'warning') }
  finally { working = false }
}

async function act(item: DraftInfo): Promise<void> {
  try {
    const choice = await ui.alert({
      message: item.title, detail: item.sourcePath ?? '原文档未保存到磁盘。', cancelId: 'later', defaultId: 'restore',
      buttons: [{ id: 'restore', label: '恢复为新标签', style: 'primary' },
        ...(item.sourcePath ? [{ id: 'compare', label: '与磁盘文件对比' }] : []),
        { id: 'discard', label: '丢弃恢复副本', style: 'danger' }, { id: 'later', label: '稍后' }]
    })
    if (choice === 'discard') {
      if (await ui.confirm({ message: '永久丢弃这份恢复副本？', detail: item.title, confirmLabel: '丢弃副本', danger: true }))
        await call('drafts:discard', item.id)
    } else if (choice === 'restore' || choice === 'compare') {
      const content = await call('drafts:read', item.id)
      if (choice === 'restore') await tabs.restoreDraft(item.id, content)
      else if (content.sourcePath) {
        const disk = await call('fs:read', content.sourcePath)
        ui.compare = { leftTitle: '磁盘上的版本', left: disk.text.replace(/\r\n?/g, '\n'), rightTitle: '未保存的草稿', right: content.text }
      }
    }
  } catch (e) { ui.toast('未能处理恢复草稿：' + errorMessage(e), 'error') }
}
