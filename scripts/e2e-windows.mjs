// Exercise native editor windows with isolated documents and settings.
// Usage (after npm run build): node scripts/e2e-windows.mjs
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import electron from 'electron'

const MAIN_PORT = 9371
const PAGE_PORT = 9372
const root = mkdtempSync(join(tmpdir(), 'xxpang-windows-'))
const config = join(root, 'config')
const workspace = join(root, 'workspace')
mkdirSync(config)
mkdirSync(workspace)
const first = join(workspace, 'first.md')
const second = join(workspace, 'second.md')
writeFileSync(first, '# First window\n')
writeFileSync(second, '# Second window\n')
writeFileSync(join(config, 'settings.yaml'), 'appearance: light\ndefaultMode: edit\nautoSave: false\n')
writeFileSync(join(config, 'sessions.yaml'), [
  'workspace: ' + JSON.stringify(workspace), 'openFiles:', '  - ' + JSON.stringify(first),
  'activeFile: ' + JSON.stringify(first), 'sidebarVisible: true'
].join('\n'))

const processUnderTest = spawn(electron, [
  '--inspect=' + MAIN_PORT, process.cwd(), '--remote-debugging-port=' + PAGE_PORT, workspace
], {
  windowsHide: true,
  stdio: 'ignore',
  env: {
    ...process.env,
    XXPANG_SMOKE_SCREENSHOT: join(root, 'shot.png'),
    XXPANG_CONFIG_DIR: config,
    XXPANG_CACHE_DIR: join(root, 'cache'),
    XXPANG_NOTES_DIR: join(root, 'notes'),
    XXPANG_SMOKE_EVAL: 'new Promise(() => {})'
  }
})
const exit = new Promise((resolve) => processUnderTest.once('exit', resolve))
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
async function until(probe, message) {
  for (let attempt = 0; attempt < 80; attempt++) {
    const result = await probe()
    if (result) return result
    await sleep(100)
  }
  throw new Error(message)
}

async function targets(port) {
  const response = await fetch('http://127.0.0.1:' + port + '/json/list').catch(() => null)
  return response?.ok ? response.json() : []
}

const connections = []
async function connect(target) {
  const socket = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true })
    socket.addEventListener('error', reject, { once: true })
  })
  let nextId = 0
  const pending = new Map()
  const drags = []
  socket.addEventListener('message', ({ data }) => {
    const response = JSON.parse(data)
    if (response.method === 'Input.dragIntercepted') drags.push(response.params.data)
    const call = pending.get(response.id)
    if (!call) return
    pending.delete(response.id)
    if (response.error) call.reject(new Error(response.error.message))
    else call.resolve(response.result)
  })
  socket.addEventListener('close', () => {
    for (const call of pending.values()) call.reject(new Error('Debugger disconnected.'))
    pending.clear()
  })
  const connection = {
    close: () => socket.close(),
    takeDrag: () => drags.shift(),
    send(method, params) {
      const id = ++nextId
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject })
        socket.send(JSON.stringify({ id, method, params }))
      })
    },
    async eval(expression) {
      const result = await connection.send('Runtime.evaluate', { expression, returnByValue: true })
      if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails))
      return result.result.value
    }
  }
  connections.push(connection)
  return connection
}

const selected = (page) => page.eval("document.querySelector('.tab.selected .tab-title')?.textContent")
const contents = (page) => page.eval('window.__xxpangView?.state.doc.toString()')
const edit = (page, text) => page.eval(
  '(() => { const view = window.__xxpangView; view.dispatch({ changes: { from: view.state.doc.length, insert: ' + JSON.stringify(text) + ' } }) })()'
)
const save = (page) => page.eval("window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, cancelable: true }))")
const pageTargets = async () => (await targets(PAGE_PORT)).filter((target) => target.type === 'page' && target.url.includes('index.html'))
const windowApi = "process.mainModule.require('electron').BrowserWindow"

async function menuOpen(page, selector) {
  await until(() => page.eval('Boolean(document.querySelector(' + JSON.stringify(selector) + '))'), 'The file or tab for the context menu did not appear.')
  await page.eval('document.querySelector(' + JSON.stringify(selector) + ").dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 140, clientY: 70 }))")
  await until(() => page.eval("Boolean([...document.querySelectorAll('.menu button')].find(b => b.textContent.trim() === '在新窗口打开'))"), 'The context menu has no new-window action.')
  await page.eval("[...document.querySelectorAll('.menu button')].find(b => b.textContent.trim() === '在新窗口打开').click()")
}

const pointIn = (page, selector, horizontal = 0.5) => page.eval(
  '(() => { const r = document.querySelector(' + JSON.stringify(selector) + ').getBoundingClientRect(); return { x: r.x + r.width * ' + horizontal + ', y: r.y + r.height / 2 } })()'
)
const dragMime = 'application/x-xxpang-markdown-tab'

async function startDrag(page) {
  await page.send('Input.setInterceptDrags', { enabled: true })
  const point = await pointIn(page, '.tab.selected .tab-main')
  await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point })
  await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', buttons: 1, clickCount: 1 })
  await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y + 24, button: 'left', buttons: 1 })
  const data = await until(() => page.takeDrag(), 'Chromium did not start a native drag from the tab.')
  assert.ok(data.items.some((item) => item.mimeType === dragMime))
  return data
}

async function dropAt(page, selector, data, horizontal) {
  const point = await pointIn(page, selector, horizontal)
  for (const type of ['dragEnter', 'dragOver', 'drop']) await page.send('Input.dispatchDragEvent', { type, ...point, data })
}

try {
  const main = await connect(await until(async () => (await targets(MAIN_PORT))[0], 'No main-process debugger.'))
  const mainTarget = await until(async () => (await pageTargets())[0], 'The main editor did not open.')
  const primary = await connect(mainTarget)
  const primaryId = await main.eval(windowApi + '.getAllWindows()[0].id')
  await until(async () => (await selected(primary)) === 'first.md', 'The main file did not load.')

  async function openAuxiliary(selector, name) {
    await menuOpen(primary, selector)
    const pageTarget = await until(
      async () => (await pageTargets()).find((page) => page.id !== mainTarget.id),
      'The document did not open in a second native window.'
    )
    const page = await connect(pageTarget)
    await until(async () => (await selected(page)) === name, 'The secondary file did not load.')
    await until(async () => (await page.eval('document.title')).startsWith(name + ' · '), 'The window title does not show its document.')
    assert.equal(await selected(primary), 'first.md')
    assert.equal(await page.eval("document.querySelectorAll('.tab').length"), 1)
    const id = await main.eval(windowApi + '.getAllWindows().find(w => w.id !== ' + primaryId + ').id')
    return { page, id, target: pageTarget }
  }
  const closeWindow = (id) => main.eval(windowApi + '.fromId(' + id + ').close()')
  const alertButton = (page, id) => page.eval("Boolean(document.querySelector('[role=alertdialog] [data-id=" + id + "]'))")
  const clickAlert = (page, id) => page.eval("document.querySelector('[role=alertdialog] [data-id=" + id + "]').click()")

  const auxiliary = await openAuxiliary('.row[data-kind="file"][data-index="1"]', 'second.md')
  await edit(primary, 'Edited in primary.\n')
  await edit(auxiliary.page, 'Edited in secondary.\n')
  await save(primary)
  await save(auxiliary.page)
  await until(() => readFileSync(first, 'utf8').includes('Edited in primary.'), 'Primary save did not reach the first file.')
  await until(() => readFileSync(second, 'utf8').includes('Edited in secondary.'), 'Secondary save did not reach the second file.')
  assert.ok(!(await contents(primary)).includes('Edited in secondary.'))
  assert.ok(!(await contents(auxiliary.page)).includes('Edited in primary.'))
  await auxiliary.page.eval("document.querySelector('button[aria-label=\"切换深色\"]').click()")
  await until(() => primary.eval("document.documentElement.dataset.appearance === 'dark'"), 'The shared theme did not reach the main window.')
  console.log('PASS: sidebar opens a distinct window, edits and saves are separate, settings are shared.')

  await edit(auxiliary.page, 'Keep this on close.\n')
  await closeWindow(auxiliary.id)
  await until(() => alertButton(auxiliary.page, 'cancel'), 'The secondary window missed the unsaved-changes prompt.')
  await clickAlert(auxiliary.page, 'cancel')
  await until(async () => !(await alertButton(auxiliary.page, 'cancel')), 'The canceled prompt did not close.')
  assert.ok((await contents(auxiliary.page)).includes('Keep this on close.'))
  await closeWindow(auxiliary.id)
  await until(() => alertButton(auxiliary.page, 'save'), 'The second close did not ask to save.')
  await clickAlert(auxiliary.page, 'save').catch(() => undefined)
  await until(async () => !(await pageTargets()).some((page) => page.id === auxiliary.target.id), 'The secondary window did not close.')
  assert.ok(readFileSync(second, 'utf8').includes('Keep this on close.'))
  assert.equal(await selected(primary), 'first.md')
  console.log('PASS: closing the second window can be canceled, and Save closes only that window.')

  await primary.eval("document.querySelector('.row[data-kind=file][data-index=\"1\"]').click()")
  await until(async () => (await selected(primary)) === 'second.md', 'The second file did not open as a tab.')
  const diskBeforeDrag = readFileSync(second, 'utf8')
  await edit(primary, 'Unsaved during drag.\n')

  const cancelDrag = await startDrag(primary)
  await primary.send('Input.dispatchDragEvent', { type: 'dragCancel', x: 0, y: 0, data: cancelDrag })
  await until(async () => !(await primary.eval("Boolean(document.querySelector('.tab-detach-hint'))")), 'Cancel did not clear the drag state.')
  assert.equal((await pageTargets()).length, 1)
  assert.equal(await selected(primary), 'second.md')

  await dropAt(primary, '.tab:first-child', await startDrag(primary), 0.25)
  await until(() => primary.eval("document.querySelector('.tab:first-child .tab-title').textContent === 'second.md'"), 'Dragging within the strip did not reorder the tabs.')
  assert.equal((await pageTargets()).length, 1)

  const detachData = await startDrag(primary)
  await dropAt(primary, '.main', detachData)
  const detachedTarget = await until(async () => (await pageTargets()).find((page) => page.id !== mainTarget.id), 'Dropping on the editor did not detach the tab.')
  const detached = await connect(detachedTarget)
  await until(async () => (await selected(detached)) === 'second.md', 'The detached tab did not restore its document.')
  await until(async () => (await selected(primary)) === 'first.md', 'The source kept the moved tab.')
  assert.equal(await primary.eval("document.querySelectorAll('.tab').length"), 1)
  assert.ok((await contents(detached)).includes('Unsaved during drag.'))
  assert.equal(readFileSync(second, 'utf8'), diskBeforeDrag)
  assert.equal(await detached.eval("Boolean(document.querySelector('.tab.selected.dirty'))"), true)
  await detached.eval("document.querySelector('button[aria-label=撤销]').click()")
  await until(async () => !(await contents(detached)).includes('Unsaved during drag.'), 'The detached tab lost its undo history.')
  await detached.eval("document.querySelector('button[aria-label=重做]').click()")
  await until(async () => (await contents(detached)).includes('Unsaved during drag.'), 'The detached tab lost its redo history.')

  await primary.eval("document.querySelector('.row[data-kind=file][data-index=\"1\"]').click()")
  await until(async () => (await selected(primary)) === 'second.md', 'The test could not reopen the same file in the destination.')
  const rejectedData = await startDrag(detached)
  await dropAt(primary, '.drag-space', rejectedData)
  await until(() => primary.eval("document.body.textContent.includes('这个窗口已打开同一文件')"), 'An existing tab did not prevent replacing its contents.')
  // CDP delivered the drop through another target; end the intercepted source gesture too.
  await detached.send('Input.dispatchDragEvent', { type: 'dragCancel', x: 0, y: 0, data: rejectedData })
  assert.ok((await contents(detached)).includes('Unsaved during drag.'))
  assert.equal(await contents(primary), diskBeforeDrag)
  await primary.eval("document.querySelector('.tab.selected .tab-close').click()")
  await until(async () => (await selected(primary)) === 'first.md', 'The existing test tab did not close.')

  const returnData = await startDrag(detached)
  await until(() => primary.eval("Boolean(document.querySelector('.drag-space.drop-ready'))"), 'The source tab strip did not accept the returning drag.')
  await dropAt(primary, '.drag-space', returnData)
  await until(async () => (await selected(primary)) === 'second.md', 'The returning tab did not rejoin the original window.')
  await until(async () => !(await pageTargets()).some((page) => page.id === detachedTarget.id), 'The empty detached window did not close.')
  assert.ok((await contents(primary)).includes('Unsaved during drag.'))
  assert.equal(await primary.eval("document.querySelectorAll('.tab').length"), 2)
  assert.equal(readFileSync(second, 'utf8'), diskBeforeDrag)
  await save(primary)
  await until(() => readFileSync(second, 'utf8').includes('Unsaved during drag.'), 'The rejoined tab could not save.')
  await primary.eval("document.querySelector('.tab.selected .tab-close').click()")
  await until(async () => (await selected(primary)) === 'first.md', 'Closing the returned tab changed the first document.')
  console.log('PASS: trusted tab drag cancels, detaches, and rejoins with unsaved text and undo/redo.')

  // A pending autosave must not fire in the source while the tab moves.
  const settingsFile = join(config, 'settings.yaml')
  const settingsBefore = readFileSync(settingsFile, 'utf8')
  writeFileSync(settingsFile, settingsBefore.replace('autoSave: false', 'autoSave: true\nautoSaveDelayMs: 300'))
  await sleep(1500)
  await primary.eval("document.querySelector('.row[data-kind=file][data-index=\"1\"]').click()")
  await until(async () => (await selected(primary)) === 'second.md', 'The second file did not reopen for the autosave move.')
  await edit(primary, 'Autosave during move.\n')
  await dropAt(primary, '.main', await startDrag(primary))
  const movedTarget = await until(async () => (await pageTargets()).find((page) => page.id !== mainTarget.id), 'The autosave move did not open a window.')
  const moved = await connect(movedTarget)
  await until(async () => (await selected(moved)) === 'second.md', 'The moved tab did not arrive.')
  await until(async () => (await primary.eval("document.querySelectorAll('.tab').length")) === 1, 'The source kept a copy of the tab after an autosave during the move.')
  await until(() => readFileSync(second, 'utf8').includes('Autosave during move.'), 'The moved tab did not autosave.')
  await until(async () => !(await moved.eval("Boolean(document.querySelector('.tab.selected.dirty'))")), 'The moved tab stayed unsaved.')
  assert.equal(await moved.eval("Boolean(document.querySelector('.tab.selected .tab-title.warn'))"), false)
  writeFileSync(settingsFile, settingsBefore)
  await sleep(1500)
  await closeWindow(await main.eval(windowApi + '.getAllWindows().find(w => w.id !== ' + primaryId + ').id'))
  await until(async () => !(await pageTargets()).some((page) => page.id === movedTarget.id), 'The moved window did not close.')
  console.log('PASS: a pending autosave waits for the moved tab instead of splitting it.')

  const duplicate = await openAuxiliary('.tab.selected', 'first.md')
  await sleep(500)
  await edit(primary, 'Reload me in the other window.\n')
  await save(primary)
  await until(async () => (await contents(duplicate.page)).includes('Reload me in the other window.'), 'A clean secondary window did not reload.')
  await closeWindow(primaryId)
  await until(async () => !(await pageTargets()).some((page) => page.id === mainTarget.id), 'The main window did not close.')
  await edit(duplicate.page, 'Remaining window can save.\n')
  await save(duplicate.page)
  await until(() => readFileSync(first, 'utf8').includes('Remaining window can save.'), 'The remaining window could not save.')
  await closeWindow(duplicate.id)
  main.close()
  await until(() => processUnderTest.exitCode !== null, 'The app did not quit after the last window closed.')
  assert.equal(await exit, 0)
  const session = readFileSync(join(config, 'sessions.yaml'), 'utf8')
  assert.ok(session.includes('first.md') && !session.includes('second.md'))
  console.log('PASS: tab menu works, disk edits reload, and the remaining window stays usable.')
} finally {
  for (const connection of connections) connection.close()
  if (processUnderTest.exitCode === null) processUnderTest.kill()
}
