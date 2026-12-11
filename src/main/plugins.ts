/**
 * Main-process side of the built-in plugins.
 *
 * Web view: pages run in <webview> guests that are locked down here, never
 * in the app's own renderer: no preload, no Node, sandboxed, their own
 * session, http(s) only, permissions denied.
 *
 * PDF reader: pdf.js asset files (CMaps, standard fonts, wasm decoders) are
 * served through a small read-only protocol, and PDFs are read as bytes.
 */
import { app, type BrowserWindow, session, shell, type WebContents } from 'electron'
import { promises as fs } from 'node:fs'
import { extname, join } from 'node:path'
import type { ForwardedKey } from '../shared/ipc'
import { FsError } from './fs-service'

export const WEB_PARTITION = 'persist:xxpang-web'
export const ASSET_SCHEME = 'xxpang-asset'
export const MAX_PDF_BYTES = 512 * 1024 * 1024

const WEB_URL = /^https?:\/\//i

/** Locks down every <webview> the window attaches. */
export function secureWebviews(window: BrowserWindow, forwardKey: (key: ForwardedKey) => void): void {
  window.webContents.on('will-attach-webview', (event, prefs, params) => {
    delete prefs.preload
    prefs.nodeIntegration = false
    prefs.nodeIntegrationInSubFrames = false
    prefs.contextIsolation = true
    prefs.sandbox = true
    prefs.webSecurity = true
    prefs.allowRunningInsecureContent = false
    params.partition = WEB_PARTITION
    if (!WEB_URL.test(params.src ?? '') && params.src !== 'about:blank') event.preventDefault()
  })
  window.webContents.on('did-attach-webview', (_event, guest) => secureGuest(guest, forwardKey))

  const web = session.fromPartition(WEB_PARTITION)
  web.setPermissionRequestHandler((_contents, permission, callback) =>
    callback(permission === 'fullscreen' || permission === 'clipboard-sanitized-write')
  )
}

function secureGuest(guest: WebContents, forwardKey: (key: ForwardedKey) => void): void {
  // Pop-ups open in the same tab instead of new windows.
  guest.setWindowOpenHandler(({ url }) => {
    if (WEB_URL.test(url)) void guest.loadURL(url)
    return { action: 'deny' }
  })
  const guard = (event: Electron.Event, url: string) => {
    if (WEB_URL.test(url)) return
    event.preventDefault()
    if (/^mailto:/i.test(url)) void shell.openExternal(url)
  }
  guest.on('will-navigate', guard)
  guest.on('will-redirect', guard)

  // App shortcuts (close tab, switch tab, palette…) keep working while a
  // page has focus; editing keys stay with the page.
  guest.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return
    const mod = input.control || input.meta
    const pageKey = mod && !input.shift && /^[acvxyz]$/i.test(input.key)
    if ((mod && !pageKey) || input.key === 'F1') {
      event.preventDefault()
      forwardKey({ key: input.key, ctrl: input.control, meta: input.meta, shift: input.shift, alt: input.alt })
    }
  })
}

/** Where pdf.js assets live: extraResources when packaged, node_modules in development. */
export function pdfAssetRoot(): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'pdfjs')
    : join(app.getAppPath(), 'node_modules', 'pdfjs-dist')
}

const ASSET_DIRS = new Set(['cmaps', 'standard_fonts', 'wasm', 'iccs'])

/** File path for `xxpang-asset://pdfjs/<dir>/<file>`, or null when not allowed. */
export function resolvePdfAsset(root: string, url: string): string | null {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return null
  }
  if (parsed.host !== 'pdfjs') return null
  const parts = decodeURIComponent(parsed.pathname).split('/').filter(Boolean)
  if (parts.length !== 2 || !ASSET_DIRS.has(parts[0]) || !/^[\w.+-]+$/.test(parts[1]) || parts[1].startsWith('.')) {
    return null
  }
  return join(root, parts[0], parts[1])
}

/** A PDF's bytes for the reader. */
export async function readPdfFile(path: string): Promise<Uint8Array> {
  if (extname(path).toLowerCase() !== '.pdf') throw new FsError('EINVAL', 'Not a PDF file.')
  const stat = await fs.stat(path)
  if (!stat.isFile()) throw new FsError('EISDIR', 'Not a file.')
  if (stat.size > MAX_PDF_BYTES) throw new FsError('E2BIG', 'PDF 文件太大（超过 512 MB）。')
  return new Uint8Array(await fs.readFile(path))
}
