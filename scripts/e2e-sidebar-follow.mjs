// The sidebar follows the tab in front: a note shows the notes list with that
// note selected, a workspace file the file tree with that file revealed.
// Usage (after npm run build): node scripts/e2e-sidebar-follow.mjs
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import electron from 'electron'

const root = mkdtempSync(join(tmpdir(), 'xxpang-follow-'))
const ws = join(root, 'local-files'), config = join(root, 'config'), notesDir = join(root, 'notes')
mkdirSync(join(ws, '02论文', '章节'), { recursive: true }); mkdirSync(config); mkdirSync(notesDir)
for (let i = 1; i <= 60; i++) writeFileSync(join(ws, `资料-${String(i).padStart(2, '0')}.md`), `# 资料 ${i}\n`)
const deep = join(ws, '02论文', '章节', '第二章优化模型显式约束.md')
const late = join(ws, '资料-58.md')
writeFileSync(deep, '# 第二章\n')
const noteA = join(notesDir, 'n1.md'), noteB = join(notesDir, 'n2.md')
writeFileSync(noteA, '区别不在公式，而在 TP/FP/FN\n\n995730291\n')
writeFileSync(noteB, '如果不用langgraph，可以再用什么来编排\n')
writeFileSync(join(config, 'settings.yaml'), 'appearance: light\ndefaultMode: reading\nautoSave: false\n')
writeFileSync(join(config, 'sessions.yaml'), [
  'workspace: ' + JSON.stringify(ws), 'openFiles:', ...[deep, noteA, late, noteB].map((p) => '  - ' + JSON.stringify(p)),
  'activeFile: ' + JSON.stringify(deep), 'sidebarVisible: true', 'expandedDirs: []'
].join('\n'))

const child = spawn(electron, ['--inspect=9394', process.cwd(), '--remote-debugging-port=9395', ws], {
  stdio: 'ignore',
  env: { ...process.env, XXPANG_CONFIG_DIR: config, XXPANG_CACHE_DIR: join(root, 'cache'), XXPANG_NOTES_DIR: notesDir, XXPANG_SMOKE_SCREENSHOT: join(root, 'shot.png'), XXPANG_SMOKE_EVAL: 'new Promise(() => {})' }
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
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  [follow] ${name}${detail ? '  — ' + String(detail).slice(0, 240) : ''}`) }
try {
  const main = await connect((await until(async () => (await list(9394))[0], 'main')).webSocketDebuggerUrl)
  const page = await connect((await until(async () => (await list(9395)).find((t) => t.type === 'page' && t.url.includes('index.html')), 'page')).webSocketDebuggerUrl)
  const W = "process.mainModule.require('electron').BrowserWindow.getAllWindows()[0]"
  await main.eval(`${W}.setBounds({ x: 0, y: 0, width: 1300, height: 800 }), ${W}.show()`)
  await until(() => page.eval("document.querySelectorAll('.tab').length === 4"), 'tabs restored')
  await sleep(800)
  /** What the left side shows: which panel, what is selected, and whether it is in sight. */
  const side = () => page.eval(`(() => {
    const inSight = (el, box) => { if (!el || !box) return false; const r = el.getBoundingClientRect(), b = box.getBoundingClientRect(); return r.top >= b.top - 1 && r.bottom <= b.bottom + 1 }
    const tree = document.querySelector('.sidebar .scroll'), row = document.querySelector('.sidebar .row.selected')
    const notesBox = document.querySelector('.notes-panel'), note = document.querySelector('.notes-panel .note.selected')
    return {
      view: notesBox ? 'notes' : document.querySelector('.sidebar') ? 'files' : 'none',
      file: row?.querySelector('.name')?.textContent ?? null, fileInSight: inSight(row, tree),
      note: note?.querySelector('.title')?.textContent ?? null, noteInSight: inSight(note, notesBox)
    }
  })()`)
  const clickTab = async (title) => {
    const p = await page.eval(`(() => {
      const tab = [...document.querySelectorAll('.tab-main')].find((button) => button.querySelector('.tab-title').textContent.startsWith(${JSON.stringify(title)}));
      tab.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
      const rect = tab.getBoundingClientRect();
      const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
      if (!tab.contains(document.elementFromPoint(x, y))) throw new Error('Tab is obscured: ' + tab.textContent);
      return { x, y };
    })()`)
    for (const type of ['mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type, ...p, button: 'left', clickCount: 1 })
    await sleep(600)
  }

  let s = await side()
  check('a file in a closed folder: the tree opens its folders and selects it', s.view === 'files' && s.file === '第二章优化模型显式约束.md' && s.fileInSight, JSON.stringify(s))

  await clickTab('区别不在公式')
  s = await side()
  check('switching to a note shows the notes list with that note selected', s.view === 'notes' && s.note?.startsWith('区别不在公式') && s.noteInSight, JSON.stringify(s))

  await clickTab('资料-58')
  s = await side()
  check('back to a workspace file: the tree returns, scrolled to that file', s.view === 'files' && s.file === '资料-58.md' && s.fileInSight, JSON.stringify(s))

  await clickTab('如果不用langgraph')
  s = await side()
  check('another note: the notes list follows to it', s.view === 'notes' && s.note?.startsWith('如果不用langgraph'), JSON.stringify(s))

  await clickTab('第二章')
  s = await side()
  check('and back: the deep file is selected again, not the last one', s.view === 'files' && s.file === '第二章优化模型显式约束.md', JSON.stringify(s))

  // The ribbon's notes button still browses notes beside a file.
  await page.eval(`document.querySelector('.ribbon .tool.notes').click()`); await sleep(500)
  s = await side()
  check('the 备忘录 button shows notes beside a file, with no note marked', s.view === 'notes' && s.note === null, JSON.stringify(s))
  await page.eval(`document.querySelector('.ribbon .tool.notes').click()`); await sleep(500)

  // A tab that is neither (graph view): the view stays, the tree drops the stale selection.
  await page.eval(`window.dispatchEvent(new KeyboardEvent('keydown', { key: '2', code: 'Digit2', ctrlKey: true, altKey: true, cancelable: true }))`); await sleep(800)
  s = await side()
  check('a graph tab keeps the tree but marks no file', s.view === 'files' && s.file === null, JSON.stringify(s))
  await page.eval(`document.querySelector('.tab.selected .tab-close').click()`); await sleep(500)

  // Hidden sidebar: switching tabs does not open it, but it shows the right list when opened.
  await page.eval(`window.dispatchEvent(new KeyboardEvent('keydown', { key: '\\\\', code: 'Backslash', ctrlKey: true, cancelable: true }))`); await sleep(400)
  await clickTab('区别不在公式')
  s = await side()
  check('with the sidebar hidden, a note tab does not open it', s.view === 'none', JSON.stringify(s))
  await page.eval(`window.dispatchEvent(new KeyboardEvent('keydown', { key: '\\\\', code: 'Backslash', ctrlKey: true, cancelable: true }))`); await sleep(500)
  s = await side()
  check('showing it again shows the notes list for that note', s.view === 'notes' && s.note?.startsWith('区别不在公式'), JSON.stringify(s))
  page.close(); main.close()
} catch (e) { check('script', false, e.message) } finally { child.kill() }
process.exit(results.length > 0 && results.every(Boolean) ? 0 : 1)
