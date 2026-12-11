/**
 * The system-wide shortcut that shows or hides the window (Settings >
 * Shortcuts). Registration goes through `keys` (Electron's globalShortcut
 * in the app), so it can fail when another program already holds the key;
 * the outcome is kept for the settings page to show.
 */
import { toAccelerator } from '../shared/shortcuts'

export interface ShortcutStatus {
  spec: string
  ok: boolean
  error?: string
}

export interface ShortcutKeys {
  register: (accelerator: string, run: () => void) => boolean
  unregister: (accelerator: string) => void
}

export class WindowShortcut {
  private accelerator: string | null = null
  private current: ShortcutStatus = { spec: '', ok: true }

  constructor(
    private readonly keys: ShortcutKeys,
    private readonly run: () => void
  ) {}

  status(): ShortcutStatus {
    return this.current
  }

  apply(spec: string): ShortcutStatus {
    if (spec === this.current.spec && this.current.ok) return this.current
    this.release()
    if (!spec) return (this.current = { spec, ok: true })
    const accelerator = toAccelerator(spec)
    if (!accelerator) return (this.current = { spec, ok: false, error: '全局快捷键需要包含 Ctrl 或 Alt（或使用 F1–F24）' })
    let ok = false
    try {
      ok = this.keys.register(accelerator, this.run)
    } catch {
      ok = false
    }
    if (!ok) return (this.current = { spec, ok: false, error: '该快捷键已被其他程序占用，请换一个' })
    this.accelerator = accelerator
    return (this.current = { spec, ok: true })
  }

  release(): void {
    if (this.accelerator) this.keys.unregister(this.accelerator)
    this.accelerator = null
  }
}
