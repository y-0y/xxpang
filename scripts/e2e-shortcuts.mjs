// End-to-end check of custom shortcuts in the real Electron app (Chrome
// DevTools Protocol, trusted key input): Settings > 快捷键 records a new key
// for highlighting, refuses one that is taken, the new key highlights in the
// editor and in a table cell's edit box while the old one no longer does,
// and the system-wide show / hide window key is registered and can be moved.
// Throwaway config, cache and file.
// Usage (after `npm run build`): node scripts/e2e-shortcuts.mjs
import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const DOC = ['# 快捷键', '', '重点文字在这里', '', '| 项 | 值 |', '| --- | --- |', '| 进程数 | 阿姆达尔 |', ''].join('\n')

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const results = []
function check(mode, name, ok, detail = '') {
  results.push(ok)
  console.log(`${ok ? 'PASS' : 'FAIL'}  [shortcuts:${mode}] ${name}${detail ? '  — ' + detail : ''}`)
}

async function session(mode, port, body) {
  const root = join(tmpdir(), 'xxpang-e2e', 'shortcuts', mode)
  rmSync(root, { recursive: true, force: true })
  for (const d of ['config', 'cache']) mkdirSync(join(root, d), { recursive: true })
  const doc = join(root, 'hl.md')
  writeFileSync(doc, DOC)
  writeFileSync(join(root, 'config', 'settings.yaml'), `defaultMode: ${mode}\nappearance: light\nautoSave: false\ntoggleWindowShortcut: Mod-Shift-F11\n`)
  writeFileSync(join(root, 'config', 'sessions.yaml'), `workspace: null\nopenFiles:\n  - ${JSON.stringify(doc)}\nactiveFile: ${JSON.stringify(doc)}\nsidebarVisible: false\n`)
  const electron = spawn(process.execPath, [join(process.cwd(), 'node_modules/electron/cli.js'), process.cwd(), `--remote-debugging-port=${port}`], {
    env: {
      ...process.env,
      XXPANG_SMOKE_SCREENSHOT: join(root, 'shot.png'),
      XXPANG_CONFIG_DIR: join(root, 'config'),
      XXPANG_CACHE_DIR: join(root, 'cache'),
      XXPANG_SMOKE_GLOBAL_SHORTCUT: '1',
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
    tools.settingsFile = join(root, 'config', 'settings.yaml')
    await body(tools)
  } catch (error) {
    check(mode, 'script', false, String(error))
  } finally {
    electron.kill()
    ws?.close()
  }
}

const CTRL = 2
const ALT = 1
const SHIFT = 8

await session('edit', 9371, async (t) => {
  const press = (key, mods) => t.key(key, `Key${key.toUpperCase()}`, key.toUpperCase().charCodeAt(0), mods)
  const yaml = () => readFileSync(t.settingsFile, 'utf8')
  const status = () => t.evaluate(`window.api.invoke('app:window-shortcut').then((r) => r.value)`)
  const clickSelector = async (selector) => {
    const box = await t.evaluate(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })()`)
    if (box) await t.click(box)
    return Boolean(box)
  }
  const text = (selector) => t.evaluate(`document.querySelector(${JSON.stringify(selector)})?.textContent.trim() ?? null`)

  check('edit', 'the window shortcut from settings.yaml is registered', (await status())?.ok === true, JSON.stringify(await status()))

  // Settings > 快捷键
  await t.key(',', 'Comma', 188, CTRL)
  const opened = await t.evaluate(`(() => { const b = [...document.querySelectorAll('.nav-item')].find((e) => e.textContent.includes('快捷键')); b?.click(); return Boolean(b) })()`)
  await sleep(300)
  check('edit', 'Settings has a 快捷键 page', opened)
  check('edit', 'it shows the default highlight key', (await text('[aria-label="黄色高亮快捷键"]')) === 'Ctrl+Shift+H', String(await text('[aria-label="黄色高亮快捷键"]')))

  await clickSelector('[aria-label="黄色高亮快捷键"]')
  await press('j', CTRL | ALT)
  await sleep(500)
  check('edit', 'recording Ctrl+Alt+J sets the highlight key', (await text('[aria-label="黄色高亮快捷键"]')) === 'Ctrl+Alt+J', String(await text('[aria-label="黄色高亮快捷键"]')))
  check('edit', 'it is saved to settings.yaml', /format\.highlight: Mod-Alt-j/.test(yaml()), yaml().split('\n').filter((l) => /shortcut|format\./.test(l)).join(' | '))

  await clickSelector('[aria-label="绿色高亮快捷键"]')
  await press('b', CTRL)
  await sleep(300)
  const refused = await t.evaluate(`[...document.querySelectorAll('[role=alert]')].map((e) => e.textContent).join(' ')`)
  check('edit', 'a key that is taken (Ctrl+B, bold) is refused with a reason', refused.includes('Ctrl+B') && !/highlightGreen/.test(yaml()), refused)

  await clickSelector('[aria-label="显示/隐藏窗口快捷键"]')
  await press('k', CTRL | ALT)
  await sleep(600)
  const moved = await status()
  check('edit', 'the window key can be changed and is registered at once', moved?.spec === 'Mod-Alt-k' && moved.ok === true, JSON.stringify(moved))
  check('edit', 'the window key is saved', /toggleWindowShortcut: Mod-Alt-k/.test(yaml()))

  await t.key('Escape', 'Escape', 27)
  await sleep(300)

  // The new key highlights; the old one does nothing now.
  const select = (word) => t.evaluate(`(() => { const v = ${t.VIEW}; const a = v.state.doc.toString().indexOf(${JSON.stringify(word)}); v.focus(); v.dispatch({ selection: { anchor: a, head: a + ${word.length} } }) })()`)
  await select('重点')
  await press('h', CTRL | SHIFT)
  check('edit', 'the old key (Ctrl+Shift+H) no longer highlights', (await t.docText()) === DOC)
  await press('j', CTRL | ALT)
  check('edit', 'the new key (Ctrl+Alt+J) highlights', (await t.docText()).includes('==重点==文字'), (await t.docText()).split('\n')[2])

  // In a table cell's edit box too.
  const cell = await t.cellText('进程数')
  await t.click(cell.cell)
  await t.evaluate(`(() => { const i = document.activeElement; if (i?.classList.contains('cm-lp-table-input')) i.setSelectionRange(0, 2) })()`)
  await press('j', CTRL | ALT)
  check('edit', 'the new key highlights in a table cell', (await t.evaluate(`document.activeElement?.value ?? null`)) === '==进程==数', String(await t.evaluate(`document.activeElement?.value ?? null`)))
})

process.exit(results.every(Boolean) ? 0 : 1)
