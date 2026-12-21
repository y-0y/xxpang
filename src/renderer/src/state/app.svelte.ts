import type { AppInfo, UiScaleState } from '../../../shared/ipc'
import { DEFAULT_SETTINGS, type Settings } from '../../../shared/settings'
import { call, errorMessage } from '../lib/api'
import { withAccent } from '../theme/accent'
import { findTheme, THEMES, type ThemeSpec } from '../theme/themes'
import { ui } from './ui.svelte'

const darkQuery = matchMedia('(prefers-color-scheme: dark)')
export const RIBBON_WIDTH = 44
const MIN_DOCUMENT_WIDTH = 420
const MIN_SIDEBAR_WIDTH = 180

class AppStore {
  info = $state<AppInfo>({ platform: 'win32', isDev: false, smoke: false })
  settings = $state<Settings>({ ...DEFAULT_SETTINGS })
  /** The interface zoom the main process applied (see src/main/ui-scale.ts). */
  uiScale = $state<UiScaleState>({ factor: 1, auto: true })
  systemDark = $state(darkQuery.matches)
  viewportWidth = $state(window.innerWidth)
  sidebarPinned = $state(true)
  sidebarWidth = $state(256)
  outlinePinned = $state(false)
  outlineWidth = $state(240)
  floatingPanel = $state<'sidebar' | 'outline' | null>(null)
  sidebarMaxDockWidth = $derived(this.viewportWidth - RIBBON_WIDTH - MIN_DOCUMENT_WIDTH)
  sidebarFloating = $derived(this.sidebarMaxDockWidth < MIN_SIDEBAR_WIDTH)
  sidebarMaxWidth = $derived(this.sidebarFloating ? Math.max(MIN_SIDEBAR_WIDTH, this.viewportWidth - RIBBON_WIDTH - 40) : this.sidebarMaxDockWidth)
  dockedSidebarWidth = $derived(this.sidebarPinned && !this.sidebarFloating
    ? Math.min(this.sidebarWidth, this.sidebarMaxDockWidth) : 0)
  outlineFloating = $derived(this.sidebarMaxDockWidth - this.dockedSidebarWidth < this.outlineWidth)

  get sidebarVisible(): boolean {
    return this.sidebarFloating ? this.floatingPanel === 'sidebar' : this.sidebarPinned
  }

  set sidebarVisible(visible: boolean) {
    if (this.sidebarFloating) {
      if (visible || this.sidebarVisible) this.floatingPanel = visible ? 'sidebar' : null
    } else {
      this.sidebarPinned = visible
    }
  }

  get outlineVisible(): boolean {
    return this.outlineFloating ? this.floatingPanel === 'outline' : this.outlinePinned
  }

  set outlineVisible(visible: boolean) {
    if (this.outlineFloating) {
      if (visible || this.outlineVisible) this.floatingPanel = visible ? 'outline' : null
    } else {
      this.outlinePinned = visible
    }
  }
  /** What the sidebar shows: the folder's files, or the notes (see state/notes). */
  sidebarView = $state<'files' | 'notes'>('files')
  /** Page of the files view: the tree, or full-text search. */
  sidebarTab = $state<'files' | 'search'>('files')
  /** Full-text search query; kept while the search page is hidden. */
  searchQuery = $state('')
  /** Bumped to focus the search field. */
  searchFocus = $state(0)
  /** Folder the notes live in, once known. */
  notesDir = $state<string | null>(null)
  /** Inactive windows draw gray traffic lights and muted selections, like macOS. */
  windowFocused = $state(document.hasFocus())
  /** Theme shown temporarily while browsing the theme picker. */
  previewThemeId = $state<string | null>(null)
  /** Drag token stays local to the source. Other windows only enable their drop zones. */
  tabDragToken = $state<string | null>(null)
  tabDropZones = $state(false)
  /** True once the startup session has been restored. */
  ready = $state(false)

  isMac = $derived(this.info.platform === 'darwin')
  isDark = $derived(
    this.settings.appearance === 'auto' ? this.systemDark : this.settings.appearance === 'dark'
  )
  theme: ThemeSpec = $derived.by(() => {
    const preview = this.previewThemeId && THEMES.find((theme) => theme.id === this.previewThemeId)
    const theme = preview || findTheme(this.isDark ? this.settings.darkTheme : this.settings.lightTheme, this.isDark)
    return withAccent(theme, this.settings.accentColor)
  })

  constructor() {
    darkQuery.addEventListener('change', (event) => {
      this.systemDark = event.matches
    })
    window.addEventListener('focus', () => (this.windowFocused = true))
    window.addEventListener('blur', () => (this.windowFocused = false))
  }

  private pendingPatch: Partial<Settings> = {}
  private pendingWaiters: (() => void)[] = []
  private saveTimer: ReturnType<typeof setTimeout> | null = null
  private latestWrite = Promise.resolve()
  private settingsRevision = 0

  /**
   * Applies immediately so the UI responds, then persists through
   * settings.yaml. Rapid changes (dragging a slider) are merged into one
   * write once they settle.
   */
  updateSettings(patch: Partial<Settings>, delayMs = 0): Promise<void> {
    this.settingsRevision++
    this.settings = { ...this.settings, ...patch }
    this.pendingPatch = { ...this.pendingPatch, ...patch }
    if (this.saveTimer) clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => void this.flushSettings(), delayMs)
    return new Promise((resolve) => this.pendingWaiters.push(resolve))
  }

  /** Finishes a debounced settings change even when the window is closing. */
  flushSettings(): Promise<void> {
    if (!this.saveTimer) return this.latestWrite
    clearTimeout(this.saveTimer)
    this.saveTimer = null
    const patch = this.pendingPatch
    const waiters = this.pendingWaiters.splice(0)
    const revision = this.settingsRevision
    this.pendingPatch = {}
    this.latestWrite = call('settings:update', patch).then(
      (saved) => {
        if (revision === this.settingsRevision) this.settings = saved
      },
      (error) => ui.toast(`Couldn't save settings: ${errorMessage(error)}`, 'error')
    ).finally(() => {
      for (const resolve of waiters) resolve()
    })
    return this.latestWrite
  }
}

export const app = new AppStore()
