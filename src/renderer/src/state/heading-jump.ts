import { tick } from 'svelte'
import { headingChoices } from '../lib/heading-choices'
import { app } from './app.svelte'
import { tabs } from './tabs.svelte'
import { ui } from './ui.svelte'

/** Open on demand; never read a file or redirect a result into another tab. */
export function openHeadingJump(): void {
  const tab = tabs.active
  if (!tab?.markdown || tab.viewer || ui.alertRequest || ui.prompt || ui.settingsOpen || ui.compare || ui.exportTabId || ui.folderIconTarget) return
  const original = tabs.stateOf(tab.id)?.doc
  if (!original) return
  const headings = tabs.headingsFor(tab.id)
  const origin = document.activeElement instanceof HTMLElement ? document.activeElement : null
  ui.openPicker({
    placeholder: '跳转到本文标题…',
    items: headingChoices(headings),
    emptyText: headings.length ? '没有匹配的标题，试试上级章节名。' : '本文没有标题。在 Markdown 中，标题以 # 开头，或使用标题下划线。',
    onPick(item) {
      if (tabs.activeId !== tab.id) return
      if (tabs.stateOf(tab.id)?.doc !== original) {
        ui.toast('正文已更新，请重新选择标题。')
        return
      }
      if (app.floatingPanel === 'outline') app.floatingPanel = null
      tabs.revealOffset(Number(item.id))
    },
    onCancel() {
      // Escape restores focus; clicking something else should not steal it back.
      if (document.activeElement?.closest('.picker')) void tick().then(() => {
        if (tabs.activeId !== tab.id || ui.picker) return
        if (origin?.isConnected && !origin.closest('.picker')) origin.focus({ preventScroll: true })
        else tabs.view?.focus()
      })
    }
  })
}
