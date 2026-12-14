/**
 * Interface scale: the whole window is zoomed so text and buttons keep a
 * comfortable size on large monitors that run Windows at 100% scaling.
 *
 * "auto" reads the logical (DIP) resolution of the display the window is on.
 * A laptop at 150% scaling or a 1080p monitor reports about 1700-1920 DIP and
 * stays at 100%; a 1440p monitor at 100% (2560 DIP) gets 125%; 4K at 100%
 * gets 150%. Windows' own display scaling is respected, never doubled.
 */
import { screen, type BrowserWindow } from 'electron'
import type { UiScaleState } from '../shared/ipc'
import type { UiScale } from '../shared/settings'
import { effectiveUiScale } from '../shared/ui-scale'

export type { UiScaleState }

/** Keeps one window's zoom in line with the preference and its current display. */
export class UiScaleController {
  private preference: UiScale = 'auto'
  private window: BrowserWindow | null = null
  private applied = 0
  private readonly onDisplayChange = () => this.apply()

  constructor(
    private readonly titleBarHeight: number,
    private readonly onChange: (state: UiScaleState) => void
  ) {}

  attach(window: BrowserWindow): void {
    this.window = window
    this.applied = 0
    screen.on('display-metrics-changed', this.onDisplayChange)
    screen.on('display-added', this.onDisplayChange)
    screen.on('display-removed', this.onDisplayChange)
    // Chromium can reset zoom on load; moving to another monitor changes "auto".
    window.webContents.on('did-finish-load', () => {
      this.applied = 0
      this.apply()
    })
    window.on('moved', () => this.apply())
    window.on('maximize', () => this.apply())
    window.on('closed', () => {
      this.window = null
      screen.off('display-metrics-changed', this.onDisplayChange)
      screen.off('display-added', this.onDisplayChange)
      screen.off('display-removed', this.onDisplayChange)
    })
    this.apply()
  }

  setPreference(preference: UiScale): void {
    this.preference = preference
    this.apply()
  }

  state(): UiScaleState {
    return { factor: this.applied || this.compute(), auto: this.preference === 'auto' }
  }

  private compute(): number {
    const window = this.window
    if (!window || window.isDestroyed()) return 1
    return effectiveUiScale(this.preference, screen.getDisplayMatching(window.getBounds()).size)
  }

  private apply(): void {
    const window = this.window
    if (!window || window.isDestroyed()) return
    const factor = this.compute()
    if (factor === this.applied) return
    this.applied = factor
    window.webContents.setZoomFactor(factor)
    // The toolbar grows with the zoom; the native caption buttons must match it.
    const height = Math.round((this.titleBarHeight + 1) * factor) - 1
    try {
      if (process.platform === 'darwin') window.setWindowButtonPosition({ x: 14, y: Math.round(13 + (height - this.titleBarHeight) / 2) })
      else if (process.platform !== 'win32') window.setTitleBarOverlay({ height })
    } catch {
      // The window was created without an overlay.
    }
    this.onChange(this.state())
  }
}
