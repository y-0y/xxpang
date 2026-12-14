// Settings › 插件: a compact catalog with optional details and permission labels.
// Check switch persistence and the settings-to-data-viewer path, replacing only
// the OS picker in this isolated Electron session.
// Usage (after npm run build): node scripts/e2e-plugins-page.mjs [shotDir] [theme] [width] [height]
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import electron from 'electron'

const [shotDir, theme = 'sage', width = '1500', height = '1000'] = process.argv.slice(2)
const root = mkdtempSync(join(tmpdir(), 'xxpang-plugins-'))
const config = join(root, 'config'); mkdirSync(config)
const vault = join(root, 'vault'); mkdirSync(vault)
const documentPath = join(vault, '论文笔记.md')
const documentText = '# 论文笔记\n'
writeFileSync(documentPath, documentText)
writeFileSync(join(vault, '参考论文.pdf'), '')
const csvPath = join(vault, '样例数据.csv')
writeFileSync(csvPath, '试验,结果\n本地样例,通过\n')
writeFileSync(join(config, 'sessions.yaml'), `workspace: ${JSON.stringify(vault)}\nsidebarVisible: true\n`)
const dark = ['drafting', 'slate', 'retroma', 'wasp', 'sujian'].includes(theme)
writeFileSync(join(config, 'settings.yaml'), `appearance: ${dark ? 'dark' : 'light'}\n${dark ? 'darkTheme' : 'lightTheme'}: ${theme}\nautoSave: false\n`)
const child = spawn(electron, ['--inspect=9404', process.cwd(), '--remote-debugging-port=9405', vault], {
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
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  [plugins] ${name}${detail ? '  — ' + String(detail).slice(0, 300) : ''}`) }
try {
  const main = await connect((await until(async () => (await list(9404))[0], 'main')).webSocketDebuggerUrl)
  const page = await connect((await until(async () => (await list(9405)).find((t) => t.type === 'page' && t.url.includes('index.html')), 'page')).webSocketDebuggerUrl)
  const W = "process.mainModule.require('electron').BrowserWindow.getAllWindows()[0]"
  await main.eval(`${W}.setBounds({ x: 0, y: 0, width: ${width}, height: ${height} }), ${W}.show()`)
  await until(() => page.eval("!!document.querySelector('.ribbon')"), 'app')
  await sleep(400)
  const shot = async (name) => {
    if (!shotDir) return
    const { data } = await page.send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(join(shotDir, `${name}-${theme}-${width}.png`), Buffer.from(data, 'base64'))
  }
  const mouse = (type, p) => page.send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: 'left', clickCount: 1 })
  const click = async (selector) => {
    const p = await page.eval(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); el.scrollIntoView({ block: 'center' }); const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()`)
    await mouse('mouseMoved', p); await mouse('mousePressed', p); await mouse('mouseReleased', p); await sleep(350)
  }
  const card = (id) => `.plugin[data-plugin="${id}"]`

  await page.eval(`window.dispatchEvent(new KeyboardEvent('keydown', { key: ',', code: 'Comma', ctrlKey: true, cancelable: true }))`); await sleep(400)
  await page.eval(`[...document.querySelectorAll('.nav-item')].find((b) => b.textContent.includes('插件')).click()`); await sleep(500)

  const state = () => page.eval(`({
    count: document.querySelector('.hero-count')?.textContent.replace(/\\s+/g, ''),
    cards: [...document.querySelectorAll('.plugin')].map((c) => c.dataset.plugin + (c.classList.contains('off') ? ':off' : ':on') + ':' + (c.querySelector('.plugin-body')?.getClientRects().length ? 'body' : '-')).join(' ')
  })`)
  let st = await state()
  check('页头显示已启用数量，8 个插件，默认折叠设置与权限', st.count === '8/8已启用' && st.cards === 'webview:on:- pdf:on:- html:on:- data:on:- graph:on:- anchor:on:- reading-status:on:- document-tasks:on:-', JSON.stringify(st))
  await click(`${card('webview')} .disclosure`)
  const pills = await page.eval(`[...document.querySelectorAll('${card('webview')} .perm-pill')].map((p) => p.textContent.trim() + '|' + !!p.title).join(',')`)
  check('权限直接显示成标签，悬停看说明', pills === '网络（任意地址）|true,读取文档|true', pills)
  const badge = await page.eval(`document.querySelector('.hero-badge')?.textContent.trim()`)
  check('页头有本机运行的徽章', badge === '本机运行 · 不下载代码', badge)
  await shot('top')

  const details = await page.eval(`(() => { const d = document.querySelector('${card('webview')} .details'); return d ? { heads: [...d.querySelectorAll('h4')].map((h) => h.textContent).join(), features: d.querySelectorAll('.features li').length, perms: d.querySelectorAll('.permission').length, label: document.querySelector('${card('webview')} .disclosure').textContent.trim() } : null })()`)
  check('「查看详情」展开功能和权限两栏，按钮变成「收起详情」', details && details.heads === '能做什么,需要的权限' && details.features > 0 && details.perms === 2 && details.label === '收起详情', JSON.stringify(details))
  await page.eval(`document.querySelector('.content')?.scrollTo?.(0, 0); document.querySelector('${card('webview')}').scrollIntoView({ block: 'start' })`); await sleep(250)
  await shot('details')
  await click(`${card('webview')} .disclosure`)
  check('再点一次收起', await page.eval(`!document.querySelector('${card('webview')} .details')`))

  await click(`${card('pdf')} .disclosure`)
  check('展开后显示 PDF 设置', (await state()).cards.includes('pdf:on:body'))
  await click(`${card('pdf')} .switch`)
  st = await state()
  check('关掉插件：卡片收起设置区，计数变成 7/8', st.count === '7/8已启用' && st.cards.includes('pdf:off:-'), JSON.stringify(st))
  await shot('off')
  await sleep(600)
  check('开关状态保存到 settings.yaml', /^pluginPdf: false$/m.test(readFileSync(join(config, 'settings.yaml'), 'utf8')))
  await click(`${card('pdf')} .switch`)
  st = await state()
  check('重新打开后恢复', st.count === '8/8已启用' && st.cards.includes('pdf:on:body'), JSON.stringify(st))

  for (const [id, label] of [['webview','网页视图'],['pdf','PDF 阅读器'],['html','HTML 查看器'],['data','数据查看器'],['graph','关系图谱'],['anchor','Markdown 锚点与注释清理'],['reading-status','阅读状态']]) {
    const icon = '.ribbon button[aria-label^="' + label + '："]'
    await click(card(id) + ' .switch')
    await until(() => page.eval('!document.querySelector(' + JSON.stringify(icon) + ')'), id + ' disable')
    await click(card(id) + ' .switch')
    await until(() => page.eval('!!document.querySelector(' + JSON.stringify(icon) + ')'), id + ' enable')
    check('停用和重新启用会同步功能区入口：' + label, true)
  }

  // Intercept only the native dialog. The settings click, preload and IPC,
  // exact picker filters, tab selection and CSV rendering stay real.
  const dialog = "process.mainModule.require('electron').dialog"
  await main.eval(`(() => {
    const dialog = ${dialog}
    globalThis.originalPicker = dialog.showOpenDialog
    dialog.showOpenDialog = async (_window, options) => {
      globalThis.dataPickerFilters = options.filters?.[0]?.extensions
      return { canceled: false, filePaths: [${JSON.stringify(csvPath)}] }
    }
    return true
  })()`)
  try {
    await click(`${card('data')} .disclosure`)
    await click(`${card('data')} .plugin-body button`)
    await until(() => page.eval("document.querySelector('.tab.selected .tab-title')?.textContent === '样例数据.csv'"), '打开样例数据文件')
    await until(() => page.eval(`[...document.querySelectorAll('.data:not(.hidden) .body .cell-value')].some(cell => cell.textContent === '本地样例')`), '渲染 CSV 单元格')
    const extensions = await main.eval('globalThis.dataPickerFilters')
    check('数据查看器设置按钮使用 CSV / TSV / JSON，打开数据标签页', extensions?.join() === 'csv,tsv,json' && await page.eval(`!document.querySelector('.window[role="dialog"]')`), JSON.stringify(extensions))
  } finally {
    await main.eval(`${dialog}.showOpenDialog = globalThis.originalPicker; true`)
  }
  await click('.ribbon button[aria-label="设置"]')
  await until(() => page.eval(`!!document.querySelector('.window[role="dialog"]')`), '重新打开设置')

  const row = (name) => `[...document.querySelectorAll('.tree .row')].find((r) => r.querySelector('.name')?.textContent === ${JSON.stringify(name)})`
  const mark = (name) => page.eval(`${row(name)}?.querySelector('.reading-status')?.getAttribute('aria-label').replace('阅读状态：', '') ?? null`)
  const showFileMenu = async (name) => {
    await page.eval(`${row(name)}.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 160, clientY: 180 }))`)
    await until(() => page.eval(`Boolean(document.querySelector('.menu .item'))`), '文件菜单')
  }
  const menu = async (name, label) => {
    await showFileMenu(name)
    await page.eval(`[...document.querySelectorAll('.menu .item')].find((b) => b.textContent.trim().startsWith(${JSON.stringify(label)})).click()`)
  }
  const choose = async (label) => {
    const item = `[...document.querySelectorAll('.menu .choice')].find((option) => option.textContent.trim() === ${JSON.stringify(label)})`
    await until(() => page.eval(`Boolean(${item})`), '阅读状态选项')
    await page.eval(`${item}.click()`)
  }

  await page.eval(`document.querySelector('[aria-label="设置"] .close').click()`)
  await until(() => page.eval(`Boolean(${row('论文笔记.md')})`), '文件列表')
  check('首次打开文件列表没有自动加状态', (await mark('论文笔记.md')) === null)
  await showFileMenu('参考论文.pdf')
  await choose('未读')
  await until(async () => (await mark('参考论文.pdf')) === '未读', 'PDF 状态')
  await showFileMenu('论文笔记.md')
  await choose('在读')
  await until(async () => (await mark('论文笔记.md')) === '在读', 'Markdown 状态')
  check('PDF 和 Markdown 可以分别标记', (await mark('参考论文.pdf')) === '未读' && (await mark('论文笔记.md')) === '在读')

  await page.eval(`${row('论文笔记.md')}.click()`)
  await until(() => page.eval(`document.querySelector('.tab.selected .tab-title')?.textContent === '论文笔记.md'`), '文档打开')
  check('打开文件时状态保持不变', (await mark('论文笔记.md')) === '在读')
  const ribbon = '.ribbon [aria-label="阅读状态：标记当前文件…"]'
  await page.eval(`document.querySelector(${JSON.stringify(ribbon)}).click()`)
  await choose('已读')
  await until(async () => (await mark('论文笔记.md')) === '已读', '已读标签')
  check('功能区能标记当前文件且正文未被改写', readFileSync(documentPath, 'utf8') === documentText)

  await menu('论文笔记.md', '重命名…')
  await until(() => page.eval(`Boolean(document.querySelector('#prompt-input'))`), '改名输入框')
  await page.eval(`(() => { const input = document.querySelector('#prompt-input'); input.value = '已整理.md'; input.dispatchEvent(new Event('input', { bubbles: true })) })()`)
  await page.eval(`document.querySelector('.prompt').requestSubmit()`)
  await until(async () => (await mark('已整理.md')) === '已读', '改名后状态')
  check('状态随改名保留', (await mark('已整理.md')) === '已读')
  await shot('reading-state')

  await page.eval(`document.querySelector('.ribbon button[aria-label="设置"]').click()`)
  await page.eval(`[...document.querySelectorAll('.nav-item')].find((b) => b.textContent.includes('插件')).click()`)
  await click(`${card('reading-status')} .switch`)
  check('关闭插件后隐藏状态和功能区入口', (await mark('已整理.md')) === null && await page.eval(`!document.querySelector(${JSON.stringify(ribbon)})`))
  await click(`${card('reading-status')} .switch`)
  check('重新启用时原状态恢复', (await mark('已整理.md')) === '已读')
  await page.eval(`document.querySelector('[aria-label="设置"] .close').click()`)
  await sleep(700)
  await main.eval(`${W}.webContents.reload()`)
  await until(async () => (await mark('已整理.md')) === '已读', '重载后状态')
  check('重新打开界面后从本机恢复状态', (await mark('参考论文.pdf')) === '未读' && (await mark('已整理.md')) === '已读')

  const longName = '长标题用于确认右键菜单宽度'.repeat(6) + '.md'
  const longPath = join(vault, longName)
  writeFileSync(longPath, '# 比较时使用的长标题\n')
  await main.eval(`${W}.webContents.send('app:open-paths', ${JSON.stringify({ dirs: [], files: [longPath] })})`)
  await until(() => page.eval(`document.querySelector('.tab.selected .tab-title')?.textContent === ${JSON.stringify(longName)}`), '打开长标题文件')
  await showFileMenu('已整理.md')
  const menuSize = await page.eval(`(() => {
    const menu = document.querySelector('.menu');
    const bounds = menu.getBoundingClientRect();
    const items = [...menu.querySelectorAll('.item')];
    const label = items.find((item) => item.textContent.trim().startsWith('与当前文件')).querySelector('span');
    const hints = [...menu.querySelectorAll('kbd')];
    const choices = [...menu.querySelectorAll('.choice')];
    return {
      width: bounds.width,
      ellipsis: getComputedStyle(label).textOverflow === 'ellipsis' && label.scrollWidth > label.clientWidth,
      title: label.title.includes(${JSON.stringify(longName)}),
      hints: hints.map((hint) => hint.textContent),
      hintsFit: [...hints, ...choices].every((hint) => hint.getBoundingClientRect().right < bounds.right),
      checked: choices.find((choice) => choice.getAttribute('aria-checked') === 'true')?.textContent.trim()
    };
  })()`)
  check('长标题菜单保持紧凑，省略号保留完整标题提示', menuSize.width <= 300.1 && menuSize.ellipsis && menuSize.title, JSON.stringify(menuSize))
  check('快捷键和阅读状态仍在菜单可见范围内', menuSize.hintsFit && menuSize.checked === '已读' && menuSize.hints.includes('F2'), JSON.stringify(menuSize))
  if (shotDir) {
    await sleep(150)
    await shot('compact-menu')
  }
  await page.eval(`[...document.querySelectorAll('.menu .item')].find((item) => item.textContent.trim().startsWith('与当前文件')).click()`)
  const comparison = '[role="dialog"][aria-label="比较版本"]'
  check('点被截断的比较菜单仍能打开比较窗口', await until(() => page.eval(`Boolean(document.querySelector(${JSON.stringify(comparison)}))`), '比较窗口'))
  await page.eval(`document.querySelector(${JSON.stringify(comparison + ' button[aria-label="关闭"]')}).click()`)
  await sleep(180)

  await showFileMenu('已整理.md')
  await choose('已读') // the current one again clears it
  await until(async () => (await mark('已整理.md')) === null, '清除状态')
  const saved = Object.values(JSON.parse(readFileSync(join(config, 'reading-status.json'), 'utf8')))
  check('清除只影响所选文件并写入本机状态', saved.length === 1 && saved[0] === 'unread')
  page.close(); main.close()
} catch (e) { check('script', false, e.message) } finally { child.kill() }
process.exit(results.length > 0 && results.every(Boolean) ? 0 : 1)
