import { app, BrowserWindow, dialog, globalShortcut, Menu, nativeTheme, net, protocol, screen, session, shell } from 'electron'
import { WindowShortcut } from './window-shortcut'
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { AppInfo, OpenPaths, SettingsLoad, WindowBounds } from '../shared/ipc'
import { backgroundPath } from './backgrounds'
import { ConfigStore } from './config'
import { classifyPaths } from './fs-service'
import { HTML_SCHEME, htmlViewer } from './html-viewer'
import { IMAGE_SCHEME, IMAGE_TYPES, imagePathFromUrl } from './images'
import { registerIpc, type EditorWindow } from './ipc'
import { ASSET_SCHEME, pdfAssetRoot, resolvePdfAsset, secureWebviews } from './plugins'
import { cacheDir, configDir } from './paths'
import { FsWatcher } from './watcher'
import { UiScaleController } from './ui-scale'

/** --titlebar-height (40px) minus the toolbar's 1px bottom separator, which stays visible. */
const TITLE_BAR_HEIGHT = 39
const devServerUrl = process.env.ELECTRON_RENDERER_URL
// Smoke mode renders the app hidden, captures a screenshot and quits. It is
// only honored in unpackaged builds.
const smokeScreenshot = app.isPackaged ? undefined : process.env.XXPANG_SMOKE_SCREENSHOT

// Keep Chromium's profile out of the user-editable config folder.
app.setPath('userData', join(cacheDir(), 'chromium'))

/** Serves imported background images (and nothing else) to the window. */
const BACKGROUND_SCHEME = 'xxpang-bg'
protocol.registerSchemesAsPrivileged([
  { scheme: BACKGROUND_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
  // pdf.js reads its CMaps, standard fonts and wasm decoders from here.
  { scheme: ASSET_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
  // HTML viewer plugin: one origin per opened page, local files only.
  { scheme: HTML_SCHEME, privileges: { standard: true, secure: true } },
  // Images inside notes: image files only (see main/images.ts).
  { scheme: IMAGE_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }
])
// Must match `appId` in electron-builder.yml so taskbar pins and shortcuts group together.
if (process.platform === 'win32') app.setAppUserModelId('app.xxpang.editor')

function logFatal(error: unknown): void {
  try {
    mkdirSync(cacheDir(), { recursive: true })
    const stack = error instanceof Error ? (error.stack ?? error.message) : String(error)
    appendFileSync(join(cacheDir(), 'crash.log'), `\n===== ${new Date().toISOString()} =====\n${stack}\n`)
  } catch {
    // Nowhere left to report.
  }
}

process.on('uncaughtException', (error) => {
  logFatal(error)
  console.error(error)
  if (!smokeScreenshot) dialog.showErrorBox('xxpang encountered an error', String(error))
})

const store = new ConfigStore(configDir())
let mainWindow: BrowserWindow | null = null
const windows = new Map<number, EditorWindow>()
let lastFocusedWindow: BrowserWindow | null = null
let launchPaths: string[] = pathsFromArgv(process.argv, process.cwd())

/** Shows the window (restored, in front) or, when it is already in front, minimizes it. */
function toggleWindow(): void {
  const window = lastFocusedWindow ?? mainWindow ?? windows.values().next().value?.window
  if (!window) return
  if (window.isVisible() && !window.isMinimized() && window.isFocused()) {
    window.minimize()
    return
  }
  if (window.isMinimized()) window.restore()
  window.show()
  window.focus()
}

const windowShortcut = new WindowShortcut(
  { register: (accelerator, run) => globalShortcut.register(accelerator, run), unregister: (accelerator) => globalShortcut.unregister(accelerator) },
  toggleWindow
)

function applySettings(load: SettingsLoad, source?: EditorWindow): void {
  applyWindowShortcut(load.settings.toggleWindowShortcut)
  for (const context of windows.values()) {
    context.scale.setPreference(load.settings.uiScale)
    if (context !== source) context.window.webContents.send('settings:changed', load)
  }
}

/** Arguments after the executable (and after the app path in dev runs). */
function pathsFromArgv(argv: string[], cwd: string): string[] {
  return argv
    .slice(app.isPackaged ? 1 : 2)
    .filter((arg) => arg && !arg.startsWith('-'))
    .map((arg) => resolve(cwd, arg))
}

function visibleBounds(bounds: WindowBounds | null): WindowBounds | null {
  if (!bounds) return null
  const onScreen = screen.getAllDisplays().some(({ workArea }) => {
    const overlapX = Math.min(bounds.x + bounds.width, workArea.x + workArea.width) - Math.max(bounds.x, workArea.x)
    const overlapY = Math.min(bounds.y + bounds.height, workArea.y + workArea.height) - Math.max(bounds.y, workArea.y)
    return overlapX >= 120 && overlapY >= 60
  })
  return onScreen ? bounds : null
}

function appUrl(): string {
  return devServerUrl ?? pathToFileURL(join(__dirname, '../renderer/index.html')).href
}

function isAppNavigation(url: string): boolean {
  if (devServerUrl) return url.startsWith(devServerUrl)
  return url.split('#')[0] === appUrl()
}

async function createWindow(initialFile?: string | null): Promise<EditorWindow> {
  const primary = initialFile === undefined
  const saved = primary && !smokeScreenshot ? await store.loadSession() : null
  const { settings } = await store.loadSettings()
  const background = saved?.background ?? (nativeTheme.shouldUseDarkColors ? '#1e1e1e' : '#ffffff')
  const bounds = visibleBounds(saved?.window ?? null)

  const window = new BrowserWindow({
    ...(bounds
      ? { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height }
      : primary ? { width: 1280, height: 820 } : { width: 820, height: 680 }),
    // Smoke runs render in a real (so continuously painted) window far
    // off-screen, without a taskbar button or focus.
    ...(smokeScreenshot ? { x: -20000, y: -20000, skipTaskbar: true, focusable: false } : {}),
    minWidth: 520,
    minHeight: 360,
    show: false,
    title: 'xxpang',
    backgroundColor: background,
    // Windows uses renderer controls so image previews can hide them completely.
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'hidden',
    ...(process.platform === 'darwin'
      ? { trafficLightPosition: { x: 14, y: 13 } }
      : {
          titleBarOverlay: process.platform !== 'win32' && {
            color: background,
            symbolColor: nativeTheme.shouldUseDarkColors ? '#e5e5e7' : '#1d1d1f',
            height: TITLE_BAR_HEIGHT
          }
        }),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
      // The web view plugin; every guest is locked down by secureWebviews().
      webviewTag: true,
      // A smoke window is never focused; keep its timers unthrottled.
      backgroundThrottling: !smokeScreenshot
    }
  })
  const senderId = window.webContents.id
  const scale = new UiScaleController(TITLE_BAR_HEIGHT, (state) => window.webContents.send('window:ui-scale', state))
  const watcher = new FsWatcher((events) => {
    if (!window.isDestroyed()) window.webContents.send('fs:events', events)
  })
  let markReady!: () => void
  const ready = new Promise<void>((resolve) => { markReady = resolve })
  const context: EditorWindow = { window, primary, watcher, scale, initialFile: initialFile ?? null, allowClose: false, ready, markReady }
  windows.set(senderId, context)
  if (primary) mainWindow = window
  window.on('focus', () => (lastFocusedWindow = window))
  if (bounds?.maximized) window.maximize()
  scale.setPreference(settings.uiScale)
  scale.attach(window)
  secureWebviews(window, (key) => window.webContents.send('webview:key', key))
  // A page shown by the HTML viewer may not navigate its frame off the
  // local file (no network, no other sites).
  window.webContents.on('will-frame-navigate', (event) => {
    if (event.isMainFrame) return
    if (!event.url.startsWith(`${HTML_SCHEME}://`) && event.url !== 'about:blank') event.preventDefault()
  })

  window.once('ready-to-show', () => {
    if (smokeScreenshot) window.showInactive()
    else window.show()
  })

  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  window.webContents.on('will-navigate', (event, url) => {
    if (!isAppNavigation(url)) event.preventDefault()
  })
  window.webContents.on('render-process-gone', (_event, details) => {
    logFatal(new Error(`Renderer process gone: ${details.reason}`))
    context.allowClose = true
  })
  if (smokeScreenshot) {
    window.webContents.on('console-message', (details) => {
      console.log(`[renderer:${details.level}] ${details.message}`)
    })
  }

  window.on('close', (event) => {
    if (!context.allowClose) {
      event.preventDefault()
      window.webContents.send('app:close-requested', undefined)
      return
    }
    if (primary && !smokeScreenshot) {
      store.saveWindowState({ ...window.getNormalBounds(), maximized: window.isMaximized() })
    }
  })
  window.on('closed', () => {
    markReady()
    windows.delete(senderId)
    void watcher.close()
    if (lastFocusedWindow === window) lastFocusedWindow = null
    if (mainWindow === window) mainWindow = null
  })

  try {
    await window.loadURL(appUrl())
  } catch (error) {
    if (!window.isDestroyed()) window.destroy()
    throw error
  }
  return context
}

async function captureSmokeScreenshot(): Promise<void> {
  const window = mainWindow
  if (!window || !smokeScreenshot) return
  await new Promise((done) => setTimeout(done, 900))
  const script = process.env.XXPANG_SMOKE_EVAL
  if (script) {
    const result: unknown = await window.webContents.executeJavaScript(script)
    console.log(`Smoke script result: ${JSON.stringify(result)}`)
    await new Promise((done) => setTimeout(done, 600))
  }
  // A hidden window keeps its last frame until asked to repaint.
  window.webContents.invalidate()
  await new Promise((done) => setTimeout(done, 300))
  const image = await window.webContents.capturePage()
  writeFileSync(smokeScreenshot, image.toPNG())
  console.log(`Smoke screenshot written to ${smokeScreenshot}`)
  for (const context of windows.values()) context.allowClose = true
  app.quit()
}

function start(): void {
  protocol.handle(BACKGROUND_SCHEME, async (request) => {
    try {
      const name = decodeURIComponent(new URL(request.url).pathname.replace(/^\//, ''))
      return await net.fetch(pathToFileURL(backgroundPath(join(store.dir, 'backgrounds'), name)).href)
    } catch {
      return new Response('Not found', { status: 404 })
    }
  })
  protocol.handle(HTML_SCHEME, (request) => htmlViewer.serve(request.url))
  protocol.handle(IMAGE_SCHEME, async (request) => {
    const file = imagePathFromUrl(request.url)
    if (!file) return new Response('Not found', { status: 404 })
    try {
      const response = await net.fetch(pathToFileURL(file).href)
      if (!response.ok) return new Response('Not found', { status: 404 })
      const type = IMAGE_TYPES[file.slice(file.lastIndexOf('.')).toLowerCase()]
      // An SVG is shown as an image only: no scripts, no outside loads.
      return new Response(response.body, {
        status: 200,
        headers: { 'content-type': type, 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:" }
      })
    } catch {
      return new Response('Not found', { status: 404 })
    }
  })
  const assetRoot = pdfAssetRoot()
  protocol.handle(ASSET_SCHEME, async (request) => {
    const file = resolvePdfAsset(assetRoot, request.url)
    if (!file) return new Response('Not found', { status: 404 })
    try {
      const response = await net.fetch(pathToFileURL(file).href)
      // pdf.js fetches from a file:// page and its worker (opaque origins).
      return new Response(response.body, {
        status: response.status,
        headers: { 'content-type': 'application/octet-stream', 'access-control-allow-origin': '*' }
      })
    } catch {
      return new Response('Not found', { status: 404 })
    }
  })
  const info: AppInfo = {
    platform: process.platform,
    isDev: !app.isPackaged,
    smoke: Boolean(smokeScreenshot),
    smokeAnimate: Boolean(smokeScreenshot && process.env.XXPANG_SMOKE_ANIMATE)
  }

  session.defaultSession.setPermissionRequestHandler((contents, permission, callback, details) => {
    callback(permission === 'clipboard-sanitized-write' && details.isMainFrame && windows.has(contents.id))
  })

  registerIpc({
    store,
    windows,
    info,
    getWindowShortcut: () => windowShortcut.status(),
    onSettingsUpdated: (settings, source) => applySettings({ settings }, source),
    takeLaunchPaths: async (): Promise<OpenPaths> => {
      const paths = launchPaths
      launchPaths = []
      return classifyPaths(paths)
    },
    openWindow: async (path) => { await createWindow(path) },
    openDetachedWindow: () => createWindow(null),
    onRendererReady: (context) => {
      context.markReady()
      if (context.primary) void captureSmokeScreenshot()
    }
  })

  store.watchSettings(applySettings)

  if (process.platform === 'darwin') {
    const cmd = (id: string) => () => {
      const target = BrowserWindow.getFocusedWindow() ?? lastFocusedWindow ?? mainWindow
      if (target && !target.isDestroyed()) target.webContents.send('app:run-command', id)
    }
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        {
          label: app.name,
          submenu: [
            { role: 'about' },
            { type: 'separator' },
            { label: '设置…', accelerator: 'Cmd+,', click: cmd('app.settings') },
            { type: 'separator' },
            { role: 'services' },
            { type: 'separator' },
            { role: 'hide' },
            { role: 'hideOthers' },
            { role: 'unhide' },
            { type: 'separator' },
            { role: 'quit' }
          ]
        },
        {
          label: '文件',
          submenu: [
            { label: '新建笔记', accelerator: 'Cmd+N', click: cmd('file.new') },
            { label: '打开文件…', accelerator: 'Cmd+O', click: cmd('file.open') },
            { label: '打开文件夹…', accelerator: 'Cmd+Shift+O', click: cmd('file.openFolder') },
            { type: 'separator' },
            { label: '保存', accelerator: 'Cmd+S', click: cmd('file.save') },
            { label: '另存为…', accelerator: 'Cmd+Shift+S', click: cmd('file.saveAs') },
            { label: '导出…', accelerator: 'Cmd+Shift+E', click: cmd('file.export') },
            { type: 'separator' },
            { label: '关闭标签页', accelerator: 'Cmd+W', click: cmd('tab.close') }
          ]
        },
        { role: 'editMenu' },
        {
          label: '格式',
          submenu: [
            { label: '加粗', accelerator: 'Cmd+B', click: cmd('format.bold') },
            { label: '斜体', accelerator: 'Cmd+I', click: cmd('format.italic') },
            { label: '行内代码', accelerator: 'Cmd+E', click: cmd('format.code') },
            { label: '链接', accelerator: 'Cmd+K', click: cmd('format.link') },
            { type: 'separator' },
            { label: '清单', accelerator: 'Cmd+Alt+Enter', click: cmd('format.checklist') }
          ]
        },
        {
          label: '视图',
          submenu: [
            { label: '切换文档模式', accelerator: 'Cmd+Shift+M', click: cmd('view.mode') },
            { label: '切换侧边栏', accelerator: 'Cmd+\\', click: cmd('view.sidebar') },
            { label: '切换大纲', accelerator: 'Cmd+Alt+1', click: cmd('view.outline') },
            { label: '正文对齐方式', accelerator: 'Cmd+Alt+L', click: cmd('view.alignLeft') },
            { label: '关系图谱', accelerator: 'Cmd+Alt+2', click: cmd('view.graph') },
            { type: 'separator' },
            { label: '切换浅色/深色', click: cmd('view.appearance') },
            { label: '选择主题…', click: cmd('view.theme') },
            { type: 'separator' },
            { label: '命令面板…', accelerator: 'Cmd+Shift+P', click: cmd('view.palette') },
            { type: 'separator' },
            { role: 'togglefullscreen' }
          ]
        },
        { role: 'windowMenu' }
      ])
    )
  } else {
    Menu.setApplicationMenu(null)
  }

  void store.loadSettings().then((load) => applyWindowShortcut(load.settings.toggleWindowShortcut))
  void createWindow()
}

/** Smoke runs use throwaway settings and never take a system-wide key, unless the test asks for it. */
function applyWindowShortcut(spec: string): void {
  if (smokeScreenshot && !process.env.XXPANG_SMOKE_GLOBAL_SHORTCUT) return
  windowShortcut.apply(spec)
}

const isPrimary = smokeScreenshot ? true : app.requestSingleInstanceLock()
if (!isPrimary) {
  app.quit()
} else {
  app.on('second-instance', (_event, argv, workingDirectory) => {
    const inputs = pathsFromArgv(argv, workingDirectory)
    const window = lastFocusedWindow ?? mainWindow ?? windows.values().next().value?.window
    if (!window) {
      launchPaths.push(...inputs)
      return
    }
    if (window.isMinimized()) window.restore()
    window.focus()
    void classifyPaths(inputs).then((paths) => {
      if (!window.isDestroyed() && (paths.dirs.length > 0 || paths.files.length > 0)) window.webContents.send('app:open-paths', paths)
    })
  })

  app.whenReady().then(start, (error) => {
    logFatal(error)
    app.quit()
  })

  app.on('will-quit', () => windowShortcut.release())

  app.on('window-all-closed', () => {
    store.close()
    void store.flushSession().finally(() => app.quit())
  })

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) void createWindow()
  })
}
