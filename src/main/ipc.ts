import { app, BrowserWindow, clipboard, ClipboardItem, dialog, ipcMain, shell, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron'
import type {
  AppInfo,
  InvokeChannel,
  InvokeMap,
  IpcError,
  OpenPaths,
  Result,
  SendChannel,
  SendMap
} from '../shared/ipc'
import type { Settings } from '../shared/settings'
import { isReadingStatus, type ReadingStatusMap } from '../shared/reading-status'
import { defaultSession, type ConfigStore } from './config'
import { runExport, svgToPng } from './export'
import { BACKGROUND_EXTENSIONS, deleteBackground, importBackground, listBackgrounds } from './backgrounds'
import { basename, join } from 'node:path'
import { PlantUmlService } from './plantuml'
import { WorkspaceQueries } from './workspace-queries'
import { isImagePath, readImage, saveImage } from './images'
import { readPdfFile } from './plugins'
import { openFileOptions } from './open-file-dialog'
import { htmlViewer } from './html-viewer'
import { captureRect, captureSharp } from './capture'
import { DraftStore } from './drafts'
import { HistoryStore } from './history'
import { cacheDir } from './paths'
import { createNote, listNotes, notesDir, setPinned } from './notes'
import { ReadingStatusStore } from './reading-status'
import type { UiScaleController } from './ui-scale'
import {
  assertSafeToTrash,
  classifyPaths,
  createFile,
  createFolder,
  errorCode,
  FsError,
  importFiles,
  isMarkdownName,
  moveEntry,
  listDir,
  statEntry,
  listFiles,
  readFileForViewing,
  readTextFile,
  restoreNote,
  renameEntry,
  requireAbsolute,
  writeTextFile
} from './fs-service'
import type { FsWatcher } from './watcher'

export interface EditorWindow {
  window: BrowserWindow
  watcher: FsWatcher
  scale: UiScaleController
  primary: boolean
  initialFile: string | null
  allowClose: boolean
  ready: Promise<void>
  markReady: () => void
}

export interface IpcDeps {
  store: ConfigStore
  windows: ReadonlyMap<number, EditorWindow>
  info: AppInfo
  getWindowShortcut: () => { spec: string; ok: boolean; error?: string }
  onSettingsUpdated: (settings: Settings, source: EditorWindow) => void
  takeLaunchPaths: () => Promise<OpenPaths>
  openWindow: (path: string) => Promise<void>
  openDetachedWindow: () => Promise<EditorWindow>
  onRendererReady: (context: EditorWindow) => void
}

function toIpcError(error: unknown): IpcError {
  const code = errorCode(error) ?? 'EUNKNOWN'
  const message = error instanceof Error ? error.message : String(error)
  return { code, message }
}

function handleWithSender<C extends InvokeChannel>(
  channel: C,
  fn: (event: IpcMainInvokeEvent, ...args: InvokeMap[C]['args']) => Promise<InvokeMap[C]['result']> | InvokeMap[C]['result']
): void {
  ipcMain.handle(channel, async (event, ...args): Promise<Result<InvokeMap[C]['result']>> => {
    try {
      return { ok: true, value: await fn(event, ...(args as InvokeMap[C]['args'])) }
    } catch (error) {
      return { ok: false, error: toIpcError(error) }
    }
  })
}

function handle<C extends InvokeChannel>(
  channel: C,
  fn: (...args: InvokeMap[C]['args']) => Promise<InvokeMap[C]['result']> | InvokeMap[C]['result']
): void {
  handleWithSender<C>(channel, (_event, ...args) => fn(...args))
}

function on<C extends SendChannel>(channel: C, fn: (payload: SendMap[C], event: IpcMainEvent) => void): void {
  ipcMain.on(channel, (event, payload) => fn(payload as SendMap[C], event))
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []
}

const WEB_URL = /^(https?:|mailto:)/i
/** #rrggbb, or #rrggbbaa for the caption strip (transparent over glass). */
const COLOR = /^#[0-9a-f]{6}([0-9a-f]{2})?$/i

export function registerIpc(deps: IpcDeps): void {
  const { store, windows } = deps
  const readingStatus = new ReadingStatusStore(store.dir)
  const publishReadingStatus = (entries: ReadingStatusMap | null) => {
    if (!entries) return
    for (const { window } of windows.values()) {
      if (!window.isDestroyed()) window.webContents.send('reading-status:changed', entries)
    }
  }
  const retargetReadingStatus = (path: string, target: string | null) => readingStatus.retarget(path, target)
    .then(publishReadingStatus, (error) => console.error('Could not update reading status after a file operation:', error))
  function handleWindow<C extends InvokeChannel>(
    channel: C,
    fn: (context: EditorWindow, ...args: InvokeMap[C]['args']) => Promise<InvokeMap[C]['result']> | InvokeMap[C]['result']
  ): void {
    handleWithSender<C>(channel, (event, ...args) => {
      const context = windows.get(event.sender.id)
      if (!context) throw new FsError('EINVAL', 'The editor window is closed.')
      return fn(context, ...args)
    })
  }

  const drafts = new DraftStore(join(store.dir, 'recovery-drafts'))
  const checkRecoveryWindow = (context: EditorWindow) => {
    if (!context.primary) throw new Error('请在主窗口处理上次运行的恢复草稿。')
  }
  handleWindow('drafts:put', (c, tab, value) => drafts.put(c.window.webContents.id, tab, value))
  handleWindow('drafts:clear', (c, tab) => drafts.clear(c.window.webContents.id, tab))
  handleWindow('drafts:clear-window', (c) => drafts.clearWindow(c.window.webContents.id))
  handleWindow('drafts:list', (c) => c.primary ? drafts.list() : [])
  handleWindow('drafts:read', (c, id) => { checkRecoveryWindow(c); return drafts.read(id) })
  handleWindow('drafts:discard', (c, id) => { checkRecoveryWindow(c); return drafts.discard(id) })
  handleWindow('drafts:adopt', (c, id, tab) => { checkRecoveryWindow(c); return drafts.adopt(id, c.window.webContents.id, tab) })
  handle('app:info', () => deps.info)
  handle('app:window-shortcut', () => deps.getWindowShortcut())
  handleWindow('app:take-launch-paths', (context) => {
    if (context.primary) return deps.takeLaunchPaths()
    const file = context.initialFile
    context.initialFile = null
    return { dirs: [], files: file ? [file] : [] }
  })
  handleWindow('window:open-markdown', async (_context, value) => {
    const path = requireAbsolute(value)
    if (!isMarkdownName(basename(path)) || (await statEntry(path)).kind !== 'file') {
      throw new FsError('EINVAL', '请选择 Markdown 文件。')
    }
    await deps.openWindow(path)
  })

  let drag: { token: string; tabId: string; source: EditorWindow } | null = null
  const drops = new Map<string, { source: EditorWindow; target: EditorWindow | null; before: string | null }>()
  const receipts = new Map<string, { target: EditorWindow; finish: (ok: boolean) => void }>()
  const showDropZones = (active: boolean) => {
    for (const { window } of windows.values()) window.webContents.send('tab:drag-active', active)
  }
  on('tab:drag-start', ({ token, tabId }, event) => {
    const source = windows.get(event.sender.id)
    if (!source || typeof token !== 'string' || typeof tabId !== 'string') return
    drag = { token, tabId, source }
    showDropZones(true)
  })
  on('tab:drag-end', (token, event) => {
    // Keep the token until the next drag. The other renderer's drop may be
    // delivered after the source's dragend, but only one drop can claim it.
    if (drag?.token === token && drag.source === windows.get(event.sender.id)) showDropZones(false)
  })
  on('tab:drop', ({ token, before, detach }, event) => {
    const receiver = windows.get(event.sender.id)
    if (!drag || drag.token !== token || !receiver) return
    const { source, tabId } = drag
    if (detach !== (receiver === source) || source.window.isDestroyed()) return
    drag = null
    showDropZones(false)
    drops.set(token, { source, target: detach ? null : receiver, before })
    source.window.webContents.send('tab:prepare-transfer', { token, tabId })
  })
  handleWindow('tab:transfer', async (source, token, snapshot) => {
    const drop = drops.get(token)
    if (!drop || drop.source !== source) return false
    drops.delete(token)
    if (!snapshot) return false
    const target = drop.target ?? await deps.openDetachedWindow()
    await target.ready
    if (target.window.isDestroyed()) return false
    const ok = await new Promise<boolean>((resolve) => {
      const closed = () => finish(false)
      const timer = setTimeout(closed, 10000)
      const finish = (received: boolean) => {
        clearTimeout(timer)
        target.window.removeListener('closed', closed)
        receipts.delete(token)
        resolve(received)
      }
      receipts.set(token, { target, finish })
      target.window.once('closed', closed)
      target.window.webContents.send('tab:receive', { token, snapshot, before: drop.before })
    })
    if (ok && !target.window.isDestroyed()) target.window.focus()
    return ok
  })
  on('tab:received', ({ token, ok }, event) => {
    const receipt = receipts.get(token)
    if (receipt && receipt.target === windows.get(event.sender.id)) receipt.finish(ok === true)
  })
  on('tab:window-empty', (_payload, event) => {
    const context = windows.get(event.sender.id)
    if (context && !context.primary) context.window.close()
  })

  handle('fs:read', (path) => readTextFile(requireAbsolute(path)))
  handle('fs:read-for-viewing', (path) => readFileForViewing(requireAbsolute(path)))
  handle('fs:write', (request) => {
    if (!request || typeof request !== 'object') throw new FsError('EINVAL', 'Invalid save request.')
    return writeTextFile(request)
  })
  handle('fs:list-dir', (path) => listDir(requireAbsolute(path)))
  handle('fs:stat', (path) => statEntry(requireAbsolute(path)))
  handle('fs:list-files', (root) => listFiles(requireAbsolute(root)))
  const history = new HistoryStore(join(cacheDir(), 'history'))
  handle('history:record', (path, before, after) =>
    history.record(requireAbsolute(path), typeof before === 'string' ? before : null, String(after ?? ''))
  )
  handle('history:list', (path) => history.list(requireAbsolute(path)))
  handle('history:read', (path, id) => history.read(requireAbsolute(path), String(id)))
  const queryWindows = new WeakMap<EditorWindow, WorkspaceQueries>()
  const queries = (context: EditorWindow) => {
    let state = queryWindows.get(context)
    if (!state) {
      const created = new WorkspaceQueries()
      context.window.once('closed', () => created.switchTo(null))
      queryWindows.set(context, created)
      state = created
    }
    return state
  }
  handleWindow('fs:search', (context, root, query, exclude, requestId) =>
    queries(context).find(requireAbsolute(root), typeof query === 'string' ? query : '', stringList(exclude), requestId))
  handleWindow('fs:cancel-search', (context, requestId) => queries(context).cancelSearch(requestId))
  handle('fs:create-file', (dir, name) => createFile(requireAbsolute(dir), name))
  handle('fs:create-folder', (dir, name) => createFolder(requireAbsolute(dir), name))
  const followMove = async (context: EditorWindow, source: string, target: string): Promise<void> => {
    // Keep the successful disk operation successful even when its cache cannot be migrated.
    // Warn just the originating editor rather than claiming the file move itself failed.
    const versionHistory = async () => {
      try {
        const directory = (await statEntry(target)).kind === 'dir'
        await history.retarget(source, target, directory)
      } catch (error) {
        console.error('Could not move document history:', error)
        if (!context.window.isDestroyed()) context.window.webContents.send('history:move-warning', undefined)
      }
    }
    await Promise.all([versionHistory(), retargetReadingStatus(source, target)])
  }
  handleWindow('fs:rename', async (context, path, newName) => {
    const source = requireAbsolute(path)
    const target = await renameEntry(source, newName)
    await followMove(context, source, target)
    return target
  })
  handle('fs:trash', async (path) => {
    const target = requireAbsolute(path)
    assertSafeToTrash(target, [app.getPath('home'), store.dir, await currentNotesDir()])
    await shell.trashItem(target)
    await retargetReadingStatus(target, null)
  })
  // Read per call, so a changed notes folder applies at once.
  const currentNotesDir = async () => notesDir((await store.loadSettings()).settings.notesDir)
  handle('notes:dir', async () => {
    const dir = await currentNotesDir()
    await listNotes(dir)
    return dir
  })
  handle('notes:list', async () => listNotes(await currentNotesDir()))
  handle('notes:create', async () => createNote(await currentNotesDir()))
  handle('notes:restore', async (path, text, bom) => restoreNote(await currentNotesDir(), requireAbsolute(path), text, bom))
  handle('notes:pin', async (path, pinned) => setPinned(await currentNotesDir(), requireAbsolute(path), pinned === true))
  handleWindow('reading-status:list', () => readingStatus.list())
  handleWindow('reading-status:set', async (_context, value, status) => {
    const path = requireAbsolute(value)
    if (status !== null && (!isReadingStatus(status) || (await statEntry(path)).kind !== 'file')) {
      throw new FsError('EINVAL', '请选择文件和有效的阅读状态。')
    }
    publishReadingStatus(await readingStatus.set(path, status))
  })
  handle('fs:classify', (paths) => classifyPaths(stringList(paths)))
  handle('fs:save-image', (dir, name, data) => {
    if (!(data instanceof Uint8Array)) throw new FsError('EINVAL', 'No image data.')
    return saveImage(requireAbsolute(dir), String(name), data)
  })
  handleWindow('fs:move', async (context, path, dir, options) => {
    const opts = (options ?? {}) as { copy?: unknown; keepBoth?: unknown; originalName?: string }
    const source = requireAbsolute(path)
    const copy = opts.copy === true
    const target = await moveEntry(source, requireAbsolute(dir), { copy, keepBoth: opts.keepBoth === true, originalName: opts.originalName })
    if (!copy) await followMove(context, source, target)
    return target
  })
  handle('fs:import', (paths, dir) => importFiles(stringList(paths).map(requireAbsolute), requireAbsolute(dir)))

  handleWindow('dialog:open-folder', async ({ window }) => {
    const options = { properties: ['openDirectory', 'createDirectory'] as ('openDirectory' | 'createDirectory')[] }
    const result = await dialog.showOpenDialog(window, options)
    return result.canceled ? null : (result.filePaths[0] ?? null)
  })
  handleWindow('dialog:open-files', async ({ window }, defaultDir, kind) => {
    const result = await dialog.showOpenDialog(window, openFileOptions(defaultDir, kind))
    return result.canceled ? [] : result.filePaths
  })
  handleWindow('dialog:open-images', async ({ window }, defaultDir) => {
    const options: Electron.OpenDialogOptions = {
      title: '插入图片',
      properties: ['openFile', 'multiSelections'],
      defaultPath: typeof defaultDir === 'string' ? defaultDir : undefined,
      filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'bmp', 'svg'] }]
    }
    const result = await dialog.showOpenDialog(window, options)
    return result.canceled ? [] : result.filePaths
  })
  handleWindow('dialog:save-file', async ({ window }, defaultPath) => {
    const options: Electron.SaveDialogOptions = {
      defaultPath: typeof defaultPath === 'string' ? defaultPath : undefined,
      filters: [
        { name: 'Markdown', extensions: ['md'] },
        { name: 'All Files', extensions: ['*'] }
      ]
    }
    const result = await dialog.showSaveDialog(window, options)
    return result.canceled || !result.filePath ? null : result.filePath
  })
  handle('shell:open-external', async (url) => {
    if (typeof url !== 'string' || !WEB_URL.test(url)) {
      throw new FsError('EINVAL', 'Only web and mail links can be opened externally.')
    }
    await shell.openExternal(url)
  })
  handle('shell:reveal', (path) => shell.showItemInFolder(requireAbsolute(path)))
  // Images only: a link in a note must never be able to launch a program.
  handle('shell:open-image', async (path) => {
    const file = requireAbsolute(path)
    if (!isImagePath(file)) throw new FsError('EINVAL', '只能用系统程序打开图片。')
    const failure = await shell.openPath(file)
    if (failure) throw new FsError('EIO', failure)
  })
  // The main process clipboard works whether or not the page has focus.
  handle('clipboard:write-text', (text) => {
    if (typeof text !== 'string') throw new FsError('EINVAL', 'Clipboard text must be a string.')
    return clipboard.writeText(text)
  })
  handle('clipboard:write-html', (html, text) => {
    if (typeof html !== 'string' || typeof text !== 'string') throw new FsError('EINVAL', 'Clipboard content must be text.')
    return clipboard.write([
      new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([text], { type: 'text/plain' }) })
    ])
  })
  handleWindow('clipboard:capture-image', async ({ window }, rect) => {
    const css = rect && typeof rect === 'object' ? rect : { x: NaN, y: NaN, width: NaN, height: NaN }
    captureRect(css) // validates
    const png = await captureSharp(window, css, Number((rect as { devicePixelRatio?: unknown } | null)?.devicePixelRatio))
    // The bitmap alone loses its DPI on the Windows clipboard, so Word would
    // paste it three times too large; the HTML copy gives Word and
    // PowerPoint the on-screen size. Chat apps take the bitmap.
    const html = `<img src="data:image/png;base64,${png.toString('base64')}" width="${Math.round(css.width)}" height="${Math.round(css.height)}" alt="formula">`
    await clipboard.write([
      new ClipboardItem({ 'image/png': new Blob([png], { type: 'image/png' }), 'text/html': new Blob([html], { type: 'text/html' }) })
    ])
  })
  handleWindow('export:run', ({ window }, request) => runExport(window, request))

  const backgroundsDir = join(store.dir, 'backgrounds')
  handleWindow('background:import', async ({ window }) => {
    const options: Electron.OpenDialogOptions = {
      properties: ['openFile'],
      filters: [{ name: '图片', extensions: BACKGROUND_EXTENSIONS }]
    }
    const result = await dialog.showOpenDialog(window, options)
    if (result.canceled || !result.filePaths[0]) return null
    return importBackground(result.filePaths[0], backgroundsDir)
  })
  handle('background:list', () => listBackgrounds(backgroundsDir))
  handle('background:delete', (name) => deleteBackground(backgroundsDir, String(name)))

  // Packaged: resources/plantuml (extraResources); development: the repo copy.
  const plantuml = new PlantUmlService(
    app.isPackaged
      ? join(process.resourcesPath, 'plantuml', 'plantuml.jar')
      : join(app.getAppPath(), 'resources', 'plantuml', 'plantuml.jar')
  )
  handle('image:read', (path) => readImage(requireAbsolute(path)))
  handleWindow('image:download', ({ window }, url) => {
    if (!/^https?:\/\//i.test(url)) throw new FsError('EINVAL', 'Invalid image URL.')
    window.webContents.downloadURL(url)
  })
  handle('diagram:png', (svg, width, height) => svgToPng(String(svg), Number(width), Number(height)))
  handle('pdf:read', (path) => readPdfFile(requireAbsolute(path)))
  handleWindow('graph:build', (context, root) => queries(context).build(requireAbsolute(root)))
  handleWindow('graph:backlinks', (context, root, path) => queries(context).backlinks(requireAbsolute(root), requireAbsolute(path)))
  handle('html:open', (path) => htmlViewer.open(requireAbsolute(path)))
  handle('diagram:plantuml', (source, dark) => plantuml.render(String(source), dark === true))

  handle('settings:load', () => store.loadSettings())
  handleWindow('settings:update', async (context, patch) => {
    const settings = await store.updateSettings(patch && typeof patch === 'object' ? patch : {})
    deps.onSettingsUpdated(settings, context)
    return settings
  })
  handleWindow('window:ui-scale', ({ scale }) => scale.state())
  handle('settings:path', () => store.settingsPath)
  handleWindow('session:load', ({ primary }) => primary ? store.loadSession() : { ...defaultSession(), sidebarVisible: false })

  handleWindow('watch:workspace', (context, root) => {
    const absolute = root === null ? null : requireAbsolute(root)
    queries(context).switchTo(absolute)
    return context.watcher.setWorkspace(absolute)
  })
  handleWindow('watch:files', ({ watcher }, paths) => watcher.setFiles(stringList(paths).map(requireAbsolute)))

  on('session:save', (update, event) => {
    if (windows.get(event.sender.id)?.primary) store.saveSession(update)
  })
  on('window:caption', (action, event) => {
    const window = windows.get(event.sender.id)?.window
    if (!window || process.platform !== 'win32') return
    if (action === 'minimize') window.minimize()
    else if (action === 'maximize') window.isMaximized() ? window.unmaximize() : window.maximize()
    else if (action === 'close') window.close()
  })
  on('window:title-bar', (colors, event) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (!window || process.platform === 'darwin' || process.platform === 'win32') return
    if (!colors || !COLOR.test(colors.color) || !COLOR.test(colors.symbolColor)) return
    try {
      window.setTitleBarOverlay({ color: colors.color, symbolColor: colors.symbolColor })
    } catch {
      // The window was created without an overlay.
    }
  })
  on('app:confirm-close', (_payload, event) => {
    const context = windows.get(event.sender.id)
    if (!context) return
    context.allowClose = true
    context.window.close()
  })
  on('app:ready', (_payload, event) => {
    const context = windows.get(event.sender.id)
    if (!context) return
    context.window.once('closed', () => {
      if (drag?.source === context) {
        drag = null
        showDropZones(false)
      }
      for (const [token, drop] of drops) if (drop.source === context) drops.delete(token)
    })
    deps.onRendererReady(context)
  })
  on('app:toggle-devtools', (_payload, event) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    window?.webContents.toggleDevTools()
  })
}
