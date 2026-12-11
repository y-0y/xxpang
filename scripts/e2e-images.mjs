// End-to-end check of images in notes, in the real Electron app: pasting a
// screenshot, dragging a picture in from the desktop (trusted drag events
// carrying a real file path), undo, reading mode and the notes folder.
// Throwaway config, cache, notes and "desktop" folders.
// Usage (after `npm run build`): node scripts/e2e-images.mjs
import { spawn } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const PORT = 9345
const root = join(tmpdir(), 'xxpang-e2e', 'images')
rmSync(root, { recursive: true, force: true })
const configDir = join(root, 'config')
const cacheDir = join(root, 'cache')
const vault = join(root, 'vault')
const desktop = join(root, '桌面')
const notesDir = join(root, 'Notes')
for (const dir of [configDir, cacheDir, vault, desktop, notesDir]) mkdirSync(dir, { recursive: true })
const PNG = join(process.cwd(), 'src/renderer/src/assets/app-icon.png')
const picture = join(desktop, '我的 截图 (1).png')
copyFileSync(PNG, picture)
const doc = join(vault, 'doc.md')
writeFileSync(doc, '# 图片测试\n\n第一段。\n\n第二段。\n')
writeFileSync(join(configDir, 'settings.yaml'), `defaultMode: edit\nautoSave: false\nnotesDir: ${JSON.stringify(notesDir)}\n`)
writeFileSync(join(configDir, 'sessions.yaml'), `workspace: ${JSON.stringify(vault)}\nopenFiles:\n  - ${JSON.stringify(doc)}\nactiveFile: ${JSON.stringify(doc)}\n`)

const electron = spawn(process.execPath, [join(process.cwd(), 'node_modules/electron/cli.js'), process.cwd(), `--remote-debugging-port=${PORT}`], {
  env: {
    ...process.env,
    XXPANG_SMOKE_SCREENSHOT: join(root, 'shot.png'),
    XXPANG_CONFIG_DIR: configDir,
    XXPANG_CACHE_DIR: cacheDir,
    XXPANG_SMOKE_EVAL: 'new Promise((r) => setTimeout(r, 70000))'
  },
  stdio: 'ignore'
})

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let ws
let nextId = 1
const pending = new Map()
function send(method, params = {}) {
  const id = nextId++
  ws.send(JSON.stringify({ id, method, params }))
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }))
}
async function evaluate(expression) {
  const res = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (res.exceptionDetails) throw new Error(JSON.stringify(res.exceptionDetails).slice(0, 400))
  return res.result.value
}
async function connect() {
  for (let i = 0; i < 60; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
      const page = list.find((t) => t.type === 'page' && t.url.includes('index.html'))
      if (page) {
        ws = new WebSocket(page.webSocketDebuggerUrl)
        await new Promise((r, j) => ((ws.onopen = r), (ws.onerror = j)))
        ws.onmessage = (m) => {
          const msg = JSON.parse(m.data)
          const p = msg.id && pending.get(msg.id)
          if (!p) return
          pending.delete(msg.id)
          msg.error ? p.reject(new Error(msg.error.message)) : p.resolve(msg.result)
        }
        return
      }
    } catch {}
    await sleep(500)
  }
  throw new Error('no page target')
}
async function click(point) {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y, button: 'none' })
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', clickCount: 1, buttons: 1 })
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button: 'left', clickCount: 1 })
  await sleep(400)
}
async function key(keyName, code, vk, modifiers = 0) {
  await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: keyName, code, windowsVirtualKeyCode: vk, modifiers })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: keyName, code, windowsVirtualKeyCode: vk, modifiers })
  await sleep(300)
}
const VIEW = `document.querySelector('.cm-content').cmTile.root.view`
const text = () => evaluate(`${VIEW}.state.doc.toString()`)
/** Screen point at the end of the line containing `needle`. */
const lineEnd = (needle) =>
  evaluate(`(() => { const v = ${VIEW}; const d = v.state.doc.toString(); const p = d.indexOf(${JSON.stringify(needle)}) + ${JSON.stringify(needle)}.length; const c = v.coordsAtPos(p); return { x: c.left, y: (c.top + c.bottom) / 2, pos: p } })()`)
/** Places the cursor without a click (reading mode cannot take one). */
const setCursor = (pos) => evaluate(`${VIEW}.dispatch({ selection: { anchor: ${pos} } })`)
/** A screenshot on the clipboard, pasted with Ctrl+V into whatever has focus. */
async function pasteScreenshot(target) {
  const base64 = readFileSync(PNG).toString('base64')
  await evaluate(`(() => {
    const bytes = Uint8Array.from(atob('${base64}'), (c) => c.charCodeAt(0))
    const data = new DataTransfer()
    data.items.add(new File([bytes], 'image.png', { type: 'image/png' }))
    ${target}.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  })()`)
  await sleep(1200)
}
/** A real drag from the desktop: trusted drag events that carry the file path. */
async function dropFile(path, point) {
  const data = { items: [], files: [path], dragOperationsMask: 1 }
  for (const type of ['dragEnter', 'dragOver', 'drop']) {
    await send('Input.dispatchDragEvent', { type, x: point.x, y: point.y, data })
    await sleep(type === 'drop' ? 1500 : 150)
  }
}
/** Images drawn in the editor that actually loaded. */
const loadedImages = () =>
  evaluate(`(async () => {
    const imgs = [...document.querySelectorAll('.cm-content img:not(.cm-widgetBuffer)')]
    await Promise.all(imgs.map((i) => (i.complete ? null : new Promise((r) => { i.onload = i.onerror = r; setTimeout(r, 3000) }))))
    return imgs.map((i) => ({ src: decodeURIComponent(i.src), ok: i.complete && i.naturalWidth > 0 }))
  })()`)
const assets = (dir) => (existsSync(join(dir, 'assets')) ? readdirSync(join(dir, 'assets')) : [])

const results = []
function check(name, ok, detail = '') {
  results.push(ok)
  console.log(`${ok ? 'PASS' : 'FAIL'}  [images] ${name}${detail ? '  — ' + detail : ''}`)
}

try {
  await connect()
  await send('Runtime.enable')
  for (let i = 0; i < 80 && !(await evaluate(`Boolean(document.querySelector('.cm-content')?.cmTile)`)); i++) await sleep(250)
  await sleep(500)

  // 1. Paste a screenshot (edit mode): saved in assets/, linked, drawn.
  const first = await lineEnd('第一段。')
  await click(first)
  await pasteScreenshot(`${VIEW}.contentDOM`)
  const afterPaste = await text()
  const pasted = assets(vault).filter((n) => /^image-\d{8}-\d{6}.*\.png$/.test(n))
  check('pasted screenshot is saved in assets/', pasted.length === 1, assets(vault).join(','))
  check('a link is inserted on its own line after the cursor', /第一段。\n!\[image-[^\]]+\]\(assets\/image-[^)]+\.png\)\n/.test(afterPaste), JSON.stringify(afterPaste))
  let imgs = await loadedImages()
  check('the pasted image is drawn in the note', imgs.length === 1 && imgs[0].ok, JSON.stringify(imgs))
  const cursorLine = await evaluate(`(() => { const s = ${VIEW}.state; return s.doc.lineAt(s.selection.main.head).text })()`)
  check('the cursor moves below the picture, so it shows without its Markdown', !cursorLine.startsWith('!['), JSON.stringify(cursorLine))

  // 2. Ctrl+Z takes the link out again.
  await key('z', 'KeyZ', 90, 2)
  check('Ctrl+Z removes the pasted image', (await text()) === '# 图片测试\n\n第一段。\n\n第二段。\n', JSON.stringify(await text()))

  // 3. Drag a picture in from the desktop (outside the folder, spaces and Chinese in its name).
  await dropFile(picture, await lineEnd('第二段。'))
  const afterDrop = await text()
  check('dropped picture is copied into assets/', assets(vault).includes('我的 截图 (1).png'), assets(vault).join(','))
  check('the original on the desktop stays', existsSync(picture))
  check('the link is inserted where it was dropped', /第二段。\n!\[我的 截图 \(1\)\]\(<assets\/我的 截图 \(1\)\.png>\)/.test(afterDrop), JSON.stringify(afterDrop))
  imgs = await loadedImages()
  check('the dropped picture is drawn', imgs.length === 1 && imgs[0].ok, JSON.stringify(imgs))

  // 4. Reading mode: a paste or drop switches to editing and inserts the image.
  await click(await evaluate(`(() => { const r = document.querySelector('button[aria-label="阅读模式"]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })()`))
  check('switched to reading mode', (await evaluate(`${VIEW}.contentDOM.getAttribute('contenteditable')`)) === 'false')
  await setCursor((await lineEnd('第一段。')).pos)
  await pasteScreenshot('document.body')
  check('pasting in reading mode inserts the screenshot', /第一段。\n!\[image-/.test(await text()), JSON.stringify(await text()))
  check('…and switches to edit mode, so it can be typed around', (await evaluate(`${VIEW}.contentDOM.getAttribute('contenteditable')`)) === 'true')
  await click(await evaluate(`(() => { const r = document.querySelector('button[aria-label="阅读模式"]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })()`))
  check('back in reading mode before the drop', (await evaluate(`${VIEW}.contentDOM.getAttribute('contenteditable')`)) === 'false')
  const before = (await text()).split('![').length
  await dropFile(picture, await lineEnd('# 图片测试'))
  check('dropping in reading mode inserts the picture too', (await text()).split('![').length === before + 1, JSON.stringify(await text()))

  // 5. A note in the notes folder (outside the open folder): images work there too.
  await click(await evaluate(`(() => { const r = document.querySelector('.tool.notes').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })()`))
  await click(await evaluate(`(() => { const r = document.querySelector('.notes-panel .new').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })()`))
  await send('Input.insertText', { text: '带图的备忘录' })
  await key('Enter', 'Enter', 13)
  await pasteScreenshot(`${VIEW}.contentDOM`)
  check('a screenshot pasted into a note goes to the notes folder', assets(notesDir).some((n) => n.startsWith('image-')), assets(notesDir).join(','))
  imgs = await loadedImages()
  check('and is drawn in the note', imgs.length === 1 && imgs[0].ok, JSON.stringify(imgs))
  check('the note list still shows only the note', (await evaluate(`[...document.querySelectorAll('.note .title')].map((e) => e.textContent)`)).join() === '带图的备忘录')
  await sleep(1500)
  const noteFile = readdirSync(notesDir).find((n) => n.endsWith('.md'))
  check('the note saves with the image link', /!\[image-[^\]]+\]\(assets\/image-[^)]+\.png\)/.test(readFileSync(join(notesDir, noteFile), 'utf8')))
  const shot = await send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(join(root, 'note-with-image.png'), Buffer.from(shot.data, 'base64'))
} catch (error) {
  check('script', false, String(error))
} finally {
  electron.kill()
  ws?.close()
  process.exit(results.every(Boolean) ? 0 : 1)
}
