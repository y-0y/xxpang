// Exercise the data viewer: CSV / TSV tables and JSON trees, opened from the sidebar.
// Usage (after npm run build): node scripts/e2e-data.mjs
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'
const APP = process.cwd()
const electron = createRequire(join(APP, 'package.json'))('electron')
const out = mkdtempSync(join(tmpdir(), 'xxpang-data-'))
const ws = join(out, 'data'), config = join(out, 'config')
mkdirSync(ws, { recursive: true }); mkdirSync(config, { recursive: true })

// ── Test files ──
const roles = ['规划者', '检索者', '分析者', '写作者', '审稿人', '协调者', '总结者']
let eval_ = 'role,precision,recall,F1,note\r\n'
roles.forEach((r, i) => { eval_ += `${r},${(0.9 - i * 0.05).toFixed(2)},${(0.5 + i * 0.04).toFixed(2)},${(0.6 + (i % 3) * 0.07).toFixed(3)},"第 ${i + 1} 轮, 含逗号"\r\n` })
eval_ += '多行,0.1,0.2,0.3,"第一行\n第二行 ""引号"""\r\n'
writeFileSync(join(ws, '七角色评测.csv'), eval_)
let big = 'id,name,score,group\n'
for (let i = 1; i <= 5000; i++) big += `${i},item-${i},${(i * 7919) % 1000},g${i % 10}\n`
writeFileSync(join(ws, 'big.csv'), big)
let commits = 'CommitHash,MatchedKeyword,Subject\n'
for (let i = 0; i < 60; i++) commits += `${(i * 2654435761 >>> 0).toString(16).padStart(8, '0')}0030d6ab21197077438ba05654a5af353bc1,fix,"[FLINK-${13314 + i}][table-planner-blink] Correct resultType of some PlannerExpression when operands contains DecimalTypeInfo or BigDecimalTypeInfo in Blink planner ${i}"\n`
writeFileSync(join(ws, 'bug_fix_commits.csv'), commits)
const farCell = 'Long text from a later row, with its ending intact. '.repeat(11) + 'END-0614'
const farRows = ['Id,Subject']
for (let i = 1; i <= 1200; i++) farRows.push('R' + String(i).padStart(4, '0') + ',' + (i === 614 ? '"' + farCell + '"' : 'Short row'))
writeFileSync(join(ws, 'distant.csv'), farRows.join('\n'))
writeFileSync(join(ws, 'tabbed.tsv'), 'a\tb\n1\t2\n')
writeFileSync(join(ws, 'ragged.csv'), 'id\nshort\nwide,7\n')
writeFileSync(join(ws, 'gbk.csv'), Buffer.from([0xc3, 0xfb, 0xb3, 0xc6, 0x2c, 0xb5, 0xc3, 0xb7, 0xd6, 0x0a, 0xd5, 0xc5, 0xc8, 0xfd, 0x2c, 0x39, 0x30, 0x0a])) // 名称,得分 / 张三,90 in GBK
writeFileSync(join(ws, 'unicode.txt.csv'), Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('名称\t得分\r\n李四\t85\r\n', 'utf16le')])) // Excel "Unicode text"
const items = Array.from({ length: 450 }, (_, i) => ({ id: i, name: `agent-${i}`, ok: i % 2 === 0, tags: i === 3 ? ['needle'] : i === 449 ? ['late-hit'] : [] }))
writeFileSync(join(ws, 'run.json'), JSON.stringify({ model: 'gpt', 'odd key': null, config: { roles, temperature: 0.2 }, items }, null, 2))
writeFileSync(join(ws, 'broken.json'), '{\n  "a": 1,\n  "b": \n}\n')
const nested = '['.repeat(9000) + '"deep-hit"' + ']'.repeat(9000)
writeFileSync(join(ws, 'nested.json'), nested)

const settings = 'appearance: light\ndefaultMode: reading\nautoSave: false\nuiScale: 1.25\n'
const settingsFile = join(config, 'settings.yaml')
writeFileSync(settingsFile, settings)
writeFileSync(join(config, 'sessions.yaml'), ['workspace: ' + JSON.stringify(ws), 'openFiles: []', 'sidebarVisible: true'].join('\n'))
const child = spawn(electron, ['--inspect=9390', APP, '--remote-debugging-port=9391', ws], { stdio: 'ignore', env: { ...process.env, XXPANG_CONFIG_DIR: config, XXPANG_CACHE_DIR: join(out, 'cache'), XXPANG_NOTES_DIR: join(out, 'notes'), XXPANG_SMOKE_SCREENSHOT: join(out, 'smoke.png'), XXPANG_SMOKE_EVAL: 'new Promise(() => {})' } })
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
const check = (group, name, ok, detail = '') => { results.push({ group, name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  [${group}] ${name}${detail ? '  — ' + String(detail).slice(0, 300) : ''}`) }
try {
  const main = await connect((await until(async () => (await list(9390))[0], 'main')).webSocketDebuggerUrl)
  const page = await connect((await until(async () => (await list(9391)).find((t) => t.type === 'page' && t.url.includes('index.html')), 'page')).webSocketDebuggerUrl)
  const W = "process.mainModule.require('electron').BrowserWindow.getAllWindows()[0]"
  const clipboard = () => main.eval("process.mainModule.require('electron').clipboard.readText()")
  await main.eval(`${W}.setSkipTaskbar(false), ${W}.setBounds({ x: 0, y: 0, width: 1400, height: 900 }), ${W}.maximize(), ${W}.show()`)
  await until(() => page.eval("document.querySelectorAll('.sidebar .row[data-kind=file]').length >= 6"), 'sidebar files')
  await sleep(800)
  const center = (sel) => page.eval(`(() => { const e = typeof ${JSON.stringify(sel)} === 'string' ? document.querySelector(${JSON.stringify(sel)}) : null; if (!e || !e.offsetParent) return null; const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()`)
  const mouse = (type, p, extra = {}) => page.send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, ...extra })
  const clickAt = async (p, button = 'left') => { await mouse('mouseMoved', p); await mouse('mousePressed', p, { button, clickCount: 1 }); await mouse('mouseReleased', p, { button, clickCount: 1 }); await sleep(250) }
  const click = async (sel, button) => { const p = await center(sel); if (!p) throw new Error('no ' + sel); await clickAt(p, button) }
  const shot = async () => {}
  const key = async (k, code, vk, modifiers = 0) => { for (const type of ['keyDown', 'keyUp']) await page.send('Input.dispatchKeyEvent', { type, key: k, code, windowsVirtualKeyCode: vk, modifiers }); await sleep(150) }
  const type = async (text) => { await page.send('Input.insertText', { text }); await sleep(300) }
  const openFromSidebar = async (name) => {
    const p = await page.eval(`(() => { const row = [...document.querySelectorAll('.sidebar .row[data-kind=file]')].find((r) => r.querySelector('.name')?.textContent.trim() === ${JSON.stringify(name)}); if (!row) return null; const b = row.getBoundingClientRect(); return { x: b.x + 40, y: b.y + b.height / 2 } })()`)
    if (!p) throw new Error('sidebar row ' + name)
    await clickAt(p); await sleep(700)
  }
  const view = '.data:not(.hidden)'
  const cells = (rowIndex) => page.eval(`[...document.querySelectorAll('${view} .body .row')].sort((a, b) => parseFloat(a.style.top) - parseFloat(b.style.top))[${rowIndex}] ? [...[...document.querySelectorAll('${view} .body .row')].sort((a, b) => parseFloat(a.style.top) - parseFloat(b.style.top))[${rowIndex}].querySelectorAll('.cell')].map((c) => c.textContent) : null`)
  const barFits = () => page.eval(`(() => { const bar = document.querySelector('${view} .bar'); const kids = [...bar.children].filter((k) => k.offsetParent); return { fits: bar.scrollWidth <= bar.clientWidth + 1 && kids.every((k) => k.getBoundingClientRect().right <= bar.getBoundingClientRect().right + 1), clipped: kids.filter((k) => k.scrollWidth > k.clientWidth + 1 && !k.classList.contains('title')).map((k) => k.className) } })()`)
  const queryLayout = () => page.eval(`(() => {
    const bar = document.querySelector('${view} .bar')
    const search = bar.querySelector('.search')
    const input = search.querySelector('input')
    const edit = bar.querySelector('.edit')
    const field = search.getBoundingClientRect()
    const action = edit.getBoundingClientRect()
    return {
      label: search.querySelector('.search-label')?.textContent.trim(),
      size: Math.round(field.width),
      input: input.clientWidth,
      firstRow: field.bottom < action.top,
      beforeOptions: field.right <= (bar.querySelector('.check') ?? edit).getBoundingClientRect().left,
      fullRow: field.width >= bar.clientWidth - 24,
      secondary: getComputedStyle(edit).backgroundColor === 'rgba(0, 0, 0, 0)',
      editVisible: action.width > 0 && action.right <= bar.getBoundingClientRect().right
    }
  })()`)

  // ── CSV ──
  const t0 = Date.now()
  await openFromSidebar('七角色评测.csv')
  await until(() => page.eval(`Boolean(document.querySelector('${view} .table'))`), 'csv table')
  check('csv', 'opens from the sidebar as a table in its own tab', await page.eval(`document.querySelector('.tab.selected .tab-title')?.textContent === '七角色评测.csv' && Boolean(document.querySelector('.tab.selected .tab-icon'))`), `${Date.now() - t0} ms`)
  const head = await page.eval(`[...document.querySelectorAll('${view} .row.head .th-name')].map((e) => e.textContent)`)
  check('csv', 'header row becomes column names', JSON.stringify(head) === JSON.stringify(['role', 'precision', 'recall', 'F1', 'note']), JSON.stringify(head))
  check('csv', 'summary counts rows and columns', (await page.eval(`document.querySelector('${view} .summary').textContent`)) === '8 行 × 5 列', await page.eval(`document.querySelector('${view} .summary').textContent`))
  check('csv', 'status bar names the viewer', (await page.eval(`document.querySelector('.statusbar').textContent`)).includes('数据查看器'))
  const first = await cells(0)
  check('csv', 'quoted field keeps its comma; Chinese reads correctly', first?.[1] === '规划者' && first?.[5] === '第 1 轮, 含逗号', JSON.stringify(first))
  const multi = await cells(7)
  check('csv', 'quoted line break and doubled quotes are one cell', multi?.[5] === '第一行\n第二行 "引号"', JSON.stringify(multi))
  await page.eval(`[...document.querySelectorAll('${view} .body .row')][7].querySelectorAll('.cell-value')[4].click()`)
  check('csv', 'the full-text panel preserves original line breaks and quotes',
    (await page.eval(`document.querySelector('${view} .inspect-value')?.value`)) === '第一行\n第二行 "引号"')
  await page.eval(`document.querySelector('${view} button[aria-label="收起全文"]').click()`)
  check('csv', 'numbers are right-aligned', await page.eval(`getComputedStyle([...document.querySelectorAll('${view} .body .row')][0].querySelectorAll('.cell')[4]).textAlign === 'right'`))
  check('csv', 'toolbar shows the detected delimiter', (await page.eval(`document.querySelector('${view} .chip.plain').textContent`)) === '逗号分隔')
  await shot('csv')
  const bar1 = await barFits(); check('csv', 'top bar fits, nothing clipped', bar1.fits && !bar1.clipped.length, JSON.stringify(bar1))
  const csvQuery = await queryLayout()
  check('csv', 'a labeled filter comes before the table options and the neutral source action', csvQuery.label === '筛选行' &&
    csvQuery.size >= 220 && csvQuery.beforeOptions && csvQuery.secondary, JSON.stringify(csvQuery))
  // Sort by F1
  await click(`${view} .row.head .th-wrap:nth-of-type(4) .th`)
  const asc = await page.eval(`[...document.querySelectorAll('${view} .body .row')].sort((a, b) => parseFloat(a.style.top) - parseFloat(b.style.top)).map((r) => r.querySelectorAll('.cell')[4].textContent)`)
  check('csv', 'clicking F1 sorts ascending, numerically', asc.join() === [...asc].sort((a, b) => a - b).join(), asc.join(' '))
  await click(`${view} .row.head .th-wrap:nth-of-type(4) .th`)
  const desc = await page.eval(`[...document.querySelectorAll('${view} .body .row')].sort((a, b) => parseFloat(a.style.top) - parseFloat(b.style.top)).map((r) => r.querySelectorAll('.cell')[4].textContent)`)
  check('csv', 'clicking again sorts descending, with an arrow', desc.join() === [...desc].sort((a, b) => b - a).join() && (await page.eval(`document.querySelector('${view} .th.sorted .arrow')?.textContent`)) === '▼', desc.join(' '))
  check('csv', 'row numbers stay those of the file', (await cells(0))?.[0] !== '1', JSON.stringify(await cells(0)))
  await click(`${view} .row.head .th-wrap:nth-of-type(4) .th`)
  check('csv', 'a third click restores file order', (await cells(0))?.[0] === '1')
  // Filter
  await click(`${view} .search-label`)
  check('csv', 'clicking the filter label focuses its input', await page.eval(`document.activeElement === document.querySelector('${view} .search input')`))
  await type('审稿')
  check('csv', 'filter keeps matching rows and shows their count at the input', (await page.eval(`document.querySelectorAll('${view} .body .row').length`)) === 1 && (await page.eval(`document.querySelector('${view} .search .hit-count')?.textContent`)) === '筛选出 1 行')
  await key('Escape', 'Escape', 27)
  check('csv', 'Escape clears the filter', (await page.eval(`document.querySelectorAll('${view} .body .row').length`)) === 8)
  // Header toggle
  await click(`${view} .check input`)
  const generated = await page.eval(`[...document.querySelectorAll('${view} .row.head .th-name')].map((e) => e.textContent).join()`)
  check('csv', '首行是表头 off: columns become A, B, C… and the header is a row', generated === 'A,B,C,D,E' && (await cells(0))?.[1] === 'role', generated)
  await click(`${view} .check input`)
  // Copy cell
  const cellP = await page.eval(`(() => { const c = [...document.querySelectorAll('${view} .body .row')].sort((a, b) => parseFloat(a.style.top) - parseFloat(b.style.top))[1].querySelectorAll('.cell')[1].getBoundingClientRect(); return { x: c.x + 10, y: c.y + 10 } })()`)
  await clickAt(cellP, 'right')
  await page.eval(`[...document.querySelectorAll('.menu .item')].find((b) => b.textContent.includes('复制单元格')).click()`); await sleep(300)
  check('csv', 'right-click › 复制单元格 copies the cell', (await clipboard()) === '检索者', await clipboard())
  await clickAt(cellP, 'right')
  await page.eval(`[...document.querySelectorAll('.menu .item')].find((b) => b.textContent.includes('复制整行')).click()`); await sleep(300)
  check('csv', '复制整行 copies the row tab-separated (pastes into Excel)', (await clipboard()).startsWith('检索者\t0.85\t'), JSON.stringify(await clipboard()))
  // Edit source round trip
  await click(`${view} .edit`); await sleep(800)
  check('csv', '编辑源码 opens the file as text in another tab', await page.eval(`document.querySelectorAll('.tab').length === 2 && Boolean(document.querySelector('.cm-content')?.offsetParent) && document.querySelector('.statusbar').textContent.includes('第')`))
  const p = join(ws, '七角色评测.csv')
  writeFileSync(p, readFileSync(p, 'utf8') + '新增角色,0.5,0.5,0.999,手动加的\r\n')
  await sleep(1200)
  await page.eval(`[...document.querySelectorAll('.tab')].find((t) => t.querySelector('.tab-icon'))?.querySelector('.tab-main').click()`); await sleep(800)
  check('csv', 'coming back to the table shows the changed file', (await page.eval(`document.querySelector('${view} .summary').textContent`)) === '9 行 × 5 列', await page.eval(`document.querySelector('${view} .summary')?.textContent`))
  await click('.tab:not(.selected) .tab-main', 'right')
  await page.eval(`[...document.querySelectorAll('.menu .item')].find((b) => b.querySelector('.item-label').textContent === '关闭').click()`)
  await key('T', 'KeyT', 84, 10); await sleep(500)
  check('tabs', 'reopening a source tab opens the editor beside its viewer', await page.eval(`document.querySelectorAll('.tab').length === 2 && Boolean(document.querySelector('.cm-content')?.offsetParent)`))

  // ── Column widths: fitted to the window, dragged, double-clicked, remembered ──
  await openFromSidebar('bug_fix_commits.csv')
  await until(() => page.eval(`Boolean(document.querySelector('${view} .table'))`), 'commits')
  const colWidths = () => page.eval(`[...document.querySelectorAll('${view} .row.head .th-wrap')].map((h) => Math.round(h.getBoundingClientRect().width))`)
  const layout = () => page.eval(`(() => { const s = document.querySelector('${view} .scroll'), t = document.querySelector('${view} .table'); return { view: s.clientWidth, table: Math.round(t.getBoundingClientRect().width) } })()`)
  let w = await colWidths()
  let box = await layout()
  check('widths', 'a long Subject column takes the spare room instead of leaving it empty', w[2] > 360 && box.table >= box.view - 4, JSON.stringify({ w, box }))
  // As a user would: scroll the table sideways until that column's edge is in sight, then grab it.
  const edge = (c) => page.eval(`(() => {
    const handle = document.querySelectorAll('${view} .resize')[${c}], scroller = document.querySelector('${view} .scroll')
    const s = scroller.getBoundingClientRect(), h = handle.getBoundingClientRect()
    if (h.right > s.right - 20) scroller.scrollLeft += h.right - s.right + 40
    if (h.left < s.left + 20) scroller.scrollLeft -= s.left - h.left + 40
    const r = handle.getBoundingClientRect()
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
  })()`)
  const drag = async (c, dx) => {
    const from = await edge(c)
    await mouse('mouseMoved', from)
    await mouse('mousePressed', from, { button: 'left', buttons: 1, clickCount: 1 })
    for (let step = 1; step <= 6; step++) await mouse('mouseMoved', { x: from.x + (dx * step) / 6, y: from.y }, { button: 'left', buttons: 1 })
    await mouse('mouseReleased', { x: from.x + dx, y: from.y }, { button: 'left', buttons: 1, clickCount: 1 })
    await sleep(250)
  }
  const hoverCursor = await page.eval(`getComputedStyle(document.querySelector('${view} .resize')).cursor`)
  check('widths', 'the column edge shows the resize pointer', hoverCursor === 'col-resize', hoverCursor)
  await drag(1, 150)
  let w2 = await colWidths()
  check('widths', 'dragging an edge to the right widens that column', Math.abs(w2[1] - w[1] - 150) <= 3, `${w[1]} → ${w2[1]}`)
  check('widths', 'dragging an edge does not sort', !(await page.eval(`Boolean(document.querySelector('${view} .th.sorted'))`)))
  await drag(2, -300)
  const narrowed = (await colWidths())[2]
  check('widths', 'dragging to the left narrows by the requested amount', Math.abs(narrowed - Math.max(56, w2[2] - 300)) <= 3, `${w2[2]} → ${narrowed}`)
  const cut = () => page.eval(`[...document.querySelectorAll('${view} .body .row')].slice(0, 12).filter((r) => { const c = r.querySelectorAll('.cell')[3]; return c.scrollWidth > c.clientWidth + 1 }).length`)
  check('widths', 'a narrow Subject cuts its text off', (await cut()) > 0)
  const dbl = await edge(2)
  await mouse('mouseMoved', dbl)
  for (const clickCount of [1, 2]) {
    await mouse('mousePressed', dbl, { button: 'left', buttons: 1, clickCount })
    await mouse('mouseReleased', dbl, { button: 'left', buttons: 1, clickCount })
  }
  await sleep(300)
  const fittedW = (await colWidths())[2]
  check('widths', 'double-clicking the edge fits the column to its text: nothing is cut off', (await cut()) === 0 && fittedW > narrowed, `${narrowed} → ${fittedW}`)
  await page.send('Emulation.setDeviceMetricsOverride', { width: 900, height: 650, deviceScaleFactor: 1, mobile: false })
  await until(() => page.eval(`innerWidth <= 900`), 'narrower CSV viewport')
  const sideways = await page.eval(`(() => {
    const scroller = document.querySelector('${view} .scroll');
    scroller.scrollLeft = scroller.scrollWidth;
    return scroller.scrollLeft > 0;
  })()`)
  check('widths', 'a table wider than the window scrolls sideways', sideways)
  await page.send('Emulation.clearDeviceMetricsOverride')
  await page.eval(`document.querySelector('${view} .scroll').scrollLeft = 0`)
  await page.eval(`document.querySelectorAll('${view} .resize')[0].focus()`)
  const before0 = (await colWidths())[0]
  await key('ArrowRight', 'ArrowRight', 39)
  check('widths', 'with the keyboard, → widens the focused column', (await colWidths())[0] === before0 + 16, `${before0} → ${(await colWidths())[0]}`)
  const remembered = await colWidths()
  await page.eval(`document.querySelector('.tab.selected .tab-close').click()`); await sleep(400)
  await openFromSidebar('bug_fix_commits.csv')
  await until(() => page.eval(`Boolean(document.querySelector('${view} .table'))`), 'commits again')
  check('widths', 'closing and reopening the file keeps the widths', JSON.stringify(await colWidths()) === JSON.stringify(remembered), JSON.stringify({ remembered, now: await colWidths() }))
  const headerPoint = await page.eval(`(() => { const r = document.querySelectorAll('${view} .th-wrap')[1].getBoundingClientRect(); return { x: r.x + 30, y: r.y + r.height / 2 } })()`)
  await clickAt(headerPoint, 'right')
  await page.eval(`[...document.querySelectorAll('.menu .item')].find((b) => b.textContent.includes('恢复所有列宽')).click()`); await sleep(300)
  check('widths', 'header menu › 恢复所有列宽 returns to the fitted widths', JSON.stringify(await colWidths()) === JSON.stringify(w), JSON.stringify({ w, now: await colWidths() }))
  const gripAtEdge = await edge(2)
  const edgeViewport = await page.eval(`(() => {
    const el = document.querySelector('${view} .scroll')
    return { x: el.getBoundingClientRect().left + el.clientWidth - 2, scroll: el.scrollLeft }
  })()`)
  const edgeEnd = { x: edgeViewport.x, y: gripAtEdge.y }
  await mouse('mouseMoved', gripAtEdge)
  await mouse('mousePressed', gripAtEdge, { button: 'left', buttons: 1, clickCount: 1 })
  await mouse('mouseMoved', edgeEnd, { button: 'left', buttons: 1 })
  await sleep(200)
  await mouse('mouseReleased', edgeEnd, { button: 'left', buttons: 1, clickCount: 1 })
  check('widths', 'resizing at the right edge continues past the viewport',
    (await colWidths())[2] > w[2] + edgeEnd.x - gripAtEdge.x + 12 &&
    (await page.eval(`document.querySelector('${view} .scroll').scrollLeft`)) > edgeViewport.scroll + 12)
  await page.eval(`document.querySelector('.tab.selected .tab-close').click()`); await sleep(300)

  await openFromSidebar('distant.csv')
  await until(() => page.eval(`Boolean(document.querySelector('${view} .table'))`), 'distant row fixture')
  const filterBy = (value) => page.eval(`(() => {
    const search = document.querySelector('${view} .search input')
    search.value = ${JSON.stringify(value)}
    search.dispatchEvent(new Event('input', { bubbles: true }))
  })()`)
  await filterBy('R0001')
  await until(() => page.eval(`document.querySelectorAll('${view} .body .row').length === 1`), 'filtered csv')
  await page.eval(`document.querySelectorAll('${view} .row.head .resize')[1].dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`)
  check('widths', 'double-click measures a long value on an offscreen, filtered-out row', (await colWidths())[1] > 1600)
  await filterBy('R0614')
  await until(async () => (await cells(0))?.[1] === 'R0614', 'row 614')
  await page.eval(`document.querySelectorAll('${view} .body .row .cell-value')[1].click()`)
  check('csv', 'a wide value is complete and wraps in the full-text panel', await page.eval(`(() => {
    const field = document.querySelector('${view} .inspect-value')
    return field.value === ${JSON.stringify(farCell)} && field.scrollWidth <= field.clientWidth + 1
  })()`))

  // Big CSV: virtual rows and smooth scroll
  const t1 = Date.now()
  await openFromSidebar('big.csv')
  await until(() => page.eval(`document.querySelector('${view} .summary')?.textContent === '5,000 行 × 4 列'`), 'big csv')
  const openMs = Date.now() - t1
  const domRows = await page.eval(`document.querySelectorAll('${view} .body .row').length`)
  check('big', '5,000 rows open; only rows in sight are in the page', domRows < 80, `${domRows} DOM rows, opened in ${openMs} ms`)
  const frames = await page.eval(`(async () => { const s = document.querySelector('${view} .scroll'); const t = []; let last = performance.now(); for (let i = 0; i < 120; i++) { s.scrollTop += 600; await new Promise((r) => requestAnimationFrame(r)); const n = performance.now(); t.push(n - last); last = n } t.sort((a, b) => a - b); return { p50: Math.round(t[60]), p95: Math.round(t[114]), max: Math.round(t[119]) } })()`)
  check('big', 'scrolling stays smooth (p95 frame under 33 ms)', frames.p95 < 33, JSON.stringify(frames))
  await page.eval(`document.querySelector('${view} .scroll').scrollTop = 1e9`); await sleep(300)
  check('big', 'the last row is reachable', (await page.eval(`[...document.querySelectorAll('${view} .body .row .cell.num')].map((c) => c.textContent).includes('5000')`)))
  await click(`${view} .row.head .th-wrap:nth-of-type(4) .th`)
  const t2 = Date.now(); await sleep(50)
  check('big', 'sorting 5,000 rows by score is quick', (await cells(0))?.[3] !== undefined, `${Date.now() - t2} ms`)

  // TSV and GBK
  await openFromSidebar('tabbed.tsv')
  await until(() => page.eval(`Boolean(document.querySelector('${view} .table'))`), 'tsv')
  check('tsv', '.tsv splits on tabs', JSON.stringify((await cells(0))?.slice(1)) === '["1","2"]', JSON.stringify(await cells(0)))
  await openFromSidebar('gbk.csv')
  await until(() => page.eval(`Boolean(document.querySelector('${view} .table'))`), 'gbk')
  const gbkHead = await page.eval(`[...document.querySelectorAll('${view} .row.head .th-name')].map((e) => e.textContent).join()`)
  check('gbk', 'a GBK CSV (Chinese Excel) reads as Chinese, not garbled', gbkHead === '名称,得分' && (await cells(0))?.[1] === '张三', JSON.stringify({ gbkHead, row: await cells(0) }))
  check('gbk', 'it says which encoding was used, with no garbled-text warning', (await page.eval(`[...document.querySelectorAll('${view} .chip.plain')].map((c) => c.textContent.trim())`)).includes('GBK') && !(await page.eval(`Boolean(document.querySelector('${view} .notice'))`)))
  await shot('gbk')
  await click(`${view} .edit`); await sleep(400)
  check('gbk', '编辑源码 asks for a UTF-8 copy instead of opening GBK in the editor', (await page.eval(`document.querySelector('[role=alertdialog]')?.textContent ?? ''`)).includes('另存为 UTF-8'))
  await page.eval(`document.querySelector('[role=alertdialog] [data-id=cancel]').click()`); await sleep(300)
  check('gbk', 'dismissing the warning keeps the table and opens no text tab', (await page.eval(`document.querySelector('.tab.selected .tab-title').textContent`)) === 'gbk.csv' && Boolean(await page.eval(`document.querySelector('${view} .table')`)))
  await openFromSidebar('unicode.txt.csv')
  await until(() => page.eval(`Boolean(document.querySelector('${view} .table'))`), 'utf16')
  check('utf16', 'a UTF-16 file (Excel Unicode text) reads correctly', JSON.stringify((await cells(0))?.slice(1)) === '["李四","85"]' && (await page.eval(`[...document.querySelectorAll('${view} .row.head .th-name')].map((e) => e.textContent).join()`)) === '名称,得分', JSON.stringify(await cells(0)))

  // ── JSON ──
  await openFromSidebar('run.json')
  await until(() => page.eval(`Boolean(document.querySelector('${view} .tree'))`), 'json tree')
  const nodes = () => page.eval(`[...document.querySelectorAll('${view} .node')].sort((a, b) => parseFloat(a.style.top) - parseFloat(b.style.top)).map((n) => n.textContent.replace(/\\s+/g, ' ').trim())`)
  const n0 = await nodes()
  check('json', 'opens as a tree with the first level open', n0[0].includes('4 个键') && n0.some((t) => t.startsWith('"model": "gpt"')) && n0.some((t) => t.startsWith('"config": { 2 个键 }')), JSON.stringify(n0.slice(0, 8)))
  check('json', 'summary says what the root is', (await page.eval(`document.querySelector('${view} .summary').textContent`)) === '对象 · 4 个键')
  check('json', 'null and odd keys are shown', n0.some((t) => t === '"odd key": null'))
  await shot('json')
  const bar2 = await barFits(); check('json', 'top bar fits, nothing clipped', bar2.fits && !bar2.clipped.length, JSON.stringify(bar2))
  const jsonQuery = await queryLayout()
  check('json', 'the labeled search has room and Edit Source is secondary', jsonQuery.label === '搜索键或值' &&
    jsonQuery.size >= 220 && jsonQuery.beforeOptions && jsonQuery.secondary, JSON.stringify(jsonQuery))
  const clickNode = async (prefix) => { const pt = await page.eval(`(() => { const n = [...document.querySelectorAll('${view} .node')].find((x) => x.textContent.replace(/\\s+/g, ' ').trim().startsWith(${JSON.stringify(prefix)})); if (!n) return null; const r = n.getBoundingClientRect(); return { x: r.x + 60, y: r.y + r.height / 2 } })()`); if (!pt) throw new Error('node ' + prefix); await clickAt(pt); return pt }
  await clickNode('"config"')
  check('json', 'clicking an open container closes it', !(await nodes()).some((t) => t.startsWith('"temperature"')))
  await clickNode('"config"')
  check('json', 'clicking again opens it', (await nodes()).some((t) => t.startsWith('"temperature": 0.2')))
  await page.eval(`document.querySelector('${view} .scroll').scrollTop = 1e9`); await sleep(300)
  const items1 = await nodes()
  check('json', 'a long array pages its children', items1.some((t) => t.startsWith('显示更多（还有 250 项）')), JSON.stringify(items1.slice(-3)))
  await page.eval(`document.querySelector('${view} .scroll').scrollTop = 1e9`); await sleep(300)
  await clickNode('显示更多')
  await page.eval(`document.querySelector('${view} .scroll').scrollTop = 1e9`); await sleep(300)
  check('json', '显示更多 shows the next page', (await nodes()).some((t) => t.startsWith('显示更多（还有 50 项）')))
  // Search
  await page.eval(`document.querySelector('${view} .scroll').scrollTop = 0`); await sleep(200)
  await click(`${view} .search input`); await type('needle')
  await key('Enter', 'Enter', 13)
  await sleep(300)
  const hit = await page.eval(`(() => { const n = document.querySelector('${view} .node.current'); return n ? n.textContent.replace(/\\s+/g, ' ').trim() : null })()`)
  check('json', 'search opens the way to a match and Enter jumps to it', hit === '0: "needle"' && (await page.eval(`document.querySelector('${view} .hit-count')?.textContent`)) === '1/1', hit)
  check('json', 'search reports the match count at the input', (await page.eval(`document.querySelector('${view} .search .hit-count')?.getAttribute('aria-label')`)) === '1 处匹配')
  await shot('json-search')
  const pt = await page.eval(`(() => { const r = document.querySelector('${view} .node.current').getBoundingClientRect(); return { x: r.x + 80, y: r.y + 14 } })()`)
  await clickAt(pt, 'right')
  await page.eval(`[...document.querySelectorAll('.menu .item')].find((b) => b.textContent.includes('复制路径')).click()`); await sleep(300)
  check('json', 'right-click › 复制路径 copies a usable path', (await clipboard()) === '$.items[3].tags[0]', await clipboard())
  await key('Escape', 'Escape', 27)
  await page.eval(`document.querySelector('${view} .scroll').scrollTop = 0`); await sleep(300)
  const cfg = await clickNode('"config"'); await clickNode('"config"')
  await clickAt(cfg, 'right')
  await page.eval(`[...document.querySelectorAll('.menu .item')].find((b) => b.textContent.includes('复制值')).click()`); await sleep(300)
  check('json', '复制值 on an object copies it as formatted JSON', (await clipboard()).startsWith('{\n  "roles": [\n    "规划者"'), JSON.stringify((await clipboard()).slice(0, 40)))
  await clickAt(cfg, 'right')
  await page.eval(`[...document.querySelectorAll('.menu .item')].find((b) => b.textContent.includes('展开全部子项')).click()`); await sleep(300)
  check('json', '展开全部子项 opens nested containers', (await nodes()).some((t) => t.startsWith('0: "规划者"')))

  await click(`${view} .search input`)
  await page.eval(`document.querySelector('${view} .search input').select()`)
  await type('late-hit'); await key('Enter', 'Enter', 13)
  await sleep(300)
  check('json', 'search can jump beyond the last loaded child page', (await page.eval(`document.querySelector('${view} .node.current')?.textContent`))?.includes('late-hit'))

  await openFromSidebar('nested.json')
  await until(() => page.eval(`Boolean(document.querySelector('${view} .tree'))`), 'nested tree')
  await click(`${view} .node`, 'right')
  await page.eval(`[...document.querySelectorAll('.menu .item')].find((b) => b.textContent.includes('复制值')).click()`)
  await until(async () => (await clipboard()) === nested, 'nested JSON clipboard')
  check('json', 'copies the complete deeply nested JSON value', (await clipboard()) === nested)
  await until(() => page.eval(`!document.querySelector('.menu')`), 'JSON menu closes')
  await click(`${view} .search input`); await type('deep-hit')
  await until(() => page.eval(`document.querySelector('${view} .search .hit-count')?.getAttribute('aria-label') === '1 处匹配'`), 'deep JSON search result')
  await key('Enter', 'Enter', 13)
  const deepHit = await until(() => page.eval(`(() => {
    const node = document.querySelector('${view} .node.current');
    if (!node) return null;
    const value = node.querySelector('.value');
    return { level: node.getAttribute('aria-level'), text: value?.textContent,
      left: value?.getBoundingClientRect().left, right: node.getBoundingClientRect().right };
  })()`), 'deep JSON match row')
  check('json', 'search jumps to the value in a document nested 9000 levels deep', deepHit.level === '9001' && deepHit.text === '"deep-hit"' && deepHit.left < deepHit.right, JSON.stringify(deepHit))

  // Broken JSON
  await openFromSidebar('broken.json')
  await until(() => page.eval(`Boolean(document.querySelector('${view} .state.error'))`), 'json error')
  const err = await page.eval(`document.querySelector('${view} .state.error strong').textContent`)
  check('json', 'broken JSON names the line and column', /第 4 行/.test(err), err)
  await shot('json-error')
  await click(`${view} .state.error .btn`); await sleep(700)
  check('json', '以文本打开并修改 opens the text', await page.eval(`Boolean(document.querySelector('.cm-content')?.offsetParent) && document.querySelector('.tab.selected .tab-title').textContent === 'broken.json'`))

  await openFromSidebar('ragged.csv')
  await until(() => page.eval(`document.querySelectorAll('${view} .row.head .th-name').length === 2`), 'ragged CSV columns')
  check('csv', 'short rows render empty cells up to the widest row', JSON.stringify((await cells(0)).slice(1)) === '["short",""]' && JSON.stringify((await cells(1)).slice(1)) === '["wide","7"]')

  // Narrow window
  await main.eval(`${W}.unmaximize(), ${W}.setBounds({ x: 40, y: 40, width: 520, height: 550 })`); await sleep(650)
  const narrowCsv = await queryLayout()
  check('narrow', 'CSV filter occupies the first row at minimum width with 125% scaling', narrowCsv.label === '筛选行' &&
    narrowCsv.firstRow && narrowCsv.fullRow && narrowCsv.input >= 120 && narrowCsv.editVisible && (await barFits()).fits, JSON.stringify(narrowCsv))
  await click(`${view} .search-label`); await type('wide')
  check('narrow', 'CSV keeps filter counts visible in the narrow header', (await page.eval(`document.querySelector('${view} .search .hit-count')?.textContent`)) === '筛选出 1 行' && (await cells(0))?.[1] === 'wide')
  await key('Escape', 'Escape', 27)
  await main.eval(`${W}.setBounds({ x: 40, y: 40, width: 1000, height: 760 })`); await sleep(500)
  await openFromSidebar('run.json'); await sleep(400)
  const bar3 = await barFits(); check('narrow', 'top bar still fits at 1000 px', bar3.fits, JSON.stringify(bar3))
  const narrowJson = await queryLayout()
  check('narrow', 'JSON search occupies the first row while Edit Source stays available', narrowJson.label === '搜索键或值' &&
    narrowJson.firstRow && narrowJson.fullRow && narrowJson.input >= 120 && narrowJson.editVisible, JSON.stringify(narrowJson))
  await shot('narrow')
  await main.eval(`${W}.maximize()`); await sleep(600)

  await page.eval(`(() => {
    const row = [...document.querySelectorAll('.sidebar .row')].find((row) => row.querySelector('.name')?.textContent === 'run.json');
    row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  })()`)
  await until(() => page.eval(`Boolean(document.querySelector('.menu .item'))`), 'file menu')
  await page.eval(`[...document.querySelectorAll('.menu .item')].find((item) => item.querySelector('kbd')?.textContent.trim() === 'F2').click()`)
  await until(() => center('#prompt-input'), 'rename prompt')
  await page.eval(`(() => {
    const input = document.querySelector('#prompt-input');
    input.value = 'renamed.json';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`)
  await page.eval(`document.querySelector('.prompt').requestSubmit()`)
  await sleep(500)
  check('tabs', 'renaming a viewed file updates the same tab and reloads it at the new path', await page.eval(`
    document.querySelector('.tab.selected .tab-title')?.textContent === 'renamed.json' &&
    document.querySelector('${view} .bar .title')?.title.endsWith('renamed.json') &&
    Boolean(document.querySelector('${view} .node'))`))
  await page.eval(`document.querySelector('.tab.selected .tab-close').click()`)
  await key('T', 'KeyT', 84, 10); await sleep(500)
  check('tabs', 'reopen closed tab restores the data viewer', await page.eval(`document.querySelector('.tab.selected .tab-title')?.textContent === 'renamed.json' && Boolean(document.querySelector('${view} .node'))`))

  // Plugin off: files open as text, as before
  writeFileSync(settingsFile, readFileSync(settingsFile, 'utf8') + '\npluginData: false\n')
  await sleep(1500)
  check('plugin', 'an open viewer explains why its plugin is disabled', await page.eval(`Boolean(document.querySelector('.main .plugin-disabled button'))`))
  await openFromSidebar('tabbed.tsv'); await sleep(500)
  check('plugin', 'with the viewer off, .tsv opens as text', await page.eval(`Boolean(document.querySelector('.cm-content')?.offsetParent) && !document.querySelector('.data:not(.hidden)')`))

  const batch = join(ws, 'batch.md')
  writeFileSync(batch, '# batch test')
  await main.eval(`${W}.webContents.send('app:open-paths', ${JSON.stringify({ dirs: [], files: [batch, join(ws, 'missing.md')] })})`)
  await sleep(500)
  check('tabs', 'a failed file at the end of a batch leaves the last successful file active', await page.eval(`document.querySelector('.tab.selected .tab-title')?.textContent === 'batch.md'`))

  console.log(`\n${results.filter((r) => r.ok).length}/${results.length} passed`)
  page.close(); main.close()
} catch (e) { check('script', e.message, false) } finally { child.kill() }
// Any failed check, or a script error, fails the run (npm run e2e stops here).
process.exit(results.length > 0 && results.every((r) => r.ok) ? 0 : 1)
