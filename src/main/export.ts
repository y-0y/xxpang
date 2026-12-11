/**
 * Export: HTML is written as-is; PDF and PNG are rendered from that HTML in
 * a throwaway window. The page cannot run scripts (its own CSP) and cannot
 * navigate or open windows.
 */
import { app, BrowserWindow, dialog } from 'electron'
import { randomBytes } from 'node:crypto'
import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import type { ExportRequest } from '../shared/ipc'
import { atomicWrite, FsError } from './fs-service'

const FILTERS: Record<string, Electron.FileFilter> = {
  pdf: { name: 'PDF', extensions: ['pdf'] },
  html: { name: 'HTML', extensions: ['html', 'htm'] },
  png: { name: 'PNG', extensions: ['png'] },
  docx: { name: 'Word 文档', extensions: ['docx'] }
}

/** Page margins in inches. */
const MARGINS = { none: 0, narrow: 0.4, normal: 0.75, wide: 1 } as const
const PAGE_SIZES = new Set(['A3', 'A4', 'A5', 'Letter', 'Legal', 'Tabloid'])
/** Chromium's maximum texture height bounds a single capture. */
const MAX_PNG_HEIGHT = 16000

function renderWindow(width: number, height: number): BrowserWindow {
  const window = new BrowserWindow({
    width,
    height,
    // Painted continuously (so captures are current) but far off-screen.
    x: -20000,
    y: -20000,
    show: false,
    skipTaskbar: true,
    focusable: false,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false }
  })
  window.webContents.on('will-navigate', (event) => event.preventDefault())
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  return window
}

/**
 * An SVG (e.g. a Mermaid diagram, whose labels are HTML inside the SVG and
 * so cannot be drawn onto a canvas) as PNG at `scale`, for the .docx export.
 * Drawn in a throwaway window like the PNG export; the page cannot run scripts.
 */
export async function svgToPng(svg: string, width: number, height: number, scale = 2): Promise<Uint8Array> {
  if (typeof svg !== 'string' || !svg.includes('<svg')) throw new FsError('EINVAL', 'Not an SVG.')
  const w = Math.round(Math.min(4000, Math.max(16, width)))
  const h = Math.round(Math.min(8000, Math.max(16, height)))
  const page =
    '<!doctype html><meta charset="utf-8">' +
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:">` +
    `<style>html,body{margin:0;background:#fff;overflow:hidden}svg{display:block;width:${w}px!important;height:${h}px!important;max-width:none!important}</style>` +
    `<body>${svg}</body>`
  const window = renderWindow(w * scale, h * scale)
  try {
    await window.loadURL(`data:text/html;charset=utf-8;base64,${Buffer.from(page).toString('base64')}`)
    window.webContents.setZoomFactor(scale)
    window.showInactive()
    await settle(250)
    window.webContents.invalidate()
    await settle(150)
    const image = await window.webContents.capturePage({ x: 0, y: 0, width: w * scale, height: h * scale })
    return new Uint8Array(image.toPNG())
  } finally {
    window.destroy()
  }
}

async function settle(ms: number): Promise<void> {
  await new Promise((done) => setTimeout(done, ms))
}

async function renderPdf(htmlFile: string, request: ExportRequest): Promise<Buffer> {
  const pdf = request.pdf
  if (!pdf || !PAGE_SIZES.has(pdf.pageSize)) throw new FsError('EINVAL', 'Unknown page size.')
  const window = renderWindow(900, 1200)
  try {
    await window.loadFile(htmlFile)
    const margin = MARGINS[pdf.margins] ?? MARGINS.normal
    return await window.webContents.printToPDF({
      pageSize: pdf.pageSize as Electron.PrintToPDFOptions['pageSize'],
      landscape: pdf.landscape,
      scale: Math.min(2, Math.max(0.1, pdf.scale)),
      printBackground: pdf.background,
      margins: { top: margin, bottom: margin, left: margin, right: margin }
    })
  } finally {
    window.destroy()
  }
}

async function renderPng(htmlFile: string, request: ExportRequest): Promise<Buffer> {
  const width = Math.round(Math.min(2400, Math.max(400, request.png?.width ?? 1000)))
  const zoom = request.png?.highResolution ? 2 : 1
  const window = renderWindow(width * zoom, 800)
  try {
    await window.loadFile(htmlFile)
    window.webContents.setZoomFactor(zoom)
    window.showInactive()
    await settle(300)
    const height: number = await window.webContents.executeJavaScript('document.documentElement.scrollHeight')
    const target = Math.ceil(height * zoom)
    if (target > MAX_PNG_HEIGHT) {
      throw new FsError('ETOOBIG', 'PNG 高度超过单张图片的上限。请关闭高清选项、提高导出宽度，或改用 PDF。')
    }
    window.setContentSize(width * zoom, target)
    await settle(400)
    window.webContents.invalidate()
    await settle(200)
    const image = await window.webContents.capturePage({ x: 0, y: 0, width: width * zoom, height: target })
    if (image.isEmpty()) throw new FsError('EIO', '未能生成 PNG 图片。')
    return image.toPNG()
  } finally {
    window.destroy()
  }
}

/** Asks where to save, renders, writes. Returns the saved path or null if cancelled. */
export async function runExport(parent: BrowserWindow | null, request: ExportRequest): Promise<string | null> {
  const filter = FILTERS[request.format]
  if (!filter || typeof request.html !== 'string') throw new FsError('EINVAL', 'Invalid export request.')
  const options: Electron.SaveDialogOptions = {
    defaultPath: typeof request.suggestedPath === 'string' ? request.suggestedPath : undefined,
    filters: [filter]
  }
  // Smoke tests (unpackaged builds only) save without the native dialog.
  const smokeDir = app.isPackaged ? undefined : process.env.XXPANG_SMOKE_EXPORT_DIR
  let path: string
  if (smokeDir) {
    path = join(smokeDir, basename(request.suggestedPath))
  } else {
    const choice = parent ? await dialog.showSaveDialog(parent, options) : await dialog.showSaveDialog(options)
    if (choice.canceled || !choice.filePath) return null
    path = choice.filePath
  }

  if (request.format === 'html') {
    await atomicWrite(path, request.html)
    return path
  }
  if (request.format === 'docx') {
    if (!(request.docx instanceof Uint8Array) || request.docx.length < 4) throw new FsError('EINVAL', 'Missing document data.')
    await atomicWrite(path, Buffer.from(request.docx))
    return path
  }
  const htmlFile = join(tmpdir(), `xxpang-export-${randomBytes(6).toString('hex')}.html`)
  await fs.writeFile(htmlFile, request.html, 'utf8')
  try {
    const data = request.format === 'pdf' ? await renderPdf(htmlFile, request) : await renderPng(htmlFile, request)
    await atomicWrite(path, data)
    return path
  } finally {
    await fs.rm(htmlFile, { force: true })
  }
}
