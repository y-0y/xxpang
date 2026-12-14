import { tick } from 'svelte'
import { app } from './app.svelte'
import { tabs } from './tabs.svelte'

// Window-local panel choice; the list itself always follows the current buffer.
export const documentTasks = $state({ active: false, focusRequest: 0 })

export function openDocumentTasks(): void {
  if (!app.settings.pluginDocumentTasks || !tabs.active?.markdown || tabs.active.viewer) return
  documentTasks.active = true
  app.outlineVisible = true
  documentTasks.focusRequest++
}

export function closeDocumentTasks(): void {
  documentTasks.active = false
  void tick().then(() => document.querySelector<HTMLElement>('.outline .task-entry')?.focus({ preventScroll: true }))
}
