// End-to-end check of Retroma's archive sleeves and file selection in Electron.
// Usage (after npm run build): node scripts/e2e-retro.mjs
import { spawn } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

const root = join(tmpdir(), 'xxpang-e2e', 'retro')
rmSync(root, { recursive: true, force: true })
const vault = join(root, 'vault')
const TREE = [
  '10 科研/a.md',
  '20 学习/a.md',
  '30 提示词/论文写作/论文-prompt.md',
  '30 提示词/论文阅读/a.md',
  '40 英语/六级/a.md',
  '50 个人材料/入党申请书.md',
  '学习如何使用claude/claude避坑方法.md',
  '学习如何使用claude/Claude环境.md',
  '00 导航.md'
]
for (const rel of TREE) {
  mkdirSync(dirname(join(vault, rel)), { recursive: true })
  writeFileSync(join(vault, rel), '# x\n')
}
const doc = join(vault, '学习如何使用claude/claude避坑方法.md')
const expanded = ['30 提示词', '30 提示词/论文写作', '50 个人材料', '学习如何使用claude'].map((d) => join(vault, d))

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const results = []
function check(name, ok, detail = '') {
  results.push(ok)
  console.log(`${ok ? 'PASS' : 'FAIL'}  [retro] ${name}${detail ? '  — ' + detail : ''}`)
}

/** Starts the app on `theme` and returns DevTools helpers plus a stop(). */
async function launch(theme, port) {
  const configDir = join(root, theme, 'config')
  const cacheDir = join(root, theme, 'cache')
  for (const dir of [configDir, cacheDir]) mkdirSync(dir, { recursive: true })
  writeFileSync(join(configDir, 'settings.yaml'), `appearance: ${theme === 'retroma' ? 'dark' : 'light'}\n${theme === 'retroma' ? 'darkTheme' : 'lightTheme'}: ${theme}\ndefaultMode: reading\n`)
  writeFileSync(
    join(configDir, 'sessions.yaml'),
    `workspace: ${JSON.stringify(vault)}\nopenFiles:\n  - ${JSON.stringify(doc)}\nactiveFile: ${JSON.stringify(doc)}\n` +
      `expandedDirs:\n${expanded.map((d) => `  - ${JSON.stringify(d)}`).join('\n')}\nsidebarVisible: true\n`
  )
  const electron = spawn(process.execPath, [join(process.cwd(), 'node_modules/electron/cli.js'), process.cwd(), `--remote-debugging-port=${port}`], {
    env: {
      ...process.env,
      XXPANG_SMOKE_SCREENSHOT: join(root, theme, 'shot.png'),
      XXPANG_CONFIG_DIR: configDir,
      XXPANG_CACHE_DIR: cacheDir,
      XXPANG_SMOKE_EVAL: 'new Promise((r) => setTimeout(r, 60000))'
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
  for (let i = 0; i < 40 && (await evaluate(`document.querySelectorAll('.tree .row').length`)) < 12; i++) await sleep(250)
  await sleep(400)
  return { send, evaluate, configDir, stop: () => (electron.kill(), ws.close()) }
}

const ROWS = `[...document.querySelectorAll('.tree .row')].map((r) => {
  const style = getComputedStyle(r)
  const after = getComputedStyle(r, '::after')
  const label = getComputedStyle(r.querySelector('.row-label'))
  const chevron = getComputedStyle(r.querySelector('.chevron'))
  const name = r.querySelector('.name')
  const extension = name.querySelector('.file-ext')
  return {
    name: name.textContent.trim(),
    kind: r.dataset.kind,
    first: r.classList.contains('branch-first'),
    current: r.classList.contains('branch-current'),
    open: r.getAttribute('aria-expanded') === 'true',
    selected: r.classList.contains('selected'),
    top: style.borderTopStyle,
    left: style.borderLeftStyle,
    indent: parseFloat(style.paddingLeft),
    paper: style.backgroundColor,
    gradient: style.backgroundImage,
    icon: getComputedStyle(r.querySelector('.kind')).display,
    tab: label.borderTopStyle,
    tabColor: label.backgroundColor,
    chevron: chevron.transform,
    weight: getComputedStyle(name).fontWeight,
    extension: extension && getComputedStyle(extension).fontWeight,
    marker: after.content,
    markerHeight: after.height
  }
})`

for (const [theme, port] of [['retroma-light', 9351], ['retroma', 9352], ['sage', 9353]]) {
  try {
    const app = await launch(theme, port)
    try {
      const retro = theme !== 'sage'
      if (process.platform === 'win32') {
        check(`${theme}: window buttons match toolbar`, await app.evaluate(`(() => {
          const bar = getComputedStyle(document.querySelector('.toolbar'))
          const buttons = getComputedStyle(document.querySelector('.window-buttons'))
          return bar.backgroundColor === buttons.backgroundColor && bar.borderBottom === buttons.borderBottom
        })()`))
      }
      check(`${theme}: look token`, (await app.evaluate('document.documentElement.dataset.look')) === (retro ? 'retro' : 'flat'))
      const rows = await app.evaluate(ROWS)
      const by = (name) => rows.find((r) => r.name === name)
      const cards = rows.filter((r) => r.first)
      if (!retro) {
        check('flat themes have no sleeve borders or markers', rows.every((r) => r.left === 'none' && r.tab === 'none' && r.marker === 'none'))
        continue
      }

      check(`${theme}: six colored tabs`, cards.length === 6 && cards.every((r) => r.tab === 'solid') && new Set(cards.map((r) => r.tabColor)).size === 6)
      const closed = by('10 科研')
      const opened = by('30 提示词')
      check(`${theme}: closed seam and rotating chevron`, !closed.open && closed.markerHeight === '7px' && opened.open && opened.marker === 'none' && closed.chevron !== opened.chevron)
      const nested = by('论文写作')
      const nestedFile = by('论文-prompt.md')
      check(`${theme}: paper sleeve with nested rows`, nested.top === 'solid' && nested.left === 'solid' && nestedFile.left === 'solid' && nestedFile.paper === nested.paper && nestedFile.indent - nested.indent === 16)
      check(`${theme}: files outside sleeves retain icons`, by('00 导航.md').left === 'none' && rows.filter((r) => r.kind === 'file').every((r) => r.icon !== 'none'))
      const current = cards.filter((c) => c.current)
      check(`${theme}: only the active branch has a solid-colored tab`, current.length === 1 && current[0].name === '学习如何使用claude')
      const selected = by('claude避坑方法.md')
      check(`${theme}: selection highlights the file but keeps its extension muted`, selected.selected && selected.gradient.startsWith('linear-gradient') && selected.markerHeight === '6px' && selected.weight === '700' && selected.extension === '400')

      const shot = await app.send('Page.captureScreenshot', { format: 'png' })
      writeFileSync(join(dirname(app.configDir), 'archive-sleeves.png'), Buffer.from(shot.data, 'base64'))

      if (theme === 'retroma-light') {
        const row = (name) => `[...document.querySelectorAll('.tree .row')].find((r) => r.querySelector('.name').textContent === ${JSON.stringify(name)})`
        const box = await app.evaluate(`(() => { const r = ${row('10 科研')}.getBoundingClientRect(); return { x: r.right - 20, y: r.bottom - 3 } })()`)
        await app.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...box, button: 'left', clickCount: 1 })
        await app.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...box, button: 'left', clickCount: 1 })
        await sleep(250)
        check('clicking the seam expands the folder and reveals its child', (await app.evaluate(`(() => { const r = ${row('10 科研')}; return r.getAttribute('aria-expanded') === 'true' && r.nextElementSibling.getAttribute('aria-level') === '2' })()`)))
        await app.evaluate(`${row('10 科研')}.click()`)
        check('clicking the folder again collapses it', (await app.evaluate(`${row('10 科研')}.getAttribute('aria-expanded')`)) === 'false')
        await app.evaluate(`${row('论文-prompt.md')}.click()`)
        await sleep(250)
        check('opening a nested file moves the selection and current tab', (await app.evaluate(`${row('论文-prompt.md')}.classList.contains('selected') && ${row('30 提示词')}.classList.contains('branch-current') && !${row('学习如何使用claude')}.classList.contains('branch-current')`)))
      }
    } finally {
      app.stop()
    }
  } catch (error) {
    check(theme, false, String(error))
  }
}
process.exit(results.every(Boolean) ? 0 : 1)
