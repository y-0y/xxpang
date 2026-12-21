// End-to-end check of Notes in the real Electron app, driven with trusted
// mouse and keyboard input through the Chrome DevTools Protocol. Uses
// throwaway config, cache and notes folders.
// Usage (after `npm run build`): node scripts/e2e-notes.mjs [retroma-light|retroma]
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import electronPath from 'electron'

const PORT = 9341
const theme = process.argv[2] ?? 'sage'
const appearance = theme === 'retroma' ? 'dark' : 'light'
const root = mkdtempSync(join(tmpdir(), 'xxpang-notes-'))
const configDir = join(root, 'config')
const cacheDir = join(root, 'cache')
const notesDir = join(root, 'Notes')
for (const dir of [configDir, cacheDir, notesDir]) mkdirSync(dir, { recursive: true })
const old = join(notesDir, 'old.md')
writeFileSync(old, '# 上周的会议\n讨论了项目进度')
const lastWeek = new Date(Date.now() - 4 * 86_400_000)
utimesSync(old, lastWeek, lastWeek)
// Notes should save despite the disabled, long delay for ordinary files.
writeFileSync(join(configDir, 'settings.yaml'), `appearance: ${appearance}\n${appearance}Theme: ${theme}\ndefaultMode: reading\nautoSave: false\nautoSaveDelayMs: 10000\nnotesDir: ${JSON.stringify(notesDir)}\n`)
writeFileSync(join(configDir, 'sessions.yaml'), 'workspace: null\nopenFiles: []\n')

const electron = spawn(electronPath, [process.cwd(), `--remote-debugging-port=${PORT}`], {
  env: {
    ...process.env,
    XXPANG_SMOKE_SCREENSHOT: join(root, 'shot.png'),
    XXPANG_CONFIG_DIR: configDir,
    XXPANG_CACHE_DIR: cacheDir,
    XXPANG_SMOKE_EVAL: 'new Promise((r) => setTimeout(r, 60000))'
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

async function mouse(type, x, y, button = 'left') {
  await send('Input.dispatchMouseEvent', { type, x, y, button, clickCount: 1, buttons: type === 'mouseReleased' ? 0 : button === 'left' ? 1 : 2 })
}
async function click(point, button = 'left') {
  await mouse('mouseMoved', point.x, point.y, 'none')
  await mouse('mousePressed', point.x, point.y, button)
  await mouse('mouseReleased', point.x, point.y, button)
  await sleep(400)
}
const rectOf = (selector) =>
  evaluate(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })()`)
const textOf = (selector) => evaluate(`[...document.querySelectorAll(${JSON.stringify(selector)})].map((e) => e.textContent.trim())`)
async function key(keyName, code, vk, modifiers = 0) {
  await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: keyName, code, windowsVirtualKeyCode: vk, modifiers })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: keyName, code, windowsVirtualKeyCode: vk, modifiers })
  await sleep(150)
}
const type = (text) => send('Input.insertText', { text })
async function menuItem(label) {
  const point = await evaluate(`(() => { const b = [...document.querySelectorAll('button')].find((e) => e.textContent.trim().startsWith(${JSON.stringify(label)})); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })()`)
  if (point) await click(point)
  return Boolean(point)
}
const noteFiles = () => readdirSync(notesDir).filter((n) => n.endsWith('.md'))

const results = []
function check(name, ok, detail = '') {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'}  [notes] ${name}${detail ? '  — ' + detail : ''}`)
}

try {
  await connect()
  await send('Runtime.enable')
  for (let i = 0; i < 40 && !(await rectOf('.tool.notes')); i++) await sleep(250)

  // 1. The ribbon button opens the notes list.
  const button = await rectOf('.tool.notes')
  check('ribbon has a Notes button', Boolean(button))
  await click(button)
  await sleep(500)
  check('sidebar shows the notes panel', Boolean(await rectOf('.notes-panel')))
  check('existing note listed under "过去 7 天"', JSON.stringify(await textOf('.notes-panel .group')).includes('过去 7 天') && (await textOf('.note .title')).includes('上周的会议'))
  check('ribbon button shows it is on', await evaluate(`document.querySelector('.tool.notes').classList.contains('on')`))

  // 2. New note: a file appears, opens for typing, saves itself, and its first line names it.
  await click(await rectOf('.notes-panel .new'))
  await sleep(600)
  const created = noteFiles().filter((n) => n !== 'old.md')
  check('new note creates one Markdown file', created.length === 1, created.join(','))
  check('new note opens in edit mode', (await evaluate(`document.querySelector('.cm-content')?.getAttribute('contenteditable')`)) === 'true')
  await type('购物清单')
  await key('Enter', 'Enter', 13)
  await type('牛奶 鸡蛋')
  await sleep(300)
  check('tab is named after the first line', (await textOf('.tab-title')).includes('购物清单'), JSON.stringify(await textOf('.tab-title')))
  check('list row follows the typing', (await textOf('.note.selected .title'))[0] === '购物清单', JSON.stringify(await textOf('.note.selected')))
  await sleep(1500)
  const onDisk = created[0] ? readFileSync(join(notesDir, created[0]), 'utf8') : ''
  check('note saves itself with autosave off', onDisk === '购物清单\n牛奶 鸡蛋', JSON.stringify(onDisk))
  check('new note sits under "今天", above older ones', JSON.stringify(await textOf('.notes-panel .group')).startsWith('["今天"'))

  const layout = await evaluate(`(() => {
    const panel = document.querySelector('.notes-panel')
    const row = panel.querySelector('.note.selected')
    const group = row.closest('.note-group')
    const title = row.querySelector('.title').getBoundingClientRect()
    const date = row.querySelector('.date').getBoundingClientRect()
    const preview = row.querySelector('.preview').getBoundingClientRect()
    const dot = getComputedStyle(row, '::after')
    return {
      searchRadius: getComputedStyle(panel.querySelector('.search')).borderTopLeftRadius,
      rail: getComputedStyle(group, '::before').width,
      dot: dot.width,
      halo: dot.boxShadow,
      paper: getComputedStyle(row).backgroundColor === getComputedStyle(document.querySelector('.main')).backgroundColor,
      aligned: title.right <= date.left && Math.abs(title.bottom - date.bottom) < 4 && preview.top >= title.bottom && preview.width > title.width
    }
  })()`)
  if (theme === 'sage') {
    check('flat notes have a recessed search field and slim selection mark', layout.searchRadius === '8px' && layout.rail === 'auto' && layout.dot === '2px', JSON.stringify(layout))
  } else {
    check('Retroma notes show a capsule, date rail and paper selection', layout.searchRadius === '999px' && layout.rail === '1.5px' && layout.dot === '8px' && layout.halo !== 'none' && layout.paper, JSON.stringify(layout))
    check('title and time share the first row above the full-width preview', layout.aligned, JSON.stringify(layout))
  }

  await evaluate("document.querySelector('.note.selected').focus()")
  await key('End', 'End', 35)
  check('End moves focus to the older note without changing the open note',
    await evaluate("document.activeElement.classList.contains('note') && document.activeElement.textContent.includes('上周的会议') && document.querySelector('.note.selected .title').textContent === '购物清单'"))
  await key('Home', 'Home', 36)
  check('Home returns to the first note, the only notes-list Tab stop',
    await evaluate(`document.activeElement.matches('.note.selected') && document.querySelectorAll('.note[tabindex="0"]').length === 1`))
  await evaluate("document.querySelector('.cm-content').focus()")

  // 2b. Checklist, as in Notes on the iPhone: one button turns the line into
  // a checklist item, Enter adds the next one, clicking a circle ticks it.
  const doc = () => evaluate(`document.querySelector('.cm-content').cmTile.root.view.state.doc.toString()`)
  const checklistButton = await rectOf('button[aria-label="清单"]')
  check('toolbar has a checklist button', Boolean(checklistButton))
  if (checklistButton) {
    await click(checklistButton)
    check('button turns the line into a checklist item', (await doc()) === '购物清单\n- [ ] 牛奶 鸡蛋', JSON.stringify(await doc()))
    await key('End', 'End', 35)
    await key('Enter', 'Enter', 13)
    await type('面包')
    check('Enter starts the next item', (await doc()) === '购物清单\n- [ ] 牛奶 鸡蛋\n- [ ] 面包', JSON.stringify(await doc()))
    await click(await rectOf('.cm-lp-task'))
    check('clicking the box ticks the item', (await doc()).includes('- [x] 牛奶 鸡蛋'), JSON.stringify(await doc()))
    check('a ticked item is drawn as done', await evaluate(`Boolean(document.querySelector('.cm-lp-task.is-checked'))`))
    await key('z', 'KeyZ', 90, 2)
    check('Ctrl+Z unticks it', (await doc()).includes('- [ ] 牛奶 鸡蛋'))
    await key('y', 'KeyY', 89, 2)
    await sleep(1500)
    const saved = readFileSync(join(notesDir, created[0]), 'utf8')
    check('ticked checklist is saved', saved === '购物清单\n- [x] 牛奶 鸡蛋\n- [ ] 面包', JSON.stringify(saved))
    // Reading mode: ticking still works (and nothing else can be typed).
    await click(await rectOf('button[aria-label="阅读模式"]'))
    check('switched to reading mode', (await evaluate(`document.querySelector('.cm-content').getAttribute('contenteditable')`)) === 'false')
    const boxes = await evaluate(`[...document.querySelectorAll('.cm-lp-task')].map((b) => { const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })`)
    await click(boxes[1])
    check('reading mode ticks items too', (await doc()).includes('- [x] 面包'), JSON.stringify(await doc()))
  }

  // 3. Pin from the right-click menu.
  const row = await evaluate(`(() => { const b = [...document.querySelectorAll('.note')].find((e) => e.textContent.includes('上周的会议')); const r = b.getBoundingClientRect(); return { x: r.left + 40, y: r.top + r.height / 2 } })()`)
  await click(row, 'right')
  check('menu offers pinning', await menuItem('置顶备忘录'))
  await sleep(500)
  check('pinned note moves to "置顶"', (await textOf('.notes-panel .group'))[0] === '置顶')
  check('pin is stored next to the notes', readFileSync(join(notesDir, '.pinned.json'), 'utf8').includes('old.md'))

  // 4. Search.
  await click(await rectOf('.notes-panel .search input'))
  await type('鸡蛋')
  await sleep(300)
  check('search finds notes by their text', JSON.stringify(await textOf('.note .title')) === '["购物清单"]', JSON.stringify(await textOf('.note .title')))
  await click(await rectOf('.notes-panel .clear'))
  check('clearing notes search returns keyboard focus', await evaluate("document.activeElement.matches('.notes-panel .search input')"))

  // 5. New note while an empty one is in front reuses it.
  await click(await rectOf('.notes-panel .new'))
  await sleep(500)
  await click(await rectOf('.notes-panel .new'))
  await sleep(500)
  check('blank notes do not pile up', noteFiles().length === 3, noteFiles().join(','))

  const fresh = join(notesDir, noteFiles().find((name) => name !== 'old.md' && name !== created[0]))
  await type('持续编辑')
  for (let i = 0; i < 8; i++) {
    await sleep(140)
    await type('字')
  }
  check('notes save even through a stream of keystrokes', readFileSync(fresh, 'utf8').includes('持续编辑'))
  await sleep(850)
  await type('切换也保存')
  await evaluate(`[...document.querySelectorAll('.tab-main')].find((b) => b.textContent.includes('购物清单')).click()`)
  for (let i = 0; i < 12 && !readFileSync(fresh, 'utf8').includes('切换也保存'); i++) await sleep(50)
  check('switching away saves the note', readFileSync(fresh, 'utf8').includes('切换也保存'))

  await evaluate(`[...document.querySelectorAll('.tab-main')].find((b) => b.textContent.includes('持续编辑')).click()`)
  await sleep(200)
  await type('关闭也保存')
  await evaluate(`document.querySelector('.tab.selected .tab-close').click()`)
  for (let i = 0; i < 18 && (await textOf('.tab-title')).some((title) => title.startsWith('持续编辑')); i++) await sleep(50)
  check('closing a note saves without an unsaved-changes prompt', readFileSync(fresh, 'utf8').includes('关闭也保存') &&
    !(await textOf('.tab-title')).some((title) => title.startsWith('持续编辑')) &&
    !(await evaluate(`Boolean(document.querySelector('[role=alertdialog]'))`)))
  await evaluate(`document.querySelector('[role=alertdialog] [data-id=cancel]')?.click()`)

  const shot = await send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(join(root, 'notes.png'), Buffer.from(shot.data, 'base64'))

  // 6. Delete moves the note to the Recycle Bin.
  const target = await evaluate(`(() => { const b = [...document.querySelectorAll('.note')].find((e) => e.textContent.includes('上周的会议')); const r = b.getBoundingClientRect(); return { x: r.left + 40, y: r.top + r.height / 2 } })()`)
  await click(target, 'right')
  check('menu offers delete', await menuItem('删除'))
  await sleep(250)
  check('delete defaults to cancel', await evaluate("document.activeElement?.dataset.id === 'cancel'"))
  await click(await rectOf('button.choice[data-id="ok"]'))
  await sleep(1200)
  check('deleted note leaves the folder and the list', !existsSync(old) && !(await textOf('.note .title')).includes('上周的会议'))

  await click(await rectOf('.toast .action'))
  await sleep(650)
  check('undo restores the deleted note', existsSync(old) && (await textOf('.note .title')).includes('上周的会议'))

  // 7. Back to the files.
  await click(await rectOf('.tool.notes'))
  check('the button switches back to the files', !(await rectOf('.notes-panel')))
} catch (error) {
  check('script', false, String(error))
} finally {
  electron.kill()
  ws?.close()
  process.exit(results.every((r) => r.ok) ? 0 : 1)
}
