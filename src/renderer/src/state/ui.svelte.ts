import type { ReadingStatus } from '../../../shared/reading-status'
import type { IconName } from '../components/Icon.svelte'
/** Transient UI: toasts, the picker, the name prompt and the context menu. */

export type ToastKind = 'info' | 'success' | 'warning' | 'error'

export interface Toast {
  id: number
  kind: ToastKind
  message: string
  /** Optional button, e.g. Undo; clicking it also dismisses the toast. */
  action?: ToastAction
}

export interface ToastAction {
  label: string
  run: () => void
}

export interface PickerItem {
  /** Display group and alternate search terms (e.g. English command names). */
  group?: string
  aliases?: string[]
  id: string
  label: string
  detail?: string
  /** Optional ordered outline shown below a selected note template. */
  outlinePreview?: string[]
  hint?: string
  /** Character ranges of `label` to highlight (search matches). */
  highlights?: [number, number][]
}

export interface PickerRequest {
  placeholder: string
  items: PickerItem[] | (() => Promise<PickerItem[]>)
  /**
   * Live search: called (debounced) as the query changes; its results are
   * shown as they are, instead of fuzzy-filtering `items`.
   */
  search?: (query: string) => Promise<PickerItem[]>
  /** Match against label + detail as a path, preferring the label. */
  matchPaths?: boolean
  initialId?: string
  emptyText?: string
  onPick: (item: PickerItem) => void
  onHighlight?: (item: PickerItem | null) => void
  onCancel?: () => void
}

export interface PromptRequest {
  title: string
  value: string
  placeholder?: string
  confirmLabel: string
  validate?: (value: string) => string
  submit?: (value: string) => Promise<string>
  selectRange?: [number, number]
  resolve: (value: string | null) => void
}

export interface MenuItem {
  label: string
  icon?: IconName
  hint?: string
  danger?: boolean
  /** Set for choices: true marks the current one with a dot. */
  checked?: boolean
  run: () => void
}

/** A row of side-by-side choices, e.g. a file's reading status; picking the checked one clears it. */
export interface MenuChoiceRow {
  label: string
  /** `glyph` draws a reading-status icon before the label. */
  choices: { id: string; label: string; checked: boolean; glyph?: ReadingStatus }[]
  pick: (id: string | null) => void
}

export type MenuEntry = MenuItem | MenuChoiceRow | 'separator'

export interface AlertButton {
  id: string
  label: string
  /** primary: accent fill; danger: red fill; plain: neutral. */
  style?: 'primary' | 'danger' | 'plain'
}

export interface AlertRequest {
  message: string
  detail?: string
  /** Short list shown under the detail, e.g. unsaved file names. */
  items?: string[]
  icon?: 'app' | 'warning'
  buttons: AlertButton[]
  /** Focused when the alert opens; Enter activates it. */
  defaultId: string
  /** Returned for Escape or a click outside. */
  cancelId: string
  resolve: (id: string) => void
}

export interface ConfirmOptions {
  message: string
  detail?: string
  confirmLabel: string
  /** Red confirm button; Cancel stays the default so Enter is safe. */
  danger?: boolean
}

export type UnsavedChoice = 'save' | 'discard' | 'cancel'

export interface MenuRequest {
  x: number
  y: number
  items: MenuEntry[]
  presentation?: 'tabs'
}

export interface TooltipState {
  text: string
  keys?: string
  side?: 'below' | 'right'
  /** Centered lines and an arrow at the element. */
  arrow?: boolean
  rect: DOMRect
  owner: HTMLElement
}

/** Two versions shown side by side (file comparison, version history). */
export interface CompareRequest {
  leftTitle: string
  rightTitle: string
  left: string
  right: string
  /** Offered for history snapshots: make the left version current. */
  restore?: { label: string; run: () => void }
}

const DEFAULT_TIMEOUT: Record<ToastKind, number> = { info: 3500, success: 2500, warning: 7000, error: 9000 }

class UiStore {
  imagePreviewOpen = $state(false)
  toasts = $state<Toast[]>([])
  picker = $state.raw<PickerRequest | null>(null)
  folderIconTarget = $state<string | null>(null)
  prompt = $state.raw<PromptRequest | null>(null)
  menu = $state.raw<MenuRequest | null>(null)
  /** The Aa format panel, opened below the point (x, y). */
  formatPanel = $state.raw<{ x: number; y: number } | null>(null)
  tooltip = $state.raw<TooltipState | null>(null)
  alertRequest = $state.raw<AlertRequest | null>(null)
  exportTabId = $state<string | null>(null)
  compare = $state.raw<CompareRequest | null>(null)
  settingsOpen = $state(false)
  settingsPlugin = $state<string | null>(null)
  /** Sidebar folder under a file drag, highlighted as the import target. */
  dropDir = $state<string | null>(null)
  settingsSection = $state<'appearance' | 'background' | 'typography' | 'editor' | 'files' | 'shortcuts' | 'plugins' | 'advanced'>('appearance')
  private nextToast = 1
  private toastTimers = new Map<number, { timer: ReturnType<typeof setTimeout> | null; remaining: number; startedAt: number }>()

  toast(message: string, kind: ToastKind = 'info', timeoutMs?: number, action?: ToastAction): void {
    // Repeated identical messages refresh instead of stacking.
    for (const existing of this.toasts) {
      if (existing.message === message) this.clearToastTimer(existing.id)
    }
    this.toasts = this.toasts.filter((t) => t.message !== message)
    const id = this.nextToast++
    // Actionable toasts (e.g. Undo) stay long enough to notice and click comfortably.
    const duration = timeoutMs ?? (action ? Math.max(DEFAULT_TIMEOUT[kind], 7000) : DEFAULT_TIMEOUT[kind])
    this.toasts.push({ id, kind, message, action })
    if (this.toasts.length > 4) {
      const removed = this.toasts.shift()
      if (removed) this.clearToastTimer(removed.id)
    }
    this.startToastTimer(id, duration)
  }

  private clearToastTimer(id: number): void {
    const entry = this.toastTimers.get(id)
    if (entry?.timer) clearTimeout(entry.timer)
    this.toastTimers.delete(id)
  }

  private startToastTimer(id: number, delay: number): void {
    const timer = setTimeout(() => this.dismissToast(id), delay)
    this.toastTimers.set(id, { timer, remaining: delay, startedAt: Date.now() })
  }

  pauseToast(id: number): void {
    const entry = this.toastTimers.get(id)
    if (!entry || !entry.timer) return
    clearTimeout(entry.timer)
    entry.timer = null
    entry.remaining = Math.max(1200, entry.remaining - (Date.now() - entry.startedAt))
  }

  resumeToast(id: number): void {
    const entry = this.toastTimers.get(id)
    if (!entry || entry.timer) return
    this.startToastTimer(id, entry.remaining)
  }

  dismissToast(id: number): void {
    this.clearToastTimer(id)
    this.toasts = this.toasts.filter((t) => t.id !== id)
  }

  openPicker(request: PickerRequest): void {
    this.picker?.onCancel?.()
    this.picker = request
  }

  closePicker(): void {
    this.picker = null
  }

  ask(request: Omit<PromptRequest, 'resolve'>): Promise<string | null> {
    this.prompt?.resolve(null)
    return new Promise((resolve) => {
      this.prompt = { ...request, resolve }
    })
  }

  closePrompt(value: string | null): void {
    const prompt = this.prompt
    this.prompt = null
    prompt?.resolve(value)
  }

  /** In-app alert (replaces native message boxes). Resolves to a button id. */
  alert(request: Omit<AlertRequest, 'resolve'>): Promise<string> {
    // A newer alert cancels the one still open.
    this.alertRequest?.resolve(this.alertRequest.cancelId)
    return new Promise((resolve) => {
      this.alertRequest = { ...request, resolve }
    })
  }

  closeAlert(id: string): void {
    const request = this.alertRequest
    this.alertRequest = null
    request?.resolve(id)
  }

  async confirm(options: ConfirmOptions): Promise<boolean> {
    const id = await this.alert({
      message: options.message,
      detail: options.detail,
      icon: options.danger ? 'warning' : 'app',
      buttons: [
        { id: 'cancel', label: '取消' },
        { id: 'ok', label: options.confirmLabel, style: options.danger ? 'danger' : 'primary' }
      ],
      defaultId: options.danger ? 'cancel' : 'ok',
      cancelId: 'cancel'
    })
    return id === 'ok'
  }

  async confirmUnsaved(names: string[]): Promise<UnsavedChoice> {
    const single = names.length === 1
    const id = await this.alert({
      message: single ? `要保存对“${names[0]}”的修改吗？` : `有 ${names.length} 个文件尚未保存，要保存吗？`,
      detail: '如果不保存，你的修改将会丢失。',
      items: single ? undefined : names,
      icon: 'app',
      buttons: [
        { id: 'save', label: single ? '保存' : '全部保存', style: 'primary' },
        { id: 'discard', label: '不保存' },
        { id: 'cancel', label: '取消' }
      ],
      defaultId: 'save',
      cancelId: 'cancel'
    })
    return id as UnsavedChoice
  }

  showMenu(x: number, y: number, items: MenuEntry[], presentation?: MenuRequest['presentation']): void {
    this.menu = { x, y, items, presentation }
  }

  closeMenu(): void {
    this.menu = null
  }

  showFormatPanel(x: number, y: number): void {
    this.menu = null
    this.formatPanel = { x, y }
  }

  closeFormatPanel(): void {
    this.formatPanel = null
  }
}

export const ui = new UiStore()

