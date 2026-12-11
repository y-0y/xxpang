import { app } from 'electron'
import { join } from 'node:path'

const APP_DIR = 'xxpang'

/**
 * User-editable configuration: `%APPDATA%\xxpang` on Windows,
 * `$XDG_CONFIG_HOME/xxpang` or `~/.config/xxpang` elsewhere.
 * `XXPANG_CONFIG_DIR` overrides it for tests and smoke runs.
 */
export function configDir(): string {
  const override = process.env.XXPANG_CONFIG_DIR
  if (override) return override
  if (process.platform === 'win32' && process.env.APPDATA) return join(process.env.APPDATA, APP_DIR)
  if (process.env.XDG_CONFIG_HOME) return join(process.env.XDG_CONFIG_HOME, APP_DIR)
  return join(app.getPath('home'), '.config', APP_DIR)
}

/** Disposable data (Chromium profile, logs). Kept apart from configuration. */
export function cacheDir(): string {
  const override = process.env.XXPANG_CACHE_DIR
  if (override) return override
  if (process.platform === 'win32' && process.env.LOCALAPPDATA) {
    return join(process.env.LOCALAPPDATA, APP_DIR)
  }
  if (process.platform === 'darwin') return join(app.getPath('home'), 'Library', 'Caches', APP_DIR)
  if (process.env.XDG_CACHE_HOME) return join(process.env.XDG_CACHE_HOME, APP_DIR)
  return join(app.getPath('home'), '.cache', APP_DIR)
}
