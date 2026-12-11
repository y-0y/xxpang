import { READING_STATUSES, readingStatusKey, type ReadingStatus, type ReadingStatusMap } from '../../../shared/reading-status'
import { call, errorMessage, listen } from '../lib/api'
import { app } from './app.svelte'
import { ui, type MenuChoiceRow, type MenuEntry } from './ui.svelte'

let entries = $state.raw<ReadingStatusMap>({})

export function initializeReadingStatus(): void {
  let receivedUpdate = false
  listen('reading-status:changed', (next) => {
    receivedUpdate = true
    entries = next
  })
  void call('reading-status:list').then((initial) => {
    if (!receivedUpdate) entries = initial
  }, (error) => {
    if (app.settings.pluginReadingStatus) ui.toast(`无法读取阅读状态：${errorMessage(error)}`, 'error')
  })
}

export function readingStatusFor(path: string): ReadingStatus | undefined {
  return app.settings.pluginReadingStatus ? entries[readingStatusKey(path, app.info.platform === 'win32')] : undefined
}

function setReadingStatus(path: string, status: ReadingStatus | null): void {
  void call('reading-status:set', path, status).catch((error) => ui.toast(`无法保存阅读状态：${errorMessage(error)}`, 'error'))
}

function statusRow(path: string): MenuChoiceRow {
  const selected = readingStatusFor(path)
  return {
    label: '阅读状态',
    choices: (Object.keys(READING_STATUSES) as ReadingStatus[]).map((id) => ({ id, label: READING_STATUSES[id], checked: id === selected, glyph: id })),
    pick: (id) => setReadingStatus(path, id as ReadingStatus | null)
  }
}

/** The status choices as a small menu beside `anchor` (the ribbon button), for the file `path`. */
export function openReadingStatus(path: string, anchor: Element | null = null): void {
  const box = anchor?.getBoundingClientRect()
  ui.showMenu(box ? box.right + 6 : window.innerWidth / 2 - 130, box ? box.top : 120, [statusRow(path)])
}

export function readingStatusMenu(path: string): MenuEntry[] {
  return app.settings.pluginReadingStatus ? ['separator', statusRow(path)] : []
}
