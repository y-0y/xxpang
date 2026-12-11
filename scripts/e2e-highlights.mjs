// End-to-end check of highlights in tables and on formulas in the real
// Electron app, with trusted mouse and keyboard input (Chrome DevTools
// Protocol): highlights display inside table cells and around formulas;
// selecting text in a rendered cell (reading mode) or in a cell's edit box
// (edit mode) opens the color bar, and the bar and Ctrl+Shift+H both work; a
// selected formula can be highlighted; a display-formula block is never
// broken by highlighting. Throwaway config, cache and file.
// Usage (after `npm run build`): node scripts/e2e-highlights.mjs
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const DOC = [
  '# 高亮',
  '',
  '| 项 | 值 |',
  '| --- | --- |',
  '| ==黄色== | <mark class="green">绿色</mark> |',
  '| 进程数 | 阿姆达尔定律 |',
  '| 问题 | 给定相同 $\\beta$，Gurobi 与第三章算法 |',
  '',
  '行内公式 ==$E=mc^2$== 结束',
  '',
  '另一个公式 $a+b$ 结束',
  '',
  '$$',
  'x+y',
  '$$',
  ''
].join('\n')

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const results = []
function check(mode, name, ok, detail = '') {
  results.push(ok)
  console.log(`${ok ? 'PASS' : 'FAIL'}  [highlights:${mode}] ${name}${detail ? '  — ' + detail : ''}`)
}

async function session(mode, port, body) {
  const root = mkdtempSync(join(tmpdir(), `xxpang-highlights-${mode}-`))
  for (const d of ['config', 'cache']) mkdirSync(join(root, d), { recursive: true })
  const doc = join(root, 'hl.md')
  writeFileSync(doc, DOC)
  writeFileSync(join(root, 'config', 'settings.yaml'), `defaultMode: ${mode}\nappearance: light\nautoSave: false\n`)
  writeFileSync(join(root, 'config', 'sessions.yaml'), `workspace: null\nopenFiles:\n  - ${JSON.stringify(doc)}\nactiveFile: ${JSON.stringify(doc)}\nsidebarVisible: false\n`)
  const electron = spawn(process.execPath, [join(process.cwd(), 'node_modules/electron/cli.js'), process.cwd(), `--remote-debugging-port=${port}`], {
    env: {
      ...process.env,
      XXPANG_SMOKE_SCREENSHOT: join(root, 'shot.png'),
      XXPANG_CONFIG_DIR: join(root, 'config'),
      XXPANG_CACHE_DIR: join(root, 'cache'),
      XXPANG_SMOKE_EVAL: 'new Promise((r) => setTimeout(r, 90000))'
    },
    stdio: 'ignore'
  })
  let ws
  let nextId = 1
  const pending = new Map()
  const send = (method, params = {}) => {
    const id = nextId++
    ws.send(JSON.stringify({ id, method, params }))
    return new Promise((resolve, reject) => pending.set(id, { resolve, reject }))
  }
  const evaluate = async (expression) => {
    const res = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (res.exceptionDetails) throw new Error(JSON.stringify(res.exceptionDetails).slice(0, 400))
    return res.result.value
  }
  try {
    for (let i = 0; i < 60 && !ws; i++) {
      try {
        const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
        const page = list.find((t) => t.type === 'page' && t.url.includes('index.html'))
        if (page) {
          const socket = new WebSocket(page.webSocketDebuggerUrl)
          await new Promise((r, j) => ((socket.onopen = r), (socket.onerror = j)))
          socket.onmessage = (m) => {
            const msg = JSON.parse(m.data)
            const p = msg.id && pending.get(msg.id)
            if (!p) return
            pending.delete(msg.id)
            msg.error ? p.reject(new Error(msg.error.message)) : p.resolve(msg.result)
          }
          ws = socket
        }
      } catch {}
      if (!ws) await sleep(500)
    }
    if (!ws) throw new Error('no page target')
    await send('Runtime.enable')
    await send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 800, deviceScaleFactor: 1, mobile: false })
    for (let i = 0; i < 60 && !(await evaluate(`Boolean(document.querySelector('.cm-lp-table-wrap td'))`)); i++) await sleep(250)
    await sleep(600)
    const VIEW = `document.querySelector('.cm-content').cmTile.root.view`
    const tools = {
      evaluate,
      send,
      docText: () => evaluate(`${VIEW}.state.doc.toString()`),
      savedText: () => readFileSync(doc, 'utf8'),
      /** `held`: the left button is down during a move (a drag). */
      async mouse(type, x, y, held = false) {
        const down = type === 'mousePressed' || (type === 'mouseMoved' && held)
        await send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' && !held ? 'none' : 'left', clickCount: 1, buttons: down ? 1 : 0 })
      },
      async drag(from, to) {
        await tools.mouse('mouseMoved', from.x, from.y)
        await tools.mouse('mousePressed', from.x, from.y)
        for (let i = 1; i <= 6; i++) await tools.mouse('mouseMoved', from.x + ((to.x - from.x) * i) / 6, from.y, true)
        await tools.mouse('mouseReleased', to.x, to.y)
        await sleep(250)
      },
      async click(p) {
        await tools.mouse('mouseMoved', p.x, p.y)
        await tools.mouse('mousePressed', p.x, p.y)
        await tools.mouse('mouseReleased', p.x, p.y)
        await sleep(400)
      },
      async key(keyName, code, vk, modifiers = 0) {
        await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: keyName, code, windowsVirtualKeyCode: vk, modifiers })
        await send('Input.dispatchKeyEvent', { type: 'keyUp', key: keyName, code, windowsVirtualKeyCode: vk, modifiers })
        await sleep(400)
      },
      highlightKey: () => tools.key('H', 'KeyH', 72, 2 | 8), // Ctrl+Shift+H
      markButton: (style) => evaluate(`(() => {
        const b = document.querySelector('.cm-cell-mark-tooltip .cm-mark-${style}')
        if (!b) return null
        const r = b.getBoundingClientRect()
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
      })()`),
      /** Screen box of a text inside a rendered table cell. */
      cellText: (text) =>
        evaluate(`(() => {
          const cell = [...document.querySelectorAll('.cm-lp-table-wrap td')].find((c) => c.textContent.includes(${JSON.stringify(text)}))
          const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT)
          for (let n = walker.nextNode(); n; n = walker.nextNode()) {
            const i = n.textContent.indexOf(${JSON.stringify(text)})
            if (i < 0) continue
            const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + ${text.length})
            const b = r.getBoundingClientRect()
            return { left: b.left, right: b.right, y: (b.top + b.bottom) / 2, cell: (() => { const c = cell.getBoundingClientRect(); return { x: c.left + c.width / 2, y: c.top + c.height / 2 } })() }
          }
          return null
        })()`),
      VIEW
    }
    await body(tools)
  } catch (error) {
    check(mode, 'script', false, String(error))
  } finally {
    electron.kill()
    ws?.close()
  }
}

// Reading mode: display, and highlighting a word selected in a rendered cell.
await session('reading', 9361, async (t) => {
  const shown = await t.evaluate(`(() => {
    const hl = (sel) => { const e = document.querySelector(sel); return e ? getComputedStyle(e).backgroundColor : null }
    const token = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim()
    const probe = (color) => { const d = document.createElement('div'); d.style.background = color; document.body.append(d); const c = getComputedStyle(d).backgroundColor; d.remove(); return c }
    return {
      yellowCell: hl('.cm-lp-table-wrap td .cm-lp-hl-yellow'), yellow: probe(token('--hl-yellow')),
      greenCell: hl('.cm-lp-table-wrap td .cm-lp-hl-green'), green: probe(token('--hl-green')),
      rawLeft: [...document.querySelectorAll('.cm-lp-table-wrap td')].some((c) => /==|<mark/.test(c.textContent)),
      formula: hl('.cm-lp-math.cm-lp-hl')
    }
  })()`)
  check('reading', '==…== in a table cell shows as a yellow highlight', shown.yellowCell === shown.yellow, `${shown.yellowCell} vs ${shown.yellow}`)
  check('reading', '<mark class="green"> in a table cell shows green', shown.greenCell === shown.green, `${shown.greenCell} vs ${shown.green}`)
  check('reading', 'no raw == or <mark> text left in cells', shown.rawLeft === false)
  check('reading', 'a formula inside ==…== gets the highlight background', shown.formula === shown.yellow, `${shown.formula}`)

  const word = await t.cellText('阿姆达尔')
  await t.drag({ x: word.left + 1, y: word.y }, { x: word.right - 1, y: word.y })
  const picked = await t.evaluate(`document.getSelection().toString()`)
  const green = await t.markButton('green')
  check('reading', 'dragging in a cell shows the color bar above the selection', green !== null && green.y < word.y)
  const controls = await t.evaluate(`[...document.querySelectorAll('.cm-cell-mark-tooltip button')].map((b) => b.dataset.command)`)
  check('reading', 'the bar offers four colors and underline', controls.join() === 'format.highlight,format.highlightGreen,format.highlightBlue,format.highlightRed,format.underline')
  if (green) {
    await t.click(green)
    check('reading', 'clicking a color highlights only the selected text', (await t.docText()).includes('| 进程数 | <mark class="green">阿姆达尔</mark>定律 |'))
    const updated = await t.cellText('阿姆达尔')
    await t.drag({ x: updated.left + 1, y: updated.y }, { x: updated.right - 1, y: updated.y })
    const clear = await t.markButton('clear')
    check('reading', 'dragging over a marked cell selection offers clear', clear !== null)
    if (clear) await t.click(clear)
    check('reading', 'clear removes the table selection’s highlight', (await t.docText()) === DOC)
    const restored = await t.cellText('阿姆达尔')
    await t.drag({ x: restored.left + 1, y: restored.y }, { x: restored.right - 1, y: restored.y })
  }
  await t.highlightKey()
  const after = await t.docText()
  check('reading', 'select a word in a table cell, Ctrl+Shift+H highlights it', after.includes('| 进程数 | ==阿姆达尔==定律 |'), `selected "${picked}" → ${after.split('\n')[5]}`)
  const nowShown = await t.evaluate(`Boolean([...document.querySelectorAll('.cm-lp-table-wrap td .cm-lp-hl-yellow')].find((e) => e.textContent === '阿姆达尔'))`)
  check('reading', 'the new highlight shows in the table', nowShown)
  await t.key('z', 'KeyZ', 90, 2)
  check('reading', 'Ctrl+Z undoes it', (await t.docText()) === DOC)

  const first = await t.cellText('进程数')
  await t.drag({ x: first.left + 1, y: first.y }, { x: word.right - 1, y: word.y })
  check('reading', 'dragging across cells does not show the single-cell toolbar', (await t.markButton('green')) === null)

  // A selection running across a formula in a cell (KaTeX draws it, so its text is not the source).
  const head = await t.cellText('给定')
  const tail = await t.cellText('第三章')
  await t.drag({ x: head.left + 1, y: head.y }, { x: tail.right - 1, y: tail.y })
  const across = await t.evaluate(`document.getSelection().toString()`)
  await t.highlightKey()
  const row = (await t.docText()).split('\n')[6]
  check('reading', 'a selection across a formula in a cell is highlighted, formula included', row === '| 问题 | ==给定相同 $\\beta$，Gurobi 与第三章==算法 |', `selected "${across}" → ${row}`)
  await t.key('z', 'KeyZ', 90, 2)

  // A display formula: right-click it, choose 高亮公式.
  const box = await t.evaluate(`(() => { const b = document.querySelector('.cm-lp-math-block').getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 } })()`)
  await t.mouse('mouseMoved', box.x, box.y)
  await t.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'right', clickCount: 1, buttons: 2 })
  await t.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'right', clickCount: 1, buttons: 0 })
  await sleep(400)
  const item = await t.evaluate(`(() => { const b = [...document.querySelectorAll('.menu button.item')].find((e) => e.textContent.includes('高亮公式')); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })()`)
  check('reading', 'the formula menu offers 高亮公式', Boolean(item))
  if (item) await t.click(item)
  const wrapped = await t.docText()
  check('reading', 'a display formula is wrapped in <mark> lines', wrapped.includes('\n<mark>\n\n$$\nx+y\n$$\n\n</mark>\n'), JSON.stringify(wrapped.slice(wrapped.indexOf('$$') - 12, wrapped.indexOf('$$') + 24)))
  await sleep(300)
  const block = await t.evaluate(`(() => {
    const e = document.querySelector('.cm-lp-math-block')
    const probe = document.createElement('div'); probe.style.background = getComputedStyle(document.documentElement).getPropertyValue('--hl-yellow'); document.body.append(probe)
    const want = getComputedStyle(probe).backgroundColor; probe.remove()
    const raw = [...document.querySelectorAll('.cm-line')].filter((l) => l.getBoundingClientRect().height > 1 && l.textContent.includes('mark>')).length
    return { bg: e && getComputedStyle(e).backgroundColor, want, raw }
  })()`)
  check('reading', 'the highlighted display formula shows the highlight', block.bg === block.want, `${block.bg} vs ${block.want}`)
  check('reading', 'the <mark> lines are not shown', block.raw === 0, String(block.raw))
})

// Edit mode: highlighting inside a cell's edit box, a selected formula, and a display block.
await session('edit', 9362, async (t) => {
  const word = await t.cellText('进程数')
  await t.click(word.cell)
  const input = await t.evaluate(`(() => {
    const i = document.activeElement
    if (!i?.classList.contains('cm-lp-table-input')) return null
    const rect = i.getBoundingClientRect()
    const style = getComputedStyle(i)
    const canvas = document.createElement('canvas').getContext('2d')
    canvas.font = style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily
    return { value: i.value, x: rect.left, y: rect.top + rect.height / 2, width: canvas.measureText('进程').width }
  })()`)
  check('edit', 'clicking a cell opens its edit box', input?.value === '进程数', String(input?.value))
  if (input) await t.drag({ x: input.x + 1, y: input.y }, { x: input.x + input.width - 1, y: input.y })
  const blue = await t.markButton('blue')
  check('edit', 'dragging to select text in the cell edit box opens the color bar', blue !== null && blue.y < input.y)
  if (blue) {
    await t.click(blue)
    const colored = await t.evaluate(`document.activeElement?.value ?? null`)
    check('edit', 'clicking a color keeps the edit box focused and updates it', colored === '<mark class="blue">进程</mark>数', String(colored))
  }
  await t.highlightKey()
  const boxed = await t.evaluate(`document.activeElement?.value ?? null`)
  check('edit', 'Ctrl+Shift+H in the edit box highlights the selection', boxed === '==进程==数', String(boxed))
  await t.key('s', 'KeyS', 83, 2)
  check('edit', 'Ctrl+S commits the cell highlight to the Markdown source', (await t.docText()).includes('| ==进程==数 | 阿姆达尔定律 |'))
  check('edit', 'Ctrl+S writes the highlight without leaving the cell first', t.savedText().includes('| ==进程==数 | 阿姆达尔定律 |'))

  // Select the formula $a+b$ and highlight it.
  await t.evaluate(`(() => { const v = ${t.VIEW}; const s = v.state.doc.toString(); const a = s.indexOf('$a+b$'); v.focus(); v.dispatch({ selection: { anchor: a, head: a + 5 } }) })()`)
  await t.highlightKey()
  const doc = await t.docText()
  check('edit', 'a selected formula can be highlighted', doc.includes('另一个公式 ==$a+b$== 结束'), doc.split('\n')[9])
  await t.evaluate(`(() => { const v = ${t.VIEW}; v.dispatch({ selection: { anchor: 0 } }) })()`)
  await sleep(300)
  const lit = await t.evaluate(`[...document.querySelectorAll('.cm-lp-math.cm-lp-hl')].map((e) => e.textContent.slice(0, 3))`)
  check('edit', 'the highlighted formula shows the highlight', lit.some((t) => t.startsWith('a+b')), JSON.stringify(lit))

  // Highlight everything: the display formula block must survive.
  await t.evaluate(`(() => { const v = ${t.VIEW}; v.focus(); v.dispatch({ selection: { anchor: 0, head: v.state.doc.length } }) })()`)
  await t.highlightKey()
  const all = await t.docText()
  check('edit', 'highlighting across a $$ block wraps it in <mark> lines, formula intact', all.includes('\n\n<mark>\n\n$$\nx+y\n$$\n\n</mark>') && !all.includes('==$$'), JSON.stringify(all.slice(all.indexOf('$$') - 12, all.indexOf('$$') + 24)))
})

process.exit(results.every(Boolean) ? 0 : 1)
