// Reading status: small progress icons beside file names (the names keep their
// width), one menu row to pick 未读 / 在读 / 已读, a second click on the current
// one clears it, and the ribbon button shows the same row for the open file.
// Usage (after npm run build): node scripts/e2e-reading-status.mjs [shotDir]
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import electron from 'electron'
const results = []
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  [reading] ${name}${detail ? '  — ' + String(detail).slice(0, 300) : ''}`) }
const shotDir = process.argv[2], theme = 'retroma-light', dark = false
const root = mkdtempSync(join(tmpdir(), 'xxpang-rs-'))
const ws = join(root, '论文阅读'), config = join(root, 'config')
mkdirSync(join(ws, '综述'), { recursive: true }); mkdirSync(config)
const files = ['Attention Is All You Need.pdf', '第三章 实验设计.md', '读书笔记.md', 'LangGraph 编排方案对比.md', 'data.csv', '未分类.md']
for (const f of files) writeFileSync(join(ws, f), f.endsWith('.pdf') ? '%PDF-1.4\n' : `# ${f}\n`)
writeFileSync(join(config, 'settings.yaml'), [`appearance: ${dark ? 'dark' : 'light'}`, `lightTheme: ${theme}`, `darkTheme: ${theme}`, 'defaultMode: reading', 'autoSave: false',
  `fontFamily: '"Times New Roman", KaiTi, "楷体", STKaiti, "Kaiti SC", serif'`, 'fontSize: 17'].join('\n') + '\n')
writeFileSync(join(config, 'sessions.yaml'), ['workspace: ' + JSON.stringify(ws), 'openFiles: []', 'sidebarVisible: true', 'expandedDirs: []'].join('\n'))
const child = spawn(electron, ['--inspect=9430', process.cwd(), '--remote-debugging-port=9431', ws], { stdio: 'ignore', env: { ...process.env, XXPANG_CONFIG_DIR: config, XXPANG_CACHE_DIR: join(root, 'cache'), XXPANG_NOTES_DIR: join(root, 'notes'), XXPANG_SMOKE_SCREENSHOT: join(root, 'shot.png'), XXPANG_SMOKE_EVAL: 'new Promise(() => {})' } })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function list(port) { try { return await (await fetch(`http://127.0.0.1:${port}/json/list`)).json() } catch { return [] } }
async function connect(url) {
  const sock = new WebSocket(url); await new Promise((r, j) => { sock.onopen = r; sock.onerror = j })
  let id = 0; const pend = new Map()
  sock.onmessage = ({ data }) => { const m = JSON.parse(data); const p = pend.get(m.id); if (p) { pend.delete(m.id); m.error ? p.j(new Error(m.error.message)) : p.r(m.result) } }
  const c = { send: (method, params) => new Promise((r, j) => { const i = ++id; pend.set(i, { r, j }); sock.send(JSON.stringify({ id: i, method, params })) }), close: () => sock.close() }
  c.eval = async (e) => { const r = await c.send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) return 'ERR ' + JSON.stringify(r.exceptionDetails.exception?.description); return r.result?.value }
  return c
}
async function until(f, n = 100) { for (let i = 0; i < n; i++) { const v = await f().catch(() => null); if (v) return v; await sleep(100) } throw new Error('timeout') }
try {
  const main = await connect((await until(async () => (await list(9430))[0])).webSocketDebuggerUrl)
  const page = await connect((await until(async () => (await list(9431)).find((t) => t.type === 'page' && t.url.includes('index.html')))).webSocketDebuggerUrl)
  const W = "process.mainModule.require('electron').BrowserWindow.getAllWindows()[0]"
  await main.eval(`${W}.setBounds({ x: 0, y: 0, width: 1400, height: 820 }), ${W}.show()`)
  await until(() => page.eval("document.querySelectorAll('.sidebar .row').length >= 6"))
  const set = (f, s) => page.eval(`window.api.invoke('reading-status:set', ${JSON.stringify(join(ws, f))}, ${JSON.stringify(s)})`)
  await set(files[0], 'reading'); await set(files[1], 'done'); await set(files[2], 'unread')
  await sleep(600)
  const rowOf = (name) => `[...document.querySelectorAll('.sidebar .row')].find((r) => r.textContent.includes(${JSON.stringify(name)}))`
  const glyph = (name) => page.eval(`${rowOf(name)}?.querySelector('.reading-glyph')?.dataset.status ?? null`)
  const shot = async (n) => { if (!shotDir) return; const { data } = await page.send('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(shotDir, n), Buffer.from(data, 'base64')) }
  const tree = await page.eval(`[${files.slice(0, 3).map((f) => JSON.stringify(f)).join(',')}].map((f) => { const r = ${rowOf('X').replace('"X"', 'f')}; const s = r.querySelector('.reading-status'); return { glyph: r.querySelector('.reading-glyph')?.dataset.status, text: s?.textContent.trim(), w: Math.round(s?.getBoundingClientRect().width ?? 0) } })`)
  check('文件列表用小图标显示状态，不占文字宽度', JSON.stringify(tree.map((t) => t.glyph)) === '["reading","done","unread"]' && tree.every((t) => t.text === '' && t.w <= 16), JSON.stringify(tree))
  const cut = await page.eval(`(() => { const n = ${rowOf(files[0])}.querySelector('.name'); return n.scrollWidth - n.clientWidth })()`)
  check('有状态的长文件名不再被截断', cut <= 1, cut)
  const rightClick = async (name) => {
    const r = await page.eval(`(() => { const b = ${rowOf(name)}.getBoundingClientRect(); return { x: b.x + 40, y: b.y + 8 } })()`)
    await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: r.x, y: r.y, button: 'right', clickCount: 1 })
    await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: r.x, y: r.y, button: 'right', clickCount: 1 })
    await sleep(300)
  }
  const choices = () => page.eval(`[...document.querySelectorAll('.menu .choice')].map((b) => b.textContent.trim() + (b.getAttribute('aria-checked') === 'true' ? '*' : ''))`)
  await rightClick(files[2])
  check('右键菜单里一行列出三种状态，当前的选中', JSON.stringify(await choices()) === '["未读*","在读","已读"]', JSON.stringify(await choices()))
  await shot('reading-menu.png')
  const click = (label) => page.eval(`[...document.querySelectorAll('.menu .choice')].find((b) => b.textContent.includes(${JSON.stringify(label)})).click()`)
  await click('已读'); await sleep(500)
  const stored = await page.eval(`window.api.invoke('reading-status:list').then((m) => Object.values(m.value ?? m).sort().join(','))`)
  check('点一下就设置好，菜单关闭并保存', (await glyph(files[2])) === 'done' && !(await page.eval(`!!document.querySelector('.menu')`)) && stored === 'done,done,reading', stored)
  await rightClick(files[2]); await click('已读'); await sleep(500)
  check('再点一次当前状态即清除', (await glyph(files[2])) === null)
  await rightClick(files[3])
  check('没有状态的文件，三个都不选中', JSON.stringify(await choices()) === '["未读","在读","已读"]')
  await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }); await sleep(200)
  await page.eval(`${rowOf(files[1])}.click()`); await sleep(700)
  const rb = await page.eval(`(() => { const b = document.querySelector('.ribbon button[aria-label^="阅读状态"]').getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, right: b.right, top: b.top } })()`)
  await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: rb.x, y: rb.y, button: 'left', clickCount: 1 })
  await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rb.x, y: rb.y, button: 'left', clickCount: 1 })
  await sleep(400)
  const menuBox = await page.eval(`(() => { const b = document.querySelector('.menu')?.getBoundingClientRect(); return b ? { left: Math.round(b.left), top: Math.round(b.top) } : null })()`)
  check('功能区按钮在按钮旁弹出当前文件的状态', JSON.stringify(await choices()) === '["未读","在读","已读*"]' && menuBox && menuBox.left >= rb.right && Math.abs(menuBox.top - rb.top) < 40, JSON.stringify({ menuBox, rb }))
  await shot('reading-ribbon.png')
  page.close(); main.close()
} catch (e) { check('script', false, e.message) } finally { child.kill() }
process.exit(results.length > 0 && results.every(Boolean) ? 0 : 1)
