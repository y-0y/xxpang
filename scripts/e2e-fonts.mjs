// Settings › 文档排版 › 字体: separate Chinese, English and code fonts, each
// set in its own font, missing ones greyed out; a pick changes the document
// text and is saved as plain CSS stacks in settings.yaml.
// Usage (after npm run build): node scripts/e2e-fonts.mjs [shotDir] [theme]
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import electron from 'electron'
import { parse } from 'yaml'

const shotDir = process.argv[2]
const theme = process.argv[3] ?? 'sage'
const root = mkdtempSync(join(tmpdir(), 'xxpang-fonts-'))
const ws = join(root, 'notes'), config = join(root, 'config')
mkdirSync(ws); mkdirSync(config)
const doc = join(ws, 'doc.md')
writeFileSync(doc, '# 字体\n\n整理资料时，Agent 提出元数据候选。\n\n```python\nroute(doc)  # 归位\n```\n')
const dark = theme === 'drafting' || theme === 'slate'
writeFileSync(join(config, 'settings.yaml'), `appearance: ${dark ? 'dark' : 'light'}\n${dark ? 'darkTheme' : 'lightTheme'}: ${theme}\ndefaultMode: reading\nautoSave: false\n`)
writeFileSync(join(config, 'sessions.yaml'), ['workspace: ' + JSON.stringify(ws), 'openFiles:', '  - ' + JSON.stringify(doc), 'activeFile: ' + JSON.stringify(doc), 'sidebarVisible: true', 'expandedDirs: []'].join('\n'))

const child = spawn(electron, ['--inspect=9402', process.cwd(), '--remote-debugging-port=9403'], {
  stdio: 'ignore',
  env: { ...process.env, XXPANG_CONFIG_DIR: config, XXPANG_CACHE_DIR: join(root, 'cache'), XXPANG_NOTES_DIR: join(root, 'n'), XXPANG_SMOKE_SCREENSHOT: join(root, 'shot.png'), XXPANG_SMOKE_EVAL: 'new Promise(() => {})' }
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
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  [fonts] ${name}${detail ? '  — ' + String(detail).slice(0, 300) : ''}`) }
try {
  const main = await connect((await until(async () => (await list(9402))[0], 'main')).webSocketDebuggerUrl)
  const page = await connect((await until(async () => (await list(9403)).find((t) => t.type === 'page' && t.url.includes('index.html')), 'page')).webSocketDebuggerUrl)
  const W = "process.mainModule.require('electron').BrowserWindow.getAllWindows()[0]"
  await main.eval(`${W}.setBounds({ x: 0, y: 0, width: 1500, height: 1000 }), ${W}.show()`)
  await until(() => page.eval("!!document.querySelector('.cm-content')"), 'doc')
  await sleep(500)
  const shot = async (name) => {
    if (!shotDir) return
    const { data } = await page.send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(join(shotDir, `${name}-${theme}.png`), Buffer.from(data, 'base64'))
  }
  const mouse = (type, p) => page.send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: 'left', clickCount: 1 })
  const clickChip = async (row, label) => {
    const p = await page.eval(`(() => {
      const group = [...document.querySelectorAll('.font-row')].find((r) => r.querySelector('.label').textContent === ${JSON.stringify(row)})
      const chip = [...group.querySelectorAll('.font-chip')].find((b) => b.querySelector('.font-name').textContent === ${JSON.stringify(label)})
      chip.scrollIntoView({ block: 'center' }); const r = chip.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
    })()`)
    await mouse('mouseMoved', p); await mouse('mousePressed', p); await mouse('mouseReleased', p); await sleep(300)
  }
  const docFonts = () => page.eval(`({ text: getComputedStyle(document.querySelector('.cm-content')).fontFamily, code: getComputedStyle(document.querySelector('.cm-lp-code')).fontFamily })`)

  await page.eval(`window.dispatchEvent(new KeyboardEvent('keydown', { key: ',', code: 'Comma', ctrlKey: true, cancelable: true }))`); await sleep(400)
  await page.eval(`[...document.querySelectorAll('.nav-item')].find((b) => b.dataset.section === 'typography').click()`); await sleep(400)
  const rows = await page.eval(`[...document.querySelectorAll('.font-row')].map((r) => r.querySelector('.label').textContent + ':' + r.querySelectorAll('.font-chip').length + ':' + [...r.querySelectorAll('.font-chip.on .font-name')].map((n) => n.textContent).join()).join(' | ')`)
  check('中文 8 个，英文 9 个，代码 4 个，默认选中「系统默认」', rows === '中文字体:8:系统默认 | 英文字体:9:系统默认 | 代码字体:4:系统默认', rows)

  const looks = await page.eval(`(() => {
    const chip = (row, label) => [...[...document.querySelectorAll('.font-row')].find((r) => r.querySelector('.label').textContent === row).querySelectorAll('.font-chip')].find((b) => b.querySelector('.font-name').textContent === label)
    return { kai: getComputedStyle(chip('中文字体', '楷体')).fontFamily, comic: getComputedStyle(chip('英文字体', 'Comic Sans MS')).fontFamily, kaiOk: !chip('中文字体', '楷体').disabled }
  })()`)
  check('每个选项用它自己的字体显示', looks.kai.startsWith('KaiTi') && looks.comic.startsWith('"Comic Sans MS"'), JSON.stringify(looks))

  // Fonts this machine lacks are greyed out (whatever they are here).
  const missing = await page.eval(`[...document.querySelectorAll('.font-chip:disabled')].map((b) => b.querySelector('.font-name').textContent + '/' + b.querySelector('.font-sample').textContent)`)
  check('没装的字体变灰并标注「未安装」', missing.every((m) => m.endsWith('/未安装')), JSON.stringify(missing))
  await shot('settings')

  // Prefer the Windows presets when installed. A clean Linux/macOS test host
  // legitimately disables them, so exercise its installed options instead.
  const choices = await page.eval(`[...document.querySelectorAll('.font-row')].map((row, i) => {
    const enabled = [...row.querySelectorAll('.font-chip:not(:disabled)')]
    const name = chip => chip.querySelector('.font-name').textContent
    const picked = enabled.find(chip => name(chip) === ['楷体','Comic Sans MS','Consolas'][i])
      ?? enabled.find(chip => name(chip) !== '系统默认') ?? enabled[0]
    return { row: row.querySelector('.label').textContent, name: name(picked), stack: getComputedStyle(picked).fontFamily.split(',').slice(0,-1).join(',').trim() }
  })`)
  for (const choice of choices) await clickChip(choice.row, choice.name)
  const [cjk, latin, mono] = choices
  const unquote = s => (s ?? '').replace(/["']/g, '').replace(/\s*,\s*/g, ',').toLowerCase()
  const textStart = unquote(latin.stack + ',' + cjk.stack)
  const codeStart = unquote(mono.stack + ',' + cjk.stack)
  const on = await page.eval(`[...document.querySelectorAll('.font-chip.on .font-name')].map(n => n.textContent).join()`)
  check('点选后高亮实际安装的选择', on === choices.map(item => item.name).join(), on)
  if (choices.every(item => item.name === '系统默认')) console.log('NOTE  [fonts] 此设备没有可选的额外预设字体；验证回退与持久化，不验证替代字体字形。')
  const preview = await page.eval(`getComputedStyle(document.querySelector('.font-preview')).fontFamily`)
  check('预览按所选字体排版：英文在前，中文在后', unquote(preview).startsWith(textStart), preview)
  await shot('settings-picked')

  await page.eval(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }))`); await sleep(300)
  if (await page.eval(`!!document.querySelector('.nav')`)) await page.eval(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', cancelable: true }))`)
  await sleep(300)
  const used = await docFonts()
  check('文档正文用新字体', unquote(used.text).startsWith(textStart), used.text)
  check('代码用新代码字体，中文注释跟随中文字体', unquote(used.code).startsWith(codeStart), used.code)
  await sleep(600)
  const { fontFamily, codeFontFamily } = parse(readFileSync(join(config, 'settings.yaml'), 'utf8'))
  check('保存为普通的 CSS 字体栈', unquote(fontFamily).startsWith(textStart) && unquote(codeFontFamily).startsWith(codeStart), `${fontFamily} / ${codeFontFamily}`)
  await shot('document')
  page.close(); main.close()
} catch (e) { check('script', false, e.message) } finally { child.kill() }
process.exit(results.length > 0 && results.every(Boolean) ? 0 : 1)
