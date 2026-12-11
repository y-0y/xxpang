// The file tree's toolbar and sort menu: by name, edited or created time,
// folders first; the choice is saved, and edits move a file when sorted by edit time.
// Usage (after npm run build): node scripts/e2e-file-sort.mjs [shotDir] [theme]
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import electron from 'electron'

const shotDir = process.argv[2]
const theme = process.argv[3] ?? 'sage'
const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
const root = mkdtempSync(join(tmpdir(), 'xxpang-sort-'))
const ws = join(root, 'files'), config = join(root, 'config')
mkdirSync(join(ws, '甲文件夹'), { recursive: true }); pause(40); mkdirSync(join(ws, '乙文件夹')); mkdirSync(config)
const at = (minutesAgo) => new Date(Date.now() - minutesAgo * 60_000)
// Created in this order (40 ms apart); edited at these minutes ago.
const files = { '①求解结果.md': 30, '②下界推导.md': 10, '②原式复评.md': 50, '第二章.md': 20 }
for (const [name, ago] of Object.entries(files)) {
  pause(40)
  writeFileSync(join(ws, name), `# ${name}\n`)
  utimesSync(join(ws, name), at(ago), at(ago))
}
utimesSync(join(ws, '甲文件夹'), at(5), at(5)); utimesSync(join(ws, '乙文件夹'), at(60), at(60))
writeFileSync(join(config, 'settings.yaml'), `appearance: light\nlightTheme: ${theme}\ndefaultMode: reading\nautoSave: false\n`)
writeFileSync(join(config, 'sessions.yaml'), ['workspace: ' + JSON.stringify(ws), 'openFiles: []', 'sidebarVisible: true', 'expandedDirs: []'].join('\n'))

const child = spawn(electron, ['--inspect=9396', process.cwd(), '--remote-debugging-port=9397', ws], {
  stdio: 'ignore',
  env: { ...process.env, XXPANG_CONFIG_DIR: config, XXPANG_CACHE_DIR: join(root, 'cache'), XXPANG_NOTES_DIR: join(root, 'notes'), XXPANG_SMOKE_SCREENSHOT: join(root, 'shot.png'), XXPANG_SMOKE_EVAL: 'new Promise(() => {})' }
})
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function list(port) { try { return await (await fetch(`http://127.0.0.1:${port}/json/list`)).json() } catch { return [] } }
async function connect(url) {
  const sock = new WebSocket(url); await new Promise((r, j) => { sock.onopen = r; sock.onerror = j })
  let id = 0; const pend = new Map()
  sock.onmessage = ({ data }) => { const m = JSON.parse(data); const p = pend.get(m.id); if (p) { pend.delete(m.id); m.error ? p.j(new Error(m.error.message)) : p.r(m.result) } }
  const c = { send: (method, params) => new Promise((r, j) => { const i = ++id; pend.set(i, { r, j }); sock.send(JSON.stringify({ id: i, method, params })) }), close: () => sock.close() }
  c.eval = async (e) => { const r = await c.send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(e.slice(0, 90) + ' :: ' + JSON.stringify(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)); return r.result.value }
  return c
}
async function until(f, msg, n = 100) { for (let i = 0; i < n; i++) { const v = await f().catch(() => null); if (v) return v; await sleep(100) } throw new Error(msg) }
const results = []
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  [sort] ${name}${detail ? '  — ' + String(detail).slice(0, 240) : ''}`) }
try {
  const main = await connect((await until(async () => (await list(9396))[0], 'main')).webSocketDebuggerUrl)
  const page = await connect((await until(async () => (await list(9397)).find((t) => t.type === 'page' && t.url.includes('index.html')), 'page')).webSocketDebuggerUrl)
  const W = "process.mainModule.require('electron').BrowserWindow.getAllWindows()[0]"
  await main.eval(`${W}.setBounds({ x: 0, y: 0, width: 1300, height: 800 }), ${W}.show()`)
  await until(() => page.eval("document.querySelectorAll('.sidebar .row').length === 6"), 'tree')
  await sleep(500)
  const order = () => page.eval(`[...document.querySelectorAll('.sidebar .row .name')].map((n) => n.textContent).join(' | ')`)
  const shot = async (name) => {
    if (!shotDir) return
    const { data } = await page.send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(join(shotDir, name), Buffer.from(data, 'base64'))
  }
  const pick = async (label) => {
    await page.eval(`document.querySelector('.sidebar button[aria-label="排序"]').click()`); await sleep(250)
    await page.eval(`[...document.querySelectorAll('.menu .item')].find((b) => b.textContent.includes(${JSON.stringify(label)})).click()`); await sleep(300)
  }

  check('default is by name, numbers and folders in order', (await order()) === '甲文件夹 | 乙文件夹 | ①求解结果.md | ②下界推导.md | ②原式复评.md | 第二章.md', await order())
  const layout = await page.eval(`(() => {
    const tools = document.querySelector('.sidebar .tree-tools')
    return { buttons: tools ? [...tools.querySelectorAll('button')].map((b) => b.getAttribute('aria-label')).join() : '', shown: !!tools && tools.getBoundingClientRect().height > 0, headers: document.querySelectorAll('.sidebar .group').length }
  })()`)
  check('file actions sit in their own row, shown without hovering', layout.shown && layout.buttons === '新建文件,新建文件夹,排序,刷新,全部折叠', JSON.stringify(layout))
  check('no header row for the folder itself', layout.headers === 0, JSON.stringify(layout))

  await pick('编辑时间（从新到旧）')
  check('edited newest first, folders still on top', (await order()) === '甲文件夹 | 乙文件夹 | ②下界推导.md | 第二章.md | ①求解结果.md | ②原式复评.md', await order())
  const marked = await page.eval(`(document.querySelector('.sidebar button[aria-label="排序"]').click(), new Promise((r) => setTimeout(() => { const t = [...document.querySelectorAll('.menu .item[aria-checked="true"]')].map((b) => b.textContent.replace(/\\s+/g, '')); document.querySelector('.layer').dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); r(t.join()) }, 250)))`)
  check('the menu ticks only the current order', marked === '编辑时间（从新到旧）✓', marked)

  await pick('编辑时间（从旧到新）')
  check('edited oldest first', (await order()) === '乙文件夹 | 甲文件夹 | ②原式复评.md | ①求解结果.md | 第二章.md | ②下界推导.md', await order())

  await pick('文件名（Z-A）')
  check('name descending', (await order()) === '乙文件夹 | 甲文件夹 | 第二章.md | ②原式复评.md | ②下界推导.md | ①求解结果.md', await order())

  await pick('创建时间（从新到旧）')
  check('created newest first', (await order()) === '乙文件夹 | 甲文件夹 | 第二章.md | ②原式复评.md | ②下界推导.md | ①求解结果.md', await order())
  await pick('创建时间（从旧到新）')
  check('created oldest first', (await order()) === '甲文件夹 | 乙文件夹 | ①求解结果.md | ②下界推导.md | ②原式复评.md | 第二章.md', await order())

  await pick('编辑时间（从新到旧）')
  writeFileSync(join(ws, '②原式复评.md'), '# edited\n')
  const moved = await until(async () => (await order()).startsWith('甲文件夹 | 乙文件夹 | ②原式复评.md'), 'edit re-sorts', 50).catch(() => false)
  check('editing a file on disk moves it to the top', moved, await order())
  await sleep(700)
  check('the choice is saved to settings.yaml', /^fileSort: mtime-desc$/m.test(readFileSync(join(config, 'settings.yaml'), 'utf8')))

  // Real pointer click on the sort button.
  const mouse = async (type, p) => page.send('Input.dispatchMouseEvent', { type, ...p, button: 'left', clickCount: 1 })
  const btn = await page.eval(`(() => { const r = document.querySelector('.sidebar button[aria-label="排序"]').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width } })()`)
  await mouse('mouseMoved', btn); await mouse('mousePressed', btn); await mouse('mouseReleased', btn); await sleep(300)
  const menuBox = await page.eval(`(() => { const r = document.querySelector('.menu')?.getBoundingClientRect(); return r ? { x: r.x, y: r.y } : null })()`)
  check('a real click opens the menu just below the button', btn.w > 0 && menuBox && menuBox.y > btn.y && menuBox.y - btn.y < 40, JSON.stringify({ btn, menuBox }))
  await shot(`menu-${theme}.png`)
  await page.eval(`document.querySelector('.layer').dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))`); await sleep(200)
  await mouse('mouseMoved', { x: 900, y: 500 })
  for (const width of [1300, 700]) {
    await main.eval(`${W}.setBounds({ x: 0, y: 0, width: ${width}, height: 800 })`); await sleep(400)
    await shot(`tree-${width}-${theme}.png`)
  }
  page.close(); main.close()
} catch (e) { check('script', false, e.message) } finally { child.kill() }
process.exit(results.length > 0 && results.every(Boolean) ? 0 : 1)
