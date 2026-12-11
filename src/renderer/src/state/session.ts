import type { SessionFile, SessionUpdate } from '../../../shared/ipc'
import { send } from '../lib/api'
import { app } from './app.svelte'
import { dataFormatOf, tabs, type TabMeta } from './tabs.svelte'
import { workspace } from './workspace.svelte'

function sessionFile(tab: TabMeta | null): SessionFile | null {
  const path = tabs.fileOf(tab)
  if (!path) return null
  return tab?.path && (/\.html?$/i.test(path) || dataFormatOf(path)) ? { path, asText: true } : path
}

/** Plain data only: it crosses IPC, which cannot clone reactive proxies. */
export function sessionSnapshot(): SessionUpdate {
  return {
    workspace: workspace.root,
    lastWorkspace: workspace.lastOpened,
    openFiles: tabs.list.flatMap((tab) => {
      const file = sessionFile(tab)
      return file ? [file] : []
    }),
    activeFile: sessionFile(tabs.active),
    expandedDirs: [...workspace.expanded],
    sidebarVisible: app.sidebarPinned,
    sidebarWidth: app.sidebarWidth,
    outlineVisible: app.outlinePinned,
    outlineWidth: app.outlineWidth,
    recentWorkspaces: [...workspace.recent],
    starredFiles: [...workspace.starred],
    folderIcons: { ...workspace.folderIcons },
    background: app.theme.background
  }
}

let timer: ReturnType<typeof setTimeout> | null = null
let latest: SessionUpdate | null = null

export function scheduleSessionSave(snapshot: SessionUpdate): void {
  latest = snapshot
  if (timer) clearTimeout(timer)
  timer = setTimeout(flushSession, 400)
}

export function flushSession(): void {
  if (timer) clearTimeout(timer)
  timer = null
  send('session:save', latest ?? sessionSnapshot())
  latest = null
}
