import { tick } from 'svelte'
import { NOTE_TEMPLATES, buildTemplateNote } from '../lib/note-templates'
import { tabs } from './tabs.svelte'
import { ui } from './ui.svelte'

export function chooseNoteTemplate(): void {
  const origin = document.activeElement instanceof HTMLElement ? document.activeElement : null
  ui.openPicker({
    placeholder: '从模板新建笔记…',
    items: NOTE_TEMPLATES.map(template => ({
      id: template.id, label: template.name, detail: template.purpose, aliases: template.aliases,
      outlinePreview: template.sections.map(([heading]) => heading)
    })),
    emptyText: '没有匹配的模板。试试“文献”“实验”或“组会”。',
    onPick(item) {
      const template = NOTE_TEMPLATES.find(t => t.id === item.id)
      if (template) tabs.newUntitled(buildTemplateNote(template))
    },
    onCancel() {
      if (document.activeElement?.closest('.picker')) void tick().then(() => {
        if (ui.picker) return
        if (origin?.isConnected && !origin.closest('.picker')) origin.focus({ preventScroll: true })
        else tabs.view?.focus()
      })
    }
  })
}
