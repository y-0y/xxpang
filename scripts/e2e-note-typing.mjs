// Typing into a note the way the user does: strict WYSIWYG, Times New Roman +
// 楷体 at 17px / 1.8. The line being typed on is as tall as the text around it
// (a half-height blank line under a full caret looked like a smaller input
// box), lists end with a blank line so the next paragraph is not swallowed,
// and IME composition and bold keep their shape.
// Usage (after npm run build): node scripts/e2e-note-typing.mjs [shotDir]
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import electron from 'electron'
const [shotDir] = process.argv.slice(2)
const strict = 'true'
const results = []
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  [note-typing] ${name}${detail ? '  — ' + String(detail).slice(0, 300) : ''}`) }
const root = mkdtempSync(join(tmpdir(), 'xxpang-np-'))
const config = join(root, 'config'), notes = join(root, 'Notes'); mkdirSync(config); mkdirSync(notes)
writeFileSync(join(config, 'settings.yaml'), [
  'appearance: light', 'lightTheme: retroma-light', 'defaultMode: reading', 'autoSave: false', `wysiwygStrict: ${strict}`,
  `fontFamily: '"Times New Roman", KaiTi, "楷体", STKaiti, "Kaiti SC", serif'`, 'fontSize: 17', 'lineHeight: 1.8',
  'notesDir: ' + JSON.stringify(notes)
].join('\n') + '\n')
writeFileSync(join(config, 'sessions.yaml'), 'workspace: null\nopenFiles: []\nsidebarVisible: true\n')
const child = spawn(electron, ['--inspect=9414', process.cwd(), '--remote-debugging-port=9415'], { stdio: 'ignore', env: { ...process.env, XXPANG_CONFIG_DIR: config, XXPANG_CACHE_DIR: join(root, 'cache'), XXPANG_NOTES_DIR: notes, XXPANG_SMOKE_SCREENSHOT: join(root, 'shot.png'), XXPANG_SMOKE_EVAL: 'new Promise(() => {})' } })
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
  const main = await connect((await until(async () => (await list(9414))[0])).webSocketDebuggerUrl)
  const page = await connect((await until(async () => (await list(9415)).find((t) => t.type === 'page' && t.url.includes('index.html')))).webSocketDebuggerUrl)
  const W = "process.mainModule.require('electron').BrowserWindow.getAllWindows()[0]"
  await main.eval(`${W}.setBounds({ x: 0, y: 0, width: 1600, height: 900 }), ${W}.show()`)
  await until(() => page.eval("!!document.querySelector('.ribbon')"))
  await sleep(500)
  if (!(await page.eval(`!!document.querySelector('.notes-panel')`))) await page.eval(`document.querySelector('.ribbon .tool.notes').click()`)
  await sleep(400)
  await page.eval(`document.querySelector('.notes-panel .new').click()`)
  await until(() => page.eval(`document.activeElement?.classList.contains('cm-content')`))
  const key = async (k, code, vk, text, mods = 0) => { await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk, modifiers: mods, ...(text ? { text } : {}) }); await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk, modifiers: mods }) }
  const enter = () => key('Enter', 'Enter', 13, String.fromCharCode(13))
  const back = () => key('Backspace', 'Backspace', 8)
  const type = async (t) => { await page.send('Input.insertText', { text: t }); await sleep(60) }
  const saved = () => readdirSync(notes).filter((f) => f.endsWith('.md')).map((f) => readFileSync(join(notes, f), 'utf8')).join('|')
  const box = (sel) => `(() => { const r = document.querySelector('${sel}')?.getBoundingClientRect(); return r ? Math.round(r.height) : 0 })()`

  // 1. Text, then Enter twice: the caret sits on a blank line, full height.
  await type('如果不用langgraph，可以再用什么来编排？'); await enter(); await enter()
  await sleep(300)
  const textH = await page.eval(`Math.round(document.querySelector('.cm-content > .cm-line').getBoundingClientRect().height)`)
  const activeH = await page.eval(box('.cm-activeLine'))
  const caretH = await page.eval(box('.cm-cursor-primary, .cm-cursor'))
  check('在空行上输入时，这一行和文字行一样高', activeH === textH && caretH > textH * 0.5, JSON.stringify({ textH, activeH, caretH }))
  // 2. IME composition on that blank line keeps the line's height.
  await page.send('Input.imeSetComposition', { text: 'ru guo', selectionStart: 6, selectionEnd: 6 }); await sleep(250)
  check('输入法组字时行高不变', (await page.eval(box('.cm-activeLine'))) === textH)
  await page.send('Input.insertText', { text: '如果' }); await sleep(100)
  await enter(); await enter()
  // 3. Lists end with a blank line.
  await type('- 第一点'); await enter(); await type('第二点'); await enter(); await enter()
  await type('列表之后的段落'); await enter(); await enter()
  await type('- [ ] 待办'); await enter(); await enter()
  await type('待办之后'); await enter(); await enter()
  await type('前面**加粗**'); await type('后面')
  await sleep(2500)
  const text = saved()
  const lines = (...parts) => parts.join(String.fromCharCode(10))
  check('退出列表后留一个空行，下一段不会并进最后一项', text.includes(lines('- 第二点', '', '列表之后的段落')) && text.includes(lines('- [ ] 待办', '', '待办之后')), JSON.stringify(text))
  check('输入法上屏和粗体后的文字都正确', text.includes(lines('', '如果', '')) && text.endsWith('前面**加粗**后面'), JSON.stringify(text))
  // 4. Away from the cursor, blank lines are paragraph spacing again.
  const blanks = await page.eval(`[...document.querySelectorAll('.cm-content > .cm-line.cm-lp-blank')].map((l) => Math.round(l.getBoundingClientRect().height))`)
  check('不在光标处的空行仍是半高的段落间距', blanks.length >= 4 && blanks.every((h) => h < textH), JSON.stringify(blanks))
  if (shotDir) { const { data } = await page.send('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(shotDir, 'note-typing.png'), Buffer.from(data, 'base64')) }
  page.close(); main.close()
} catch (e) { check('script', false, e.message) } finally { child.kill() }
process.exit(results.length > 0 && results.every(Boolean) ? 0 : 1)
