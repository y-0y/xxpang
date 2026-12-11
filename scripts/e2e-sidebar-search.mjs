// Obsidian-style sidebar: the open folder's contents start the tree (no
// header row for the folder itself, no other recent folders), and a
// 文件 / 搜索 tab pair, where 搜索 is the full-text search.
// Usage (after npm run build): node scripts/e2e-sidebar-search.mjs [shotDir] [theme]
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import electron from 'electron'

const shotDir = process.argv[2]
const theme = process.argv[3] ?? 'sage'
const root = mkdtempSync(join(tmpdir(), 'xxpang-search-'))
const ws = join(root, 'local-files'), other = join(root, 'other-folder'), config = join(root, 'config')
mkdirSync(join(ws, '10 科研', 'gurobi'), { recursive: true }); mkdirSync(join(ws, '20 学习')); mkdirSync(other); mkdirSync(config)
writeFileSync(join(ws, '10 科研', 'gurobi', '②下界推导.md'), '# 下界推导\n\n全局下界由松弛给出。\n\n再次检查下界是否收紧。\n' + 'right\n'.repeat(8000) + 'same tail\n')
writeFileSync(join(ws, '20 学习', '笔记.md'), '# 笔记\n\n这里也提到下界。\n')
const longQuery = 'abc'.repeat(20000) + 'end'
writeFileSync(join(ws, '00 导航.md'), '# 导航\n\n没有那个词。\n\nİx' + longQuery.toUpperCase() + 'y\n' + 'left\n'.repeat(8000) + 'same tail\n')
writeFileSync(join(config, 'settings.yaml'), `appearance: light\nlightTheme: ${theme}\ndefaultMode: reading\nautoSave: false\nuiScale: 1\n`)
writeFileSync(join(config, 'sessions.yaml'), [
  'workspace: ' + JSON.stringify(ws), 'recentWorkspaces:', '  - ' + JSON.stringify(ws), '  - ' + JSON.stringify(other),
  'openFiles: []', 'sidebarVisible: true', 'expandedDirs: []'
].join('\n'))

const child = spawn(electron, ['--inspect=9398', process.cwd(), '--remote-debugging-port=9399', ws], {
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
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  [search] ${name}${detail ? '  — ' + String(detail).slice(0, 260) : ''}`) }
try {
  const main = await connect((await until(async () => (await list(9398))[0], 'main')).webSocketDebuggerUrl)
  const page = await connect((await until(async () => (await list(9399)).find((t) => t.type === 'page' && t.url.includes('index.html')), 'page')).webSocketDebuggerUrl)
  const W = "process.mainModule.require('electron').BrowserWindow.getAllWindows()[0]"
  await main.eval(`${W}.setBounds({ x: 0, y: 0, width: 1300, height: 800 }), ${W}.show()`)
  await until(() => page.eval("document.querySelectorAll('.sidebar .row').length === 3"), 'tree')
  await sleep(400)
  const shot = async (name) => {
    if (!shotDir) return
    const { data } = await page.send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(join(shotDir, `${name}-${theme}.png`), Buffer.from(data, 'base64'))
  }
  const mouse = (type, p, button = 'left') => page.send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button, clickCount: 1 })
  const click = async (selector) => {
    const p = await page.eval(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.x + Math.min(r.width / 2, 40), y: r.y + r.height / 2 } })()`)
    await mouse('mouseMoved', p); await mouse('mousePressed', p); await mouse('mouseReleased', p); await sleep(250)
  }
  const type = (text) => page.send('Input.insertText', { text })
  const shortcut = (key, code, mods) => page.eval(`window.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, code: ${JSON.stringify(code)}, cancelable: true, ...${JSON.stringify(mods)} }))`)
  const status = () => page.eval(`document.querySelector('.search-panel .status').textContent`)
  const matchCount = () => page.eval(`document.querySelectorAll('.search-panel .match').length`)

  const welcome = await page.eval(`(() => {
    const page = document.querySelector('.welcome')
    const actions = page.querySelector('.tiles')
    const resume = actions.nextElementSibling
    return {
      cards: [...actions.querySelectorAll('.tile-title')].map((label) => label.textContent.trim()),
      resume: resume?.textContent.replace(/\\s+/g, ' ').trim(),
      target: resume?.getAttribute('title'),
      older: [...page.querySelectorAll('.recent-row')].map((row) => row.getAttribute('title')),
      greeting: page.querySelector('h1').textContent.trim(),
      illustration: page.querySelector('img').naturalWidth > 0
    }
  })()`)
  check('welcome prioritizes three actions and keeps its greeting and illustration',
    welcome.cards.join() === '新建笔记,打开文件,打开文件夹' && welcome.greeting.endsWith('，写点什么吧') && welcome.illustration, JSON.stringify(welcome))
  check('continue sits next to the main actions and the earlier folder stays in recents',
    welcome.resume?.includes('继续上次的文件夹') && welcome.target === ws && welcome.older.length === 1 && welcome.older[0] === other, JSON.stringify(welcome))
  await main.eval(`${W}.setBounds({ x: 0, y: 0, width: 520, height: 550 }), ${W}.webContents.setZoomFactor(1.25)`); await sleep(400)
  const compactWelcome = await page.eval(`(() => {
    const welcome = document.querySelector('.welcome')
    const actions = [...welcome.querySelectorAll('.tile, .continue-workspace')].map((button) => button.getBoundingClientRect())
    return {
      fits: welcome.scrollWidth <= welcome.clientWidth + 1,
      rows: actions.map((action) => Math.round(action.top)),
      order: actions.every((action, index) => index === 0 || action.top >= actions[index - 1].bottom),
      allVisible: actions.at(-1).bottom <= welcome.getBoundingClientRect().bottom + 1
    }
  })()`)
  check('welcome stacks the three actions and continue at minimum width with 125% scaling',
    compactWelcome.fits && compactWelcome.rows.length === 4 && compactWelcome.order && compactWelcome.allVisible, JSON.stringify(compactWelcome))
  await main.eval(`${W}.setBounds({ x: 0, y: 0, width: 1300, height: 800 }), ${W}.webContents.setZoomFactor(1)`); await sleep(400)
  await click('.continue-workspace')
  check('continue opens the workspace shown on the card', await until(
    () => page.eval("document.querySelector('.sidebar .switcher-name')?.textContent === 'local-files' && document.querySelectorAll('.sidebar .row').length === 3"), 'continued workspace'))

  // --- Files page ---
  const tree = await page.eval(`(() => ({
    headers: document.querySelectorAll('.sidebar .group').length,
    rows: [...document.querySelectorAll('.sidebar .tree .row')].map((r) => r.getAttribute('aria-level') + ':' + r.querySelector('.name').textContent).join(' | '),
    text: document.querySelector('.sidebar .scroll').textContent,
    switcher: document.querySelector('.sidebar .switcher-name').textContent
  }))()`)
  check('the tree starts with the folder contents, no header row for the folder', tree.headers === 0 && tree.rows === '1:10 科研 | 1:20 学习 | 1:00 导航.md', JSON.stringify(tree))
  check('other recent folders are not listed in the tree (the switcher below has them)', !/other-folder|LOCAL-FILES/i.test(tree.text) && tree.switcher === 'local-files', tree.switcher)
  const tabs0 = await page.eval(`[...document.querySelectorAll('.sidebar .view-tab')].map((b) => b.getAttribute('aria-label') + '=' + b.getAttribute('aria-selected')).join()`)
  check('文件 / 搜索 tabs, 文件 selected', tabs0 === '文件=true,搜索=false', tabs0)

  // Right-click the empty space below the tree: the folder's own menu.
  const empty = await page.eval(`(() => { const t = document.querySelector('.sidebar .tree').getBoundingClientRect(); return { x: t.x + 60, y: t.bottom - 40, h: t.height } })()`)
  await mouse('mouseMoved', empty); await mouse('mousePressed', empty, 'right'); await mouse('mouseReleased', empty, 'right'); await sleep(250)
  const emptyMenu = await page.eval(`[...document.querySelectorAll('.menu .item')].map((b) => b.textContent.trim()).join(',')`)
  check('the tree fills the sidebar; right-clicking its empty space offers new file / folder', empty.h > 400 && emptyMenu.startsWith('New File…,New Folder…'), `${empty.h} ${emptyMenu}`)
  await page.eval(`document.querySelector('.layer')?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))`); await sleep(150)
  await shot('files')

  // --- Search page ---
  await click('.sidebar .view-tab[aria-label="搜索"]')
  const focused = await page.eval(`document.activeElement?.placeholder ?? ''`)
  const hint = await status()
  check('the 搜索 tab shows the search field, focused, with a hint', focused === '输入并开始搜索…' && hint.includes('local-files'), `${focused} / ${hint}`)
  check('the file toolbar and tree are not shown on the search page', await page.eval(`!document.querySelector('.sidebar .tree-tools') && !document.querySelector('.sidebar .tree')`))
  await type('下界')
  await until(async () => (await matchCount()) === 4, 'results', 40).catch(() => null)
  const found = await page.eval(`(() => ({
    status: document.querySelector('.search-panel .status').textContent,
    files: [...document.querySelectorAll('.search-panel .file')].map((f) => f.querySelector('.file-name').textContent + '(' + f.querySelector('.count').textContent + ')' + (f.querySelector('.detail')?.textContent ?? '')).join(' | '),
    marks: [...document.querySelectorAll('.search-panel .match mark')].map((m) => m.textContent).join()
  }))()`)
  check('matches are grouped by file, with counts and folders', found.files.replace(/\\/g, '/') === '②下界推导.md(3)10 科研/gurobi | 笔记.md(1)20 学习', JSON.stringify(found))
  check('the matched words are highlighted, and a summary is shown', found.marks === '下界,下界,下界,下界' && found.status === '2 个文件，4 处匹配', JSON.stringify(found))
  await shot('search')

  await click('.search-panel .file')
  check('clicking a file folds its matches', await page.eval(`document.querySelectorAll('.search-panel .match').length === 1 && document.querySelector('.search-panel .file').getAttribute('aria-expanded') === 'false'`))
  await click('.search-panel .file')
  check('clicking it again unfolds them', (await matchCount()) === 4)

  await click('.search-panel .match')
  await until(() => page.eval(`document.querySelector('.tab.selected .tab-title')?.textContent.startsWith('②下界推导')`), 'opened', 40).catch(() => null)
  await sleep(500)
  const opened = await page.eval(`({ tab: document.querySelector('.tab.selected .tab-title')?.textContent ?? '', still: !!document.querySelector('.search-panel') })`)
  check('clicking a match opens its file, and the sidebar stays on search', opened.tab.startsWith('②下界推导') && opened.still, JSON.stringify(opened))

  await click('.sidebar .view-tab[aria-label="文件"]')
  const back = await page.eval(`({ tree: !!document.querySelector('.sidebar .tree'), selected: document.querySelector('.sidebar .row.selected .name')?.textContent ?? null })`)
  check('back on 文件, the tree shows the opened file selected', back.tree && back.selected === '②下界推导.md', JSON.stringify(back))

  // Ctrl+Shift+F: the search page, query kept, field focused.
  await shortcut('F', 'KeyF', { ctrlKey: true, shiftKey: true }); await sleep(400)
  const viaKey = await page.eval(`({ panel: !!document.querySelector('.search-panel'), value: document.activeElement?.value ?? null })`)
  check('Ctrl+Shift+F opens the search page with the last query, focused', viaKey.panel && viaKey.value === '下界', JSON.stringify(viaKey))
  await until(async () => (await matchCount()) === 4, 'results again', 40).catch(() => null)

  await page.eval(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }))`)
  await sleep(300)
  const cleared = await page.eval(`({ value: document.querySelector('.search-panel input').value, matches: document.querySelectorAll('.search-panel .match').length })`)
  check('Escape clears the query and the results', cleared.value === '' && cleared.matches === 0, JSON.stringify(cleared))

  await type('不存在的词')
  await until(async () => (await status()) === '没有找到匹配', 'no match', 40).catch(() => null)
  check('a query with no matches says so', (await status()) === '没有找到匹配', await status())

  await page.eval(`document.querySelector('.search-panel input').select()`); await type(longQuery)
  await until(async () => (await matchCount()) === 1, 'long query results')
  const longPreview = await page.eval(`document.querySelector('.search-panel .match mark').textContent`)
  check('a pasted 60,003-character query highlights from the correct offset after Unicode text', longPreview.startsWith('ABCABC'))

  // Hidden sidebar: Ctrl+Shift+F shows it on the search page.
  await shortcut('\\', 'Backslash', { ctrlKey: true }); await sleep(300)
  check('Ctrl+\\ hides the sidebar', await page.eval(`!document.querySelector('.sidebar')`))
  await shortcut('F', 'KeyF', { ctrlKey: true, shiftKey: true }); await sleep(400)
  check('with the sidebar hidden, Ctrl+Shift+F shows it on search', await page.eval(`!!document.querySelector('.sidebar .search-panel')`))

  await page.eval(`document.querySelector('.search-panel input').select()`); await type('下界')
  await until(async () => (await matchCount()) === 4, 'results 3', 40).catch(() => null)
  const outline = () => shortcut('1', 'Digit1', { ctrlKey: true, altKey: true })
  const layout = () => page.eval(`(() => {
    const pane = (selector) => {
      const node = document.querySelector(selector);
      return node ? { width: node.clientWidth, position: getComputedStyle(node).position } : null;
    };
    return { viewport: innerWidth, main: pane('.main').width, outline: pane('.outline'), sidebar: pane('.sidebar') };
  })()`)
  await outline(); await sleep(300)
  const wide = await layout()
  check('wide window docks both panels', wide.sidebar?.position === 'relative' && wide.outline?.position === 'relative', JSON.stringify(wide))
  await main.eval(`${W}.setBounds({ x: 0, y: 0, width: 780, height: 800 })`); await sleep(400)
  const narrow = await layout()
  check('narrow window gives the document at least 420px by collapsing the outline', !narrow.outline && narrow.main >= 420, JSON.stringify(narrow))
  await outline(); await sleep(250)
  const floatingOutline = await layout()
  check('outline opens over the document without shrinking it', floatingOutline.outline?.position === 'absolute' && floatingOutline.main === narrow.main)
  await click('.outline .item')
  check('jumping to a heading dismisses the floating outline', !(await layout()).outline)
  await main.eval(`${W}.setBounds({ x: 0, y: 0, width: 520, height: 550 }), ${W}.webContents.setZoomFactor(1.25)`); await sleep(400)
  const smallest = await layout()
  check('minimum-width window at 125% reserves the document column', !smallest.sidebar && !smallest.outline && smallest.main >= smallest.viewport - 45, JSON.stringify(smallest))
  await click('.ribbon [aria-label="显示侧边栏"]')
  const floatingSidebar = await layout()
  check('sidebar is still reachable and does not shrink the document', floatingSidebar.sidebar?.position === 'absolute' && floatingSidebar.main === smallest.main)
  await outline(); await sleep(250)
  const switched = await layout()
  check('the narrowest window shows at most one floating panel', switched.outline?.position === 'absolute' && !switched.sidebar)
  await outline(); await sleep(250)
  await main.eval(`${W}.setBounds({ x: 0, y: 0, width: 1300, height: 800 }), ${W}.webContents.setZoomFactor(1)`); await sleep(400)
  const restored = await layout()
  check('widening restores both docked panels', restored.sidebar?.position === 'relative' && restored.outline?.position === 'relative', JSON.stringify(restored))
  await outline(); await sleep(250)
  await main.eval(`${W}.setBounds({ x: 0, y: 0, width: 700, height: 800 })`); await sleep(400)
  await shot('search-700')
  await click('.sidebar .view-tab[aria-label="文件"]')
  await shot('files-700')

  await page.eval(`(() => {
    const row = [...document.querySelectorAll('.sidebar .row')].find((r) => r.querySelector('.name')?.textContent === '00 导航.md');
    row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 100, clientY: 160 }));
  })()`)
  await page.eval(`[...document.querySelectorAll('.menu .item')].find((item) => item.textContent.includes('与当前文件比较')).click()`)
  const stats = '[role=dialog][aria-label="比较版本"] .stats'
  await until(() => page.eval(`Boolean(document.querySelector(${JSON.stringify(stats)}))`), 'large comparison opens')
  const diff = await page.eval(`document.querySelector(${JSON.stringify(stats)}).textContent`)
  check('8,000-line replacements keep both versions and open the comparison', diff.includes('+8005') && diff.includes('−8005'), diff)
  page.close(); main.close()
} catch (e) { check('script', false, e.message) } finally { child.kill() }
process.exit(results.length > 0 && results.every(Boolean) ? 0 : 1)
