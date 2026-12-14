// Every settings page: a title matching the nav and a one-line description;
// switching pages starts the new page at its top. Optional screenshots.
// Usage (after npm run build): node scripts/e2e-settings-pages.mjs [shotDir] [theme] [width] [height]
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import electron from 'electron'

const [shotDir, theme = 'sage', width = '1500', height = '1000'] = process.argv.slice(2)
if (shotDir) mkdirSync(shotDir, { recursive: true })
const root = mkdtempSync(join(tmpdir(), 'xxpang-sshots-'))
const config = join(root, 'config'); mkdirSync(config)
const dark = ['drafting', 'slate', 'retroma', 'wasp', 'sujian'].includes(theme)
writeFileSync(join(config, 'settings.yaml'), `appearance: ${dark ? 'dark' : 'light'}\n${dark ? 'darkTheme' : 'lightTheme'}: ${theme}\nautoSave: false\n`)
const child = spawn(electron, ['--inspect=9406', process.cwd(), '--remote-debugging-port=9407'], {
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
  c.eval = async (e) => { const r = await c.send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)); return r.result.value }
  return c
}
const results = []
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  [settings] ${name}${detail ? '  — ' + String(detail).slice(0, 300) : ''}`) }
async function until(f, n = 100) { for (let i = 0; i < n; i++) { const v = await f().catch(() => null); if (v) return v; await sleep(100) } throw new Error('timeout') }
try {
  const main = await connect((await until(async () => (await list(9406))[0])).webSocketDebuggerUrl)
  const page = await connect((await until(async () => (await list(9407)).find((t) => t.type === 'page' && t.url.includes('index.html')))).webSocketDebuggerUrl)
  const W = "process.mainModule.require('electron').BrowserWindow.getAllWindows()[0]"
  await main.eval(`${W}.setBounds({ x: 0, y: 0, width: ${width}, height: ${height} }), ${W}.show()`)
  await until(() => page.eval("!!document.querySelector('.ribbon')"))
  await sleep(400)
  const gear = '.ribbon button[aria-label="设置"]'
  const panel = '.window[role="dialog"]'
  const key = async (key, windowsVirtualKeyCode, modifiers = 0) => {
    for (const type of ['keyDown', 'keyUp']) await page.send('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode, modifiers })
  }
  await page.eval(`document.querySelector('${gear}').focus(); document.activeElement.click()`); await sleep(350)
  check('打开设置时聚焦当前分类', await page.eval(`document.activeElement === document.querySelector('${panel} .nav-item.on')`))
  for (let i = 0; i < 60; i++) {
    await key('Tab', 9)
    if (!(await page.eval(`!!document.activeElement.closest('${panel}')`))) {
      check('Tab 始终留在设置内', false)
      break
    }
    if (i === 59) check('Tab 始终留在设置内', true)
  }
  await page.eval(`document.querySelector('${panel} .nav-item').focus()`)
  await key('Tab', 9, 8)
  check('Shift+Tab 从首项回到面板末尾', await page.eval(`!!document.activeElement.closest('${panel}') && !document.activeElement.matches('.nav-item')`))
  await key('Tab', 9)
  check('Tab 从面板末尾回到首项', await page.eval(`document.activeElement === document.querySelector('${panel} .nav-item')`))
  await key('Escape', 27); await sleep(350)
  check('Esc 关闭设置并将焦点还给齿轮', await page.eval(`!document.querySelector('${panel}') && document.activeElement.matches('${gear}')`))
  await page.eval(`window.dispatchEvent(new KeyboardEvent('keydown', { key: ',', code: 'Comma', ctrlKey: true, cancelable: true }))`); await sleep(500)
  const names = await page.eval(`[...document.querySelectorAll('.nav-item')].map((b) => b.textContent.trim())`)
  check('按工作台、文档、工具组织的八个页面', names.join() === '界面外观,窗口材质,文档排版,阅读与编辑,文件与存储,快捷键,插件,高级', names.join())
  const scroller = "document.querySelector('.content .scroll')"
  for (const [i, name] of names.entries()) {
    await page.eval(`document.querySelectorAll('.nav-item')[${i}].click()`); await sleep(400)
    const head = await page.eval(`({ title: document.querySelector('.content h2')?.textContent, intro: document.querySelector('.page-intro')?.textContent ?? '', top: ${scroller}.scrollTop })`)
    check(`「${name}」标题与导航一致，有一句说明，从顶部开始`, head.title === name && head.intro.length > 8 && head.top === 0, JSON.stringify(head))
    for (let k = 0; shotDir && k < 4; k++) {
      const { data } = await page.send('Page.captureScreenshot', { format: 'png' })
      writeFileSync(join(shotDir, `${i}-${k}.png`), Buffer.from(data, 'base64'))
      const moved = await page.eval(`(() => { const el = ${scroller}; const before = el.scrollTop; el.scrollTop += el.clientHeight - 80; return el.scrollTop !== before })()`)
      if (!moved) break
      await sleep(250)
    }
    // Leave the page scrolled down, so the next page must reset it.
    await page.eval(`${scroller}.scrollTop = 99999`)
  }
  // Navigation uses neutral ink; the active item is differentiated by tint and a rule, not a rainbow.
  const nav = await page.eval(`(() => {
    const icons = [...document.querySelectorAll('.nav-icon')].map((i) => getComputedStyle(i).color)
    const on = document.querySelector('.nav-item.on')
    return { distinct: new Set(icons).size, count: icons.length, onBg: getComputedStyle(on).backgroundColor, accent: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() }
  })()`)
  check('导航只用中性色与选中态', nav.distinct <= 2 && nav.count === 8, JSON.stringify(nav))

  // Accent: the theme's own, then a preset, then back.
  await page.eval(`[...document.querySelectorAll('.nav-item')][0].click()`); await sleep(300)
  const accentVar = () => page.eval(`getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()`)
  const own = await accentVar()
  const options = await page.eval(`[...document.querySelectorAll('.accents input[type=radio]')].map((b) => b.getAttribute('aria-label') ?? b.textContent.trim()).join()`)
  check('强调色：跟随主题 + 6 种', options === '跟随主题,鼠尾草,雾蓝,岩紫,陶粉,麦褐,石墨', options)
  await page.eval(`document.querySelector('.accents [aria-label="雾蓝"]').click()`); await sleep(500)
  const mist = await accentVar()
  check('选「雾蓝」后整个界面的主色随之改变', mist === (dark ? '#8cb0cc' : '#3a5c75') && mist !== own, `${own} -> ${mist}`)
  await sleep(500)
  check('强调色保存到 settings.yaml', /^accentColor: mist$/m.test(readFileSync(join(config, 'settings.yaml'), 'utf8')))
  if (shotDir) {
    // Capture only the settings dialog, never the user's file tree underneath.
    const clip = await page.eval(`(() => { const {x,y,width,height} = document.querySelector('${panel}').getBoundingClientRect(); return {x,y,width,height,scale:1} })()`)
    const { data } = await page.send('Page.captureScreenshot', { format: 'png', clip })
    writeFileSync(join(shotDir, 'accent.png'), Buffer.from(data, 'base64'))
  }
  await page.eval(`document.querySelector('.accent-follow').click()`); await sleep(400)
  check('「跟随主题」恢复主题自己的颜色', (await accentVar()) === own, await accentVar())
  await page.eval("document.querySelector('.accent-follow input').focus()")
  await key('ArrowRight', 39)
  check('方向键选择下一色并聚焦', await until(() => page.eval("document.activeElement.matches('.accents input[value=sage]:checked')")))
  await key('ArrowLeft', 37)
  check('方向键回到跟随主题', await until(() => page.eval("document.activeElement.matches('.accent-follow input:checked')")))
  await key('Tab', 9)
  check('一组色卡只占一次 Tab', await page.eval("!document.activeElement.closest('.accents')"))
  await page.eval(`document.querySelector('.nav-item[data-section=typography]').click()`)
  await until(() => page.eval("Boolean(document.querySelector('.code-preview')?.srcdoc)"))
  // Table and code block styles: options, live preview, applied and saved.
  const seg = (label) => `[...document.querySelectorAll('.segmented')].find((g) => g.getAttribute('aria-label') === ${JSON.stringify(label)})`
  const opts = (label) => page.eval(`[...${seg(label)}.querySelectorAll('button')].map((b) => b.textContent.trim()).join()`)
  check('表格样式：跟随主题 + 5 种', (await opts('表格样式')) === '跟随主题,卡片,网格,简约,斑马纹,横线', await opts('表格样式'))
  check('代码块样式：跟随主题 + 5 种', (await opts('代码块样式')) === '跟随主题,卡片,纸张,终端,简约,方格', await opts('代码块样式'))
  const fits = await page.eval(`(() => { const box = document.querySelector('.content .scroll').getBoundingClientRect(); return [...document.querySelectorAll('.segmented')].every((g) => g.getBoundingClientRect().right <= box.right + 1) })()`)
  check('分段选项都在面板宽度以内', fits)
  const pick = async (label, option) => { await page.eval(`[...${seg(label)}.querySelectorAll('button')].find((b) => b.textContent.trim() === ${JSON.stringify(option)}).click()`); await sleep(500) }
  const before = await page.eval(`document.querySelector('.code-preview').srcdoc.length`)
  await pick('表格样式', '斑马纹')
  await pick('代码块样式', '终端')
  const applied = await page.eval(`({ table: document.documentElement.dataset.table, code: document.documentElement.dataset.code, preview: document.querySelector('.code-preview').srcdoc.includes('--code-keyword: #') })`)
  check('选「斑马纹」「终端」后立即生效，预览也更新', applied.table === 'zebra' && applied.code === 'terminal' && applied.preview, JSON.stringify({ ...applied, before }))
  await sleep(500)
  const saved = readFileSync(join(config, 'settings.yaml'), 'utf8')
  check('两种样式都保存到 settings.yaml', /^tableStyle: zebra$/m.test(saved) && /^codeStyle: terminal$/m.test(saved))
  if (shotDir) {
    await page.eval(`${seg('代码块样式')}.scrollIntoView({ block: 'center' })`); await sleep(300)
    const { data } = await page.send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(join(shotDir, 'styles.png'), Buffer.from(data, 'base64'))
  }
  await pick('表格样式', '跟随主题')
  await pick('代码块样式', '跟随主题')
  const back = await page.eval(`({ table: document.documentElement.dataset.table, code: document.documentElement.dataset.code })`)
  check('「跟随主题」回到主题自己的样式', back.table === (theme === 'drafting' ? 'grid' : 'card') && back.code === (theme === 'drafting' ? 'grid' : 'card'), JSON.stringify(back))
  page.close(); main.close()
} catch (e) { check('script', false, e.message) } finally { child.kill() }
process.exit(results.length > 0 && results.every(Boolean) ? 0 : 1)
