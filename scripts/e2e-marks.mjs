// End-to-end check of marking (highlight bar, shortcut, right-click menu) and
// undo / redo in the real Electron app, driven with trusted mouse and keyboard
// input through the Chrome DevTools Protocol. Uses throwaway config, cache
// and note folders, so the user's own settings and files are never touched.
// Usage (after `npm run build`): node scripts/e2e-marks.mjs <edit|reading>
import { spawn } from 'node:child_process'
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const mode = process.argv[2] === 'edit' ? 'edit' : 'reading'
const projectDir = process.cwd()
const workDir = join(tmpdir(), 'xxpang-e2e')
const PORT = 9333 + (mode === 'edit' ? 0 : 1)
const root = join(workDir, mode)
rmSync(root, { recursive: true, force: true })
const configDir = join(root, 'config')
const cacheDir = join(root, 'cache')
const notes = join(root, 'notes')
for (const dir of [configDir, cacheDir, notes]) mkdirSync(dir, { recursive: true })
const note = join(notes, 'test.md')
const ORIGINAL = '# 测试\n\n这是一段用于测试高亮和撤销的文字。\n\n第二段文字。\n'
writeFileSync(note, ORIGINAL)
writeFileSync(join(configDir, 'settings.yaml'), `defaultMode: ${mode}\nautoSave: false\nuiScale: 1.25\n`)
writeFileSync(join(configDir, 'sessions.yaml'), `workspace: ${JSON.stringify(notes)}\nopenFiles:\n  - ${JSON.stringify(note)}\nactiveFile: ${JSON.stringify(note)}\n`)

const electron = spawn(process.execPath, [join(projectDir, 'node_modules/electron/cli.js'), projectDir, `--remote-debugging-port=${PORT}`], {
  cwd: projectDir,
  env: {
    ...process.env,
    XXPANG_SMOKE_SCREENSHOT: join(root, 'shot.png'),
    XXPANG_CONFIG_DIR: configDir,
    XXPANG_CACHE_DIR: cacheDir,
    // Keeps the app open while this script drives it.
    XXPANG_SMOKE_EVAL: 'new Promise((r) => setTimeout(r, 45000))'
  },
  stdio: ['ignore', 'pipe', 'pipe']
})
electron.stderr.on('data', () => {})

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
          if (msg.id && pending.has(msg.id)) {
            const p = pending.get(msg.id)
            pending.delete(msg.id)
            msg.error ? p.reject(new Error(msg.error.message)) : p.resolve(msg.result)
          }
        }
        return
      }
    } catch {}
    await sleep(500)
  }
  throw new Error('no page target')
}

const VIEW = `document.querySelector('.cm-content')?.cmTile?.root?.view`
const docText = () => evaluate(`${VIEW}?.state.doc.toString()`)

async function mouse(type, x, y, button = 'left', clickCount = 1) {
  await send('Input.dispatchMouseEvent', { type, x, y, button, clickCount, buttons: type === 'mouseReleased' ? 0 : button === 'left' ? 1 : 2 })
}
async function drag(from, to) {
  // Press outside the old selection first: pressing inside one drags the text.
  const away = await coords((await docText()).length - 2)
  await mouse('mousePressed', away.x, away.y)
  await mouse('mouseReleased', away.x, away.y)
  await sleep(200)
  await mouse('mouseMoved', from.x, from.y, 'none')
  await mouse('mousePressed', from.x, from.y)
  for (let i = 1; i <= 5; i++) await mouse('mouseMoved', from.x + ((to.x - from.x) * i) / 5, from.y + ((to.y - from.y) * i) / 5, 'left')
  await mouse('mouseReleased', to.x, to.y)
  await sleep(300)
}
async function key(keyName, code, vk, modifiers) {
  await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: keyName, code, windowsVirtualKeyCode: vk, modifiers })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: keyName, code, windowsVirtualKeyCode: vk, modifiers })
  await sleep(300)
}
const ctrlZ = () => key('z', 'KeyZ', 90, 2)
const ctrlY = () => key('y', 'KeyY', 89, 2)
/** Screen point of a document offset (middle of the line). */
const coords = (pos) =>
  evaluate(`(() => { const v = ${VIEW}; const c = v.coordsAtPos(${pos}); return { x: c.left + 1, y: (c.top + c.bottom) / 2 } })()`)
const rectOf = (selector) =>
  evaluate(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })()`)
async function click(point, button = 'left') {
  await mouse('mouseMoved', point.x, point.y, 'none')
  await mouse('mousePressed', point.x, point.y, button)
  await mouse('mouseReleased', point.x, point.y, button)
  await sleep(300)
}

const results = []
function check(name, ok, detail = '') {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  [${mode}] ${name}${detail ? '  — ' + detail : ''}`)
}

try {
  await connect()
  await send('Runtime.enable')
  // Wait for the note itself, not just an editor: a slow start once failed this check.
  for (let i = 0; i < 80 && (await evaluate(`${VIEW}?.state.doc.toString() ?? null`)) !== ORIGINAL; i++) await sleep(250)
  check('editor loaded', (await docText()) === ORIGINAL)
  check('mode', true, await evaluate(`${VIEW}.state.readOnly ? 'read-only' : 'editable'`))

  const text = await docText()
  const start = text.indexOf('用于测试')
  const end = start + 4

  if (mode === 'reading') {
    const paragraph = text.indexOf('这是一段')
    const last = text.indexOf('\n', paragraph)
    await drag(await coords(paragraph - 1), await coords(last))
    const painted = await evaluate(`(() => {
      const view = ${VIEW}
      const lineTop = view.coordsAtPos(${paragraph}).top
      const rects = [...document.querySelectorAll('.cm-selectionBackground')].map((el) => el.getBoundingClientRect())
      const { from, to } = view.state.selection.main
      return { text: view.state.sliceDoc(from, to), before: rects.some((r) => r.height > 0 && r.top < lineTop - 2) }
    })()`)
    check('selecting from a paragraph gap leaves no highlighted blank strip', painted.text === text.slice(paragraph, last) && !painted.before, JSON.stringify(painted))
  }

  // 1. Drag-select, click the yellow dot, Ctrl+Z.
  await drag(await coords(start), await coords(end))
  const sel = await evaluate(`(() => { const s = ${VIEW}.state.selection.main; return ${VIEW}.state.sliceDoc(s.from, s.to) })()`)
  check('drag selects text', sel === '用于测试', JSON.stringify(sel))
  const dot = await rectOf('.cm-mark-yellow')
  check('mark bar shows after drag', Boolean(dot))
  if (dot) {
    await click(dot)
    const marked = await docText()
    check('yellow dot highlights', marked.includes('==用于测试=='), JSON.stringify(marked.split('\n')[2]))
    await ctrlZ()
    const undone = await docText()
    check('Ctrl+Z undoes the bar highlight', undone === ORIGINAL, JSON.stringify(undone.split('\n')[2]))
    await ctrlY()
    check('Ctrl+Y redoes it', (await docText()).includes('==用于测试=='))
    await ctrlZ()
  }

  // 2. Shortcut highlight then Ctrl+Z.
  check('back to the original before step 2', (await docText()) === ORIGINAL)
  await drag(await coords(start), await coords(end))
  await key('H', 'KeyH', 72, 2 | 8)
  check('Ctrl+Shift+H highlights', (await docText()).includes('==用于测试=='))
  await ctrlZ()
  check('Ctrl+Z undoes the shortcut highlight', (await docText()) === ORIGINAL)

  // 3. Right-click menu highlight then Ctrl+Z.
  await drag(await coords(start), await coords(end))
  const mid = await coords(start + 2)
  await click(mid, 'right')
  const item = await evaluate(`(() => { const b = [...document.querySelectorAll('button')].find((e) => e.textContent.includes('高亮：绿色')); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })()`)
  check('right-click menu offers highlight', Boolean(item))
  if (item) {
    await click(item)
    check('menu highlights green', (await docText()).includes('<mark class="green">'))
    await ctrlZ()
    check('Ctrl+Z undoes the menu highlight', (await docText()) === ORIGINAL)
  }

  // 4. Toolbar undo button.
  await drag(await coords(start), await coords(end))
  await key('H', 'KeyH', 72, 2 | 8)
  const undoButton = await rectOf('button[aria-label="撤销"]')
  const disabled = await evaluate(`document.querySelector('button[aria-label="撤销"]')?.disabled`)
  check('toolbar undo enabled after marking', disabled === false)
  if (undoButton && !disabled) {
    await click(undoButton)
    check('toolbar undo reverts', (await docText()) === ORIGINAL)
  }

  // 5. Hovering a file in the sidebar shows its times.
  const row = await rectOf('.row[data-kind="file"]')
  check('sidebar lists the note', Boolean(row))
  if (row) {
    await mouse('mouseMoved', row.x, row.y, 'none')
    await sleep(1200)
    const tip = await evaluate(`document.querySelector('.tooltip span')?.textContent ?? null`)
    const ok = typeof tip === 'string' && /^最后修改于 \d{4}-\d\d-\d\d \d\d:\d\d\n创建于 \d{4}-\d\d-\d\d \d\d:\d\d$/.test(tip)
    check('hover shows modified and created, as in Obsidian', ok, JSON.stringify(tip))
    const look = await evaluate(`(() => { const t = document.querySelector('.tooltip'); const s = t && getComputedStyle(t, '::before'); return t ? { arrow: s.content !== 'none' && s.content !== '', centered: getComputedStyle(t.querySelector('span')).textAlign } : null })()`)
    check('tooltip has the arrow and centered lines', look?.arrow === true && look?.centered === 'center', JSON.stringify(look))
    const shot = await send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(join(root, 'hover.png'), Buffer.from(shot.data, 'base64'))
    await mouse('mouseMoved', row.x + 600, row.y + 200, 'none')
    await sleep(400)
    check('tooltip hides when the pointer leaves', !(await evaluate(`Boolean(document.querySelector('.tooltip'))`)))
  }

  // 6. Saving changes the file in place: its creation time stays.
  const createdBefore = statSync(note).birthtimeMs
  await sleep(1200)
  await drag(await coords(start), await coords(end))
  await key('H', 'KeyH', 72, 2 | 8)
  await key('s', 'KeyS', 83, 2)
  await sleep(800)
  const onDisk = readFileSync(note, 'utf8')
  const after = statSync(note)
  check('Ctrl+S writes the mark to disk', onDisk.includes('==用于测试=='))
  check('saving keeps the creation time', after.birthtimeMs === createdBefore, `${new Date(createdBefore).toISOString()} → ${new Date(after.birthtimeMs).toISOString()}`)
  check('modified time moves on', after.mtimeMs > createdBefore)
  const status = await evaluate(`document.querySelector('.statusbar, .status-bar, footer')?.textContent ?? ''`)
  check('app sees its own save, no conflict', status.includes('已保存') && !status.includes('磁盘上的文件已更改'), JSON.stringify(status.trim().slice(0, 40)))
  check('no temp file left next to the note', readdirSync(notes).every((n) => !n.endsWith('.tmp')), readdirSync(notes).join(','))
  if (mode === 'edit') {
    // Wide enough that the writing tools stay on the toolbar at any interface scale; the test is about height.
    await send('Emulation.setDeviceMetricsOverride', { width: 1100, height: 360, deviceScaleFactor: 1, mobile: false })
    await sleep(200)
    await click(await rectOf('button[aria-label="格式与插入"]'))
    const menu = await evaluate(`(() => {
      const el = document.querySelector('.panel[aria-label="格式与插入"]')
      const bounds = el.getBoundingClientRect()
      return { top: bounds.top, toolbar: document.querySelector('.toolbar').getBoundingClientRect().bottom, bottom: bounds.bottom, height: innerHeight, scrollable: el.scrollHeight > el.clientHeight && getComputedStyle(el).overflowY === 'auto', fits: el.scrollHeight <= el.clientHeight + 1 }
    })()`)
    check('the format panel clears the title bar and fits (or scrolls) in a short window', menu.top >= menu.toolbar && menu.bottom <= menu.height - 4 && (menu.scrollable || menu.fits), JSON.stringify(menu))
    await key('ArrowUp', 'ArrowUp', 38, 0)
    check('keyboard navigation scrolls the last panel button into view', await evaluate(`(() => {
      const el = document.querySelector('.panel[aria-label="格式与插入"]')
      const last = [...el.querySelectorAll('button')].at(-1)
      const bounds = el.getBoundingClientRect()
      return document.activeElement === last && last.getBoundingClientRect().bottom <= bounds.bottom
    })()`))
    await key('Escape', 'Escape', 27, 0)
    // A cramped toolbar folds groups into 更多 instead of squeezing or wrapping its buttons.
    await send('Emulation.setDeviceMetricsOverride', { width: 560, height: 500, deviceScaleFactor: 1, mobile: false })
    await sleep(400)
    const fit = await evaluate(`(() => {
      const buttons = [...document.querySelectorAll('.toolbar .tools button')].filter((b) => b.offsetParent)
      return { tall: buttons.filter((b) => b.getBoundingClientRect().height > 32).map((b) => b.getAttribute('aria-label')), right: Math.round(document.querySelector('.toolbar .tools').getBoundingClientRect().right), width: innerWidth, writing: Boolean(document.querySelector('.toolbar .group.writing')?.offsetParent) }
    })()`)
    check('a narrow toolbar keeps every button on one line, inside the window', fit.tall.length === 0 && fit.right <= fit.width, JSON.stringify(fit))
    await click(await rectOf('button[aria-label="更多"]'))
    await sleep(200)
    const folded = await evaluate(`[...document.querySelectorAll('.menu button')].map((b) => b.textContent.trim())`)
    check('folded groups are listed in 更多', ['显示大纲', '导出', ...(fit.writing ? [] : ['格式与插入', '清单'])].every((w) => folded.some((t) => t.includes(w))), JSON.stringify({ writing: fit.writing, folded }))
    await key('Escape', 'Escape', 27, 0)
  }
  if (mode === 'reading') {
    // Toolbar: the mode is a labeled control, and nothing needs a remembered shortcut.
    await key('Escape', 'Escape', 27, 0)
    const checked = () => evaluate(`document.querySelector('.modes [aria-checked="true"]')?.getAttribute('aria-label') ?? null`)
    check('the mode control shows reading mode', (await checked()) === '阅读模式', String(await checked()))
    await click(await rectOf('button[aria-label="格式与插入"]'))
    await sleep(200)
    check('Aa in reading mode switches to edit and opens the format panel', (await checked()) === '编辑模式' && (await evaluate(`Boolean(document.querySelector('.panel[aria-label="格式与插入"]'))`)), String(await checked()))
    await key('Escape', 'Escape', 27, 0)
    await click(await rectOf('button[aria-label="阅读模式"]'))
    check('one click on 阅读 returns to reading mode', (await checked()) === '阅读模式')
    await click(await rectOf('button[aria-label="更多"]'))
    await sleep(200)
    const more = await evaluate(`[...document.querySelectorAll('.menu button')].map((b) => b.textContent.trim())`)
    check('the 更多 menu lists alignment, settings and all commands', ['正文', '设置', '所有命令'].every((w) => more.some((t) => t.includes(w))), JSON.stringify(more))
    await key('Escape', 'Escape', 27, 0)
  }
} catch (error) {
  check('script', false, String(error))
} finally {
  writeFileSync(join(root, 'results.json'), JSON.stringify(results, null, 2))
  electron.kill()
  ws?.close()
  process.exit(results.every((r) => r.ok) ? 0 : 1)
}
