// End-to-end check of a crowded tab strip in the real Electron app: tabs
// keep their width, arrows and a hover scrollbar appear, the wheel scrolls, and the
// all-tabs menu jumps to any tab. Throwaway config, cache and files.
// Usage (after `npm run build`): node scripts/e2e-tabs.mjs
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { parse } from 'yaml'

const PORT = 9343
const COUNT = 16
const root = join(tmpdir(), 'xxpang-e2e', 'tabs')
rmSync(root, { recursive: true, force: true })
const configDir = join(root, 'config')
const cacheDir = join(root, 'cache')
const files = join(root, 'files')
const exportsDir = join(root, 'exports')
for (const dir of [configDir, cacheDir, files, exportsDir]) mkdirSync(dir, { recursive: true })
const paths = Array.from({ length: COUNT }, (_, i) => join(files,
  i === 0 ? '第1章.md' : i === 1 ? '第2章.csv' : `第${i + 1}章 一个相当长的文件名用来占满标签栏.md`))
for (const [i, p] of paths.entries()) writeFileSync(p, i === 1 ? 'name,value\nsample,2\n' : `# 第${i + 1}章\n`)
writeFileSync(join(configDir, 'settings.yaml'), 'appearance: light\nlightTheme: retroma-light\ndefaultMode: reading\nautoSave: true\nautoSaveDelayMs: 2500\nuiScale: 1\n')
writeFileSync(
  join(configDir, 'sessions.yaml'),
  `workspace: null\nopenFiles:\n${paths.map((p) => `  - ${JSON.stringify(p)}`).join('\n')}\nactiveFile: ${JSON.stringify(paths[0])}\nsidebarVisible: false\n`
)

const electron = spawn(process.execPath, [join(process.cwd(), 'node_modules/electron/cli.js'), process.cwd(), `--remote-debugging-port=${PORT}`], {
  env: {
    ...process.env,
    XXPANG_SMOKE_SCREENSHOT: join(root, 'shot.png'),
    XXPANG_CONFIG_DIR: configDir,
    XXPANG_CACHE_DIR: cacheDir,
    XXPANG_SMOKE_EXPORT_DIR: exportsDir,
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
async function mouse(type, x, y, extra = {}) {
  await send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' || type === 'mouseWheel' ? 'none' : 'left', clickCount: 1, ...extra })
}
async function click(point, settle = 450) {
  await mouse('mouseMoved', point.x, point.y)
  await mouse('mousePressed', point.x, point.y, { buttons: 1 })
  await mouse('mouseReleased', point.x, point.y)
  await sleep(settle)
}
const rectOf = (selector) =>
  evaluate(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })()`)
const scrollLeft = () => evaluate(`document.querySelector('.tabs').scrollLeft`)
const disabled = (label) => evaluate(`document.querySelector('button[aria-label="${label}"]')?.disabled ?? null`)

const results = []
function check(name, ok, detail = '') {
  results.push(ok)
  console.log(`${ok ? 'PASS' : 'FAIL'}  [tabs] ${name}${detail ? '  — ' + detail : ''}`)
}

try {
  await connect()
  await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 800, deviceScaleFactor: 1, mobile: false })
  for (let i = 0; i < 40 && (await evaluate(`document.querySelectorAll('.tab').length`)) < COUNT; i++) await sleep(250)
  await sleep(500)
  check(`${COUNT} tabs open`, (await evaluate(`document.querySelectorAll('.tab').length`)) === COUNT)

  const tabAlignment = await evaluate(`(() => {
    const center = (selector) => {
      const rect = document.querySelector(selector).getBoundingClientRect()
      return rect.top + rect.height / 2
    }
    return center('.tab.selected') - center('.toolbar .more')
  })()`)
  check('overflowing tabs and toolbar buttons share a vertical center', Math.abs(tabAlignment) <= 1, String(tabAlignment))

  const widths = await evaluate(`[...document.querySelectorAll('.tab')].map((t) => Math.round(t.getBoundingClientRect().width))`)
  check('selected and background tabs are all exactly 180 CSS px wide', widths.every((width) => width === 180), JSON.stringify(widths.slice(0, 4)))
  const modes = await evaluate(`[...document.querySelectorAll('.modes [role="radio"]')].map((button) => button.textContent.trim())`)
  check('wide toolbar shows all three mode labels', modes.join() === '编辑,阅读,源码', JSON.stringify(modes))

  check('arrows appear when tabs overflow', Boolean(await rectOf('button[aria-label="向左滚动标签页"]')) && Boolean(await rectOf('button[aria-label="向右滚动标签页"]')))
  check('at the start only the right arrow is active', (await disabled('向左滚动标签页')) === true && (await disabled('向右滚动标签页')) === false)
  const wheelDispatch = await evaluate(`(() => {
    const strip = document.querySelector('.tabs')
    function dispatch(fields) {
      const e = new WheelEvent('wheel', { bubbles: false, cancelable: true, deltaY: 2, deltaMode: 1, ...fields })
      strip.dispatchEvent(e)
      return [strip.scrollLeft, e.defaultPrevented]
    }
    const native = dispatch({ ctrlKey: true }), line = dispatch({}), page = dispatch({ deltaMode: 2 }), horizontal = dispatch({ deltaX: 5 })
    strip.scrollLeft = strip.scrollWidth
    const end = dispatch({})
    strip.scrollLeft = 0
    return { native, line, page, horizontal, end }
  })()`)
  check('line/page wheels scroll once; zoom, horizontal gestures and the strip end are not intercepted',
    wheelDispatch.native[0] === 0 && !wheelDispatch.native[1] && wheelDispatch.line[0] === 32 &&
    wheelDispatch.line[1] && wheelDispatch.page[0] > 32 && wheelDispatch.page[1] && !wheelDispatch.horizontal[1] &&
    !wheelDispatch.end[1], JSON.stringify(wheelDispatch))
  const allButton = await evaluate(`document.querySelector('button.all-tabs')?.textContent.trim() ?? null`)
  check('all-tabs button shows how many are hidden', /\d+/.test(allButton ?? '') && Number(allButton.match(/\d+/)[0]) > 0, JSON.stringify(allButton))

  await evaluate(`document.querySelector('.tab.selected .tab-main').focus()`)
  for (const [key, index] of [['End', COUNT - 1], ['Home', 0]]) {
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key })
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key })
    await sleep(90)
    const anchored = await evaluate(`(() => {
      const strip = document.querySelector('.tabs'), sel = strip.querySelector('.tab.selected')
      const box = strip.getBoundingClientRect(), tab = sel.getBoundingClientRect()
      return document.activeElement === sel.querySelector('.tab-main') &&
        [...strip.children].indexOf(sel) === ${index} && tab.left >= box.left - 1 && tab.right <= box.right + 1
    })()`)
    check(key + ' moves focus and fully reveals the selected tab inside the strip', anchored)
  }

  await evaluate(`document.querySelector('.tabs').scrollLeft = 222`)
  await sleep(100)
  const partial = await evaluate(`(() => {
    const strip = document.querySelector('.tabs')
    const tab = strip.querySelectorAll('.tab')[1].getBoundingClientRect()
    const start = strip.getBoundingClientRect().left
    return { clipped: tab.left < start && tab.right > start + 40, scroll: strip.scrollLeft,
      point: { x: start + 40, y: tab.top + tab.height / 2 } }
  })()`)
  await click(partial.point, 100)
  check('clicking a partly visible background tab keeps the current scroll position',
    partial.clipped && Math.abs((await scrollLeft()) - partial.scroll) <= 1 &&
    await evaluate(`document.querySelector('.tab.selected .tab-title')?.textContent === '第2章.csv'`), JSON.stringify(partial))
  await evaluate(`document.querySelector('.tab-main').click()`)
  await sleep(100)

  await click(await rectOf('button[aria-label="向右滚动标签页"]'))
  const afterArrow = await scrollLeft()
  check('right arrow scrolls the strip', afterArrow > 100, String(afterArrow))
  check('then the left arrow becomes active', (await disabled('向左滚动标签页')) === false)

  const strip = await rectOf('.tabs')
  await mouse('mouseWheel', strip.x, strip.y, { deltaX: 0, deltaY: 300 })
  await sleep(300)
  check('mouse wheel scrolls the strip', (await scrollLeft()) > afterArrow, `${afterArrow} → ${await scrollLeft()}`)

  await mouse('mouseMoved', strip.x, strip.y)
  await sleep(200)
  // Colored, and taller than its clear border (the global 3px border once left a 4px bar empty).
  const thumb = await evaluate(`(() => { const t = document.querySelector('.tabs'); const bar = getComputedStyle(t, '::-webkit-scrollbar'); const th = getComputedStyle(t, '::-webkit-scrollbar-thumb'); return { color: th.backgroundColor, inner: parseFloat(bar.height) - 2 * parseFloat(th.borderTopWidth) } })()`)
  check('the strip shows a scrollbar while tabs overflow', !['', 'transparent', 'rgba(0, 0, 0, 0)'].includes(thumb.color) && thumb.inner >= 3, JSON.stringify(thumb))
  const shot = await send('Page.captureScreenshot', { format: 'png', clip: { x: 40, y: 0, width: 700, height: 50, scale: 2 } })
  writeFileSync(join(root, 'strip.png'), Buffer.from(shot.data, 'base64'))

  // All tabs: scroll to the end, then jump back to the first.
  await click(await rectOf('button.all-tabs'))
  const items = await evaluate(`[...document.querySelectorAll('.tabs-menu [role="menuitemradio"]')].map((b) => b.textContent.trim())`)
  check(`all-tabs menu lists all ${COUNT} tabs`, items.length === COUNT, String(items.length))
  const menu = await evaluate(`(() => {
    const menu = document.querySelector('.tabs-menu')
    return {
      actions: [...menu.querySelectorAll('[role="menuitem"] .item-label')].map((label) => label.textContent),
      separators: menu.querySelectorAll('[role="separator"]').length,
      icons: menu.querySelectorAll('button > svg').length,
      checked: menu.querySelectorAll('[aria-checked="true"] .check').length
    }
  })()`)
  check('tab dropdown groups its actions above rows with icons and one check mark',
    menu.actions.join() === `堆叠标签页,收藏当前 ${COUNT} 个标签页,全部关闭` &&
    menu.separators === 2 && menu.icons === COUNT + 3 && menu.checked === 1, JSON.stringify(menu))
  const menuClip = await evaluate(`(() => {
    const { x, y, width, height } = document.querySelector('.tabs-menu').getBoundingClientRect()
    return { x: x - 4, y: y - 4, width: width + 8, height: height + 8, scale: 1 }
  })()`)
  const menuShot = await send('Page.captureScreenshot', { format: 'png', clip: menuClip })
  writeFileSync(join(root, 'tabs-menu.png'), Buffer.from(menuShot.data, 'base64'))
  await click(await rectOf('.tabs-menu [role="menuitem"]:first-child'))
  check('stacking shows only the current tab and keeps the document mode buttons',
    await evaluate(`[...document.querySelectorAll('.tab')].filter((tab) => tab.offsetParent).length === 1 && Boolean(document.querySelector('.modes [role="radio"]')?.offsetParent)`))
  await click(await rectOf('.tab.selected .tab-main'))
  await click(await rectOf('.tabs-menu [role="menuitem"]:first-child'))
  check('expanding restores the tabs and the overflow dropdown', Boolean(await rectOf('button.all-tabs')))
  await click(await rectOf('button.all-tabs'))
  await click(await rectOf('.tabs-menu [role="menuitem"]:nth-child(2)'), 750)
  const favorites = parse(readFileSync(join(configDir, 'sessions.yaml'), 'utf8')).starredFiles
  check('collecting tabs writes their paths to the existing favorites',
    favorites.length === COUNT && paths.every((path) => favorites.includes(path)))
  await click(await rectOf('button.all-tabs'))
  const last = await evaluate(`(() => { const b = [...document.querySelectorAll('.menu button')].at(-1); const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })()`)
  await click(last)
  const visible = await evaluate(`(() => { const s = document.querySelector('.tabs').getBoundingClientRect(); const t = document.querySelector('.tab.selected').getBoundingClientRect(); return t.left >= s.left - 1 && t.right <= s.right + 1 })()`)
  check('picking a hidden tab activates it and scrolls it into view', visible && (await evaluate(`document.querySelector('.tab.selected .tab-title').textContent`)).startsWith(`第${COUNT}章`))
  check('at the end only the left arrow is active', (await disabled('向右滚动标签页')) === true && (await disabled('向左滚动标签页')) === false)

  const close = await evaluate(`(() => {
    const tab = document.querySelector('.tab.selected')
    const button = tab.querySelector('.tab-close')
    const box = button.getBoundingClientRect()
    const icon = button.querySelector('svg').getBoundingClientRect()
    const main = tab.querySelector('.tab-main')
    const name = main.getBoundingClientRect()
    const titleEdge = name.right - parseFloat(getComputedStyle(main).paddingRight)
    return {
      width: box.width, height: box.height, icon: [icon.width, icon.height],
      reserved: tab.getBoundingClientRect().right - titleEdge - 4,
      edge: { x: box.right - 22, y: box.top + box.height / 2 - 10 }
    }
  })()`)
  check('tab close has a 24px hit area with the original 12px icon', close.width === 24 &&
    close.height === 24 && close.icon.every((n) => n === 12), JSON.stringify(close))
  check('tab close still reserves only 24px beside the file name', Math.abs(close.reserved - 24) <= 1, JSON.stringify(close))
  await click(close.edge)
  check('clicking the new upper-left area closes only the selected tab', (await evaluate(`document.querySelectorAll('.tab').length`)) === COUNT - 1 &&
    !(await evaluate(`[...document.querySelectorAll('.tab-title')].some((title) => title.textContent.startsWith('第${COUNT}章'))`)))

  // Leave three tabs, then switch repeatedly at the same pointer coordinates.
  await evaluate(`document.querySelectorAll('.tab')[2].querySelector('.tab-main').click()`)
  await sleep(300)
  await evaluate(`document.querySelector('.tab.selected').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 80, clientY: 40 }))`)
  await evaluate(`[...document.querySelectorAll('.menu .item')].find((b) => b.querySelector('.item-label').textContent === '关闭右侧标签页').click()`)
  await send('Emulation.setDeviceMetricsOverride', { width: 1500, height: 800, deviceScaleFactor: 1, mobile: false })
  await sleep(800)
  const few = await evaluate(`(() => {
    const strip = document.querySelector('.tabs')
    return { width: strip.clientWidth, content: strip.scrollWidth }
  })()`)
  const hasOverflow = few.content > few.width + 1
  check('three tabs fit at 1500px without scroll controls taking their space', !hasOverflow, JSON.stringify(few))
  check('scroll controls match the available space', Boolean(await rectOf('button[aria-label="向右滚动标签页"]')) === hasOverflow &&
    Boolean(await rectOf('button.all-tabs')) === hasOverflow, JSON.stringify(few))
  const tabLayout = () => evaluate(`[...document.querySelectorAll('.tab')].map((tab) => {
    const { left, right, top, height, width } = tab.getBoundingClientRect()
    return { left, right, top, height, width, selected: tab.classList.contains('selected'),
      close: !!tab.querySelector('.tab-close')?.offsetParent }
  })`)
  const beforeSwitching = await tabLayout()
  check('a small working set gives the long title room instead of sizing every tab equally',
    beforeSwitching[2].width > beforeSwitching[0].width + 25 && beforeSwitching[2].width <= 312 &&
    beforeSwitching.every(item => item.width >= 92), JSON.stringify(beforeSwitching.map(x => x.width)))
  check('the space between tabs and tools is a real window-drag target, not a dead button', await evaluate(`(() => {
    const gap = document.querySelector('.drag-space'), tab = document.querySelector('.tab.selected')
    return gap.clientWidth >= 24 && getComputedStyle(gap).webkitAppRegion === 'drag' && getComputedStyle(tab).webkitAppRegion === 'no-drag'
  })()`))
  const clicks = []
  for (const index of [1, 2, 1, 2, 1, 2, 1, 2]) {
    const tab = beforeSwitching[index]
    await click({ x: tab.right - 10, y: tab.top + tab.height / 2 }, 45)
    const after = await tabLayout()
    clicks.push({
      count: after.length,
      selected: after.findIndex((item) => item.selected),
      stable: after.length === beforeSwitching.length && after.every((item, i) => Math.abs(item.left - beforeSwitching[i].left) <= 1 && Math.abs(item.width - beforeSwitching[i].width) <= 1),
      closeOnlyOnSelected: after.every((item) => item.close === item.selected)
    })
  }
  check('eight rapid clicks beside the right edge switch between adjacent CSV and Markdown tabs without closing or shifting them',
    clicks.every((result, i) => result.count === 3 && result.selected === 1 + i % 2 && result.stable && result.closeOnlyOnSelected), JSON.stringify(clicks))

  await send('Emulation.setDeviceMetricsOverride', { width: 416, height: 540, deviceScaleFactor: 1, mobile: false })
  await sleep(500)
  const compact = await evaluate(`(() => {
    const toolbar = document.querySelector('.toolbar')
    const name = toolbar.querySelector('.tab.selected .tab-title')
    const mode = toolbar.querySelector('[aria-label="文档模式：阅读模式"]')
    const more = toolbar.querySelector('[aria-label="更多"]')
    const right = toolbar.getBoundingClientRect().right - parseFloat(getComputedStyle(toolbar).paddingRight)
    const shown = [...toolbar.querySelectorAll('.tool')].filter((button) => button.offsetParent)
    return {
      titles: [...toolbar.querySelectorAll('.tab-title')].filter((title) => title.offsetParent).length,
      file: name.textContent,
      titleWidth: name.clientWidth,
      mode: mode?.textContent.trim(),
      tools: shown.length,
      fits: Boolean(mode && name.getBoundingClientRect().right < mode.getBoundingClientRect().left &&
        mode.getBoundingClientRect().right < more.getBoundingClientRect().left && more.getBoundingClientRect().right <= right + 1)
    }
  })()`)
  check('compact toolbar gives the current title space alongside the current mode and More', compact.titles === 1 &&
    compact.file === basename(paths[2]) && compact.titleWidth >= 96 && compact.mode === '阅读' && compact.tools === 2 && compact.fits, JSON.stringify(compact))
  const compactMode = await rectOf('button[aria-label="文档模式：阅读模式"]')
  if (compactMode) {
    await click(compactMode)
    const choices = await evaluate(`[...document.querySelectorAll('.menu [role="menuitemradio"]')].map((b) => b.querySelector('.item-label').textContent + '=' + b.getAttribute('aria-checked'))`)
    check('the mode menu shows all three choices and marks the current one', choices.join() === '编辑模式=false,阅读模式=true,源码模式=false', JSON.stringify(choices))
    await click(await rectOf('.menu [role="menuitemradio"]:last-child'))
    check('the compact control updates after switching to source', await evaluate(`document.querySelector('[aria-label="文档模式：源码模式"]')?.textContent.trim() === '源码'`))
    await click(await rectOf('.tab.selected .tab-main'))
    const choicesOfTabs = await evaluate(`[...document.querySelectorAll('.tabs-menu [role="menuitemradio"] .item-label')].map((label) => label.textContent)`)
    check('the current file name opens the full list of tabs', choicesOfTabs.length === 3 && choicesOfTabs[2].includes(basename(paths[2])), JSON.stringify(choicesOfTabs))
    await click(await rectOf('.tabs-menu [role="menuitemradio"]'))
    check('picking a different file updates both its title and mode', await evaluate(`document.querySelector('.tab.selected .tab-title').textContent === ${JSON.stringify(basename(paths[0]))} && !!document.querySelector('[aria-label="文档模式：阅读模式"]')`))
    await click(await rectOf('.toolbar .more'))
    const moreItems = await evaluate(`[...document.querySelectorAll('.menu .item-label')].map((label) => label.textContent)`)
    check('More keeps the compact toolbar actions available', ['关闭当前标签页', '格式与插入…', '设置…'].every((label) => moreItems.includes(label)), JSON.stringify(moreItems))
  }
  await send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 800, deviceScaleFactor: 1, mobile: false })
  await sleep(500)
  check('widening restores the tab strip and labeled mode group', await evaluate(`[...document.querySelectorAll('.tab')].filter((tab) => tab.offsetParent).length === 3 && !!document.querySelector('.modes [role="radio"]')?.offsetParent`))

  await evaluate(`document.querySelector('.tab-main').click()`)
  await evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', ctrlKey: true, shiftKey: true, cancelable: true }))`)
  await sleep(250)
  const sheet = 'dialog[aria-labelledby="export-title"] form'
  const chooseFormat = (format) => evaluate(`document.querySelector('${sheet} input[name="export-format"][value="${format}"]').click()`)
  check('export dialog opens on the first tab', Boolean(await rectOf(sheet)))
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 460, deviceScaleFactor: 1, mobile: false })
  check('export settings scroll in a short window while the footer stays visible', await evaluate(`(() => {
    const form = document.querySelector('${sheet}')
    const body = form.querySelector('.sheet-body')
    return body.scrollHeight > body.clientHeight && body.scrollWidth <= body.clientWidth &&
      form.querySelector('footer').getBoundingClientRect().bottom <= innerHeight
  })()`))
  await send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 800, deviceScaleFactor: 1, mobile: false })
  await evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', ctrlKey: true, cancelable: true }))`)
  check('the background tab changed', (await evaluate(`document.querySelector('.tab.selected .tab-title').textContent`)).startsWith('第2章'))
  check('the export still names the original document', await evaluate(`document.querySelector('${sheet} .document-name').textContent === '第1章.md'`))
  await chooseFormat('html')
  await evaluate(`(() => {
    const form = document.querySelector('${sheet}')
    form.requestSubmit()
    form.querySelector('input[name="export-format"][value="png"]').click()
  })()`)
  const output = join(exportsDir, basename(paths[0], '.md') + '.html')
  const other = join(exportsDir, basename(paths[1], '.md') + '.html')
  for (let i = 0; i < 30 && !existsSync(output) && !existsSync(other); i++) await sleep(100)
  check('export keeps its original document and file format after UI changes', existsSync(output) && readFileSync(output, 'utf8').includes('<h1>第1章</h1>') && !existsSync(other))

  await evaluate(`document.querySelector('.tab-main').click()`)
  await evaluate(`(() => {
    const view = window.__xxpangView
    view.dispatch({ changes: { from: view.state.doc.length, insert: '\\n本地草稿\\n' } })
  })()`)
  const original = '# 第1章\n'
  writeFileSync(paths[0], '# 外部修改\n')
  for (let i = 0; i < 20 && !(await evaluate(`Boolean(document.querySelector('.tab.selected .tab-title.warn'))`)); i++) await sleep(100)
  check('external edits pause autosave while a local draft is dirty', Boolean(await evaluate(`document.querySelector('.tab.selected .tab-title.warn')?.textContent`)))
  writeFileSync(paths[0], original)
  for (let i = 0; i < 45 && !readFileSync(paths[0], 'utf8').includes('本地草稿'); i++) await sleep(100)
  check('restoring the original disk content clears the conflict and resumes autosave', readFileSync(paths[0], 'utf8') === original + '\n本地草稿\n' &&
    !(await evaluate(`Boolean(document.querySelector('.tab.selected .tab-title.warn'))`)))

  const exportAs = async (format) => {
    await evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', ctrlKey: true, shiftKey: true, cancelable: true }))`)
    await sleep(250)
    await chooseFormat(format)
    await evaluate(`document.querySelector('${sheet}').requestSubmit()`)
  }
  const pdf = join(exportsDir, basename(paths[0], '.md') + '.pdf')
  await exportAs('pdf')
  for (let i = 0; i < 40 && !existsSync(pdf); i++) await sleep(100)
  check('PDF export writes a PDF file', existsSync(pdf) && readFileSync(pdf).subarray(0, 5).toString() === '%PDF-')

  const docx = join(exportsDir, basename(paths[0], '.md') + '.docx')
  await exportAs('docx')
  for (let i = 0; i < 40 && !existsSync(docx); i++) await sleep(100)
  check('Word export writes a DOCX file', existsSync(docx) && readFileSync(docx).subarray(0, 2).toString() === 'PK')

  const png = join(exportsDir, basename(paths[0], '.md') + '.png')
  await exportAs('png')
  for (let i = 0; i < 40 && !existsSync(png); i++) await sleep(100)
  check('PNG export writes an image file', existsSync(png) && readFileSync(png).subarray(0, 8).toString('hex') === '89504e470d0a1a0a')
  rmSync(png, { force: true })

  await evaluate(`(() => {
    const view = window.__xxpangView
    view.dispatch({ changes: { from: view.state.doc.length, insert: '\\n'.repeat(2) + '一段很长的文档。\\n\\n'.repeat(1000) } })
  })()`)
  await exportAs('png')
  let pngTooTall = false
  for (let i = 0; i < 50 && !pngTooTall && !existsSync(png); i++) {
    await sleep(100)
    pngTooTall = await evaluate(`document.body.textContent.includes('PNG 高度超过单张图片的上限')`)
  }
  check('oversized PNG reports an error instead of saving an incomplete image', pngTooTall && !existsSync(png))

  await evaluate(`document.querySelectorAll('.tab')[2].dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 80, clientY: 40 }))`)
  await evaluate(`[...document.querySelectorAll('.menu .item')].find((b) => b.querySelector('.item-label').textContent === '关闭').click()`)
  await sleep(400)
  check('closing a background tab from its menu removes overflow once the remaining tabs fit',
    (await tabLayout()).length === 2 && !(await rectOf('button.all-tabs')))

  await send('Emulation.setDeviceMetricsOverride', { width: 416, height: 540, deviceScaleFactor: 1, mobile: false })
  await sleep(450)
  await evaluate(`document.querySelector('.tab.selected .tab-main').click()`)
  await sleep(150)
  await evaluate(`document.querySelector('.tabs-menu .item.danger').click()`)
  await sleep(250)
  const unsaved = await evaluate(`Boolean(document.querySelector('[role="alertdialog"] button[data-id="discard"]'))`)
  check('Close all asks what to do with the unsaved document', unsaved)
  if (unsaved) await evaluate(`document.querySelector('[role="alertdialog"] button[data-id="discard"]').click()`)
  await sleep(250)
  check('Close all closes the remaining documents', (await tabLayout()).length === 0)

} catch (error) {
  check('script', false, String(error))
} finally {
  electron.kill()
  ws?.close()
  process.exit(results.every(Boolean) ? 0 : 1)
}
