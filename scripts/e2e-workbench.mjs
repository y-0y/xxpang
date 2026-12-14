// npm run build && node scripts/e2e-workbench.mjs
// Exercise the actual shell. This starts empty in a private temporary profile,
// then opens real files via the ribbon, never reading the user's notes.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import electron from 'electron'

async function exercise() {
  const q = (s) => document.querySelector(s)
  const all = (s) => Array.from(document.querySelectorAll(s))
  const key = (el, value) => el.dispatchEvent(new KeyboardEvent('keydown', { key: value, bubbles: true, cancelable: true }))
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const until = async (fn, step) => {
    for (let i = 0; i < 100; i++) { if (fn()) return; await sleep(40) }
    throw new Error(step)
  }
  const fit = (el) => el.scrollWidth <= el.clientWidth + 1
  const ready = async () => { await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))) }
  await until(() => q('.welcome .tile'), 'empty workbench')
  for (const w of [900, 430, 240]) {
    q('.main').style.maxWidth = w + 'px'
    await ready()
    const welcome = q('.welcome')
    if (!fit(welcome) || all('.welcome .tile').length !== 3) throw new Error('welcome layout ' + w)
    const boxes = all('.tile').map(e => e.getBoundingClientRect())
    if (w <= 430 && boxes[0].bottom > boxes[1].top + 1) throw new Error('quick actions did not stack')
  }
  q('.main').style.maxWidth = ''
  const ribbon = (name) => q('.ribbon button[aria-label="' + name + '"]')
  ribbon('命令面板').click()
  await until(() => all('.picker .result').length > 1, 'command palette')
  key(q('.picker input'), 'Escape')
  await until(() => !q('.picker'), 'dismiss command palette')
  for (const name of ['First.md', 'Second.md']) {
    await until(() => !q('.picker'), 'previous picker closed')
    await ready()
    ribbon('快速打开').click()
    const row = () => all('.picker .result').find(e => e.querySelector('.label').textContent.trim() === name)
    await until(() => { const option = row(); if (!option) return false; option.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })); return true }, 'quick open ' + name)
    await until(() => q('.tab.selected .tab-title')?.textContent === name, 'opened ' + name)
  }
  const tab = q('.tab.selected [role=tab]')
  tab.focus(); key(tab, 'ArrowLeft')
  await until(() => q('.tab.selected .tab-title').textContent === 'First.md' && document.activeElement.matches('.tab.selected .tab-main'), 'tab arrow/focus')
  const mode = q('.modes [aria-checked=true]')
  const modes = all('.modes [role=radio]')
  const next = modes[(modes.indexOf(mode) + 1) % modes.length]
  mode.focus(); key(mode, 'ArrowRight')
  await until(() => next.getAttribute('aria-checked') === 'true' && document.activeElement === next, 'mode arrow/focus')
  const showLinks = () => q('.backlink-toggle')
  if (!showLinks()) {
    q('.toolbar [aria-label="大纲"]')?.click()
    if (!showLinks()) window.dispatchEvent(new KeyboardEvent('keydown', { key: '1', code: 'Digit1', ctrlKey: !navigator.platform.includes('Mac'), metaKey: navigator.platform.includes('Mac'), altKey: true, cancelable: true }))
  }
  await until(showLinks, 'outline opens')
  const nav = q('.outline nav')
  const before = nav.clientHeight
  showLinks().click()
  await until(() => q('#backlink-results').hidden && nav.clientHeight > before, 'fold reclaims room for outline')
  showLinks().click()
  await until(() => !q('#backlink-results').hidden, 'unfold')
  q('.workbench').style.height = '175px'
  await ready()
  const rail = q('.rail-scroll')
  if (rail.scrollHeight <= rail.clientHeight) throw new Error('short-window fixture should scroll')
  const last = all('.rail-scroll .tool').at(-1)
  last.focus(); last.scrollIntoView({ block: 'nearest' })
  const r = last.getBoundingClientRect()
  if (!document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('button')?.isSameNode(last)) throw new Error('last plugin unreachable')
  q('.workbench').style.height = ''
  return { welcomeWidths: [900, 430, 240], tabsOpened: 2, checked: ['command palette', 'quick open', 'arrow keys and focus', 'backlink disclosure', 'short-window plugin rail'] }
}

const root = mkdtempSync(join(tmpdir(), 'xxpang-workbench-'))
try {
  const config = join(root, 'config'), folder = join(root, 'workspace')
  for (const dir of [config, folder, join(root, 'notes')]) mkdirSync(dir)
  for (const file of ['First', 'Second']) writeFileSync(join(folder, file + '.md'), '# ' + file + '\n\n[[Second]]\n')
  writeFileSync(join(config, 'settings.yaml'), 'uiScale: 1\npluginPdf: true\npluginGraph: true\n')
  writeFileSync(join(config, 'sessions.yaml'), 'workspace: ' + JSON.stringify(folder) + '\nopenFiles: []\nsidebarVisible: false\noutlineVisible: true\n')
  const args = process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY
    ? ['--ozone-platform=headless', '--screen-info={1400x1000}', '--disable-gpu'] : []
  if (process.getuid?.() === 0 || process.env.XXPANG_E2E_NO_SANDBOX === '1') args.push('--no-sandbox')
  const run = spawnSync(electron, [process.cwd(), ...args, folder], { encoding: 'utf8', timeout: 60000, windowsHide: true, env: {
    ...process.env, XXPANG_CONFIG_DIR: config, XXPANG_CACHE_DIR: join(root, 'cache'), XXPANG_NOTES_DIR: join(root, 'notes'),
    XXPANG_SMOKE_EVAL: '(' + exercise.toString() + ')().catch(error => ({ failure: error.stack }))',
    XXPANG_SMOKE_SCREENSHOT: process.env.XXPANG_WORKBENCH_SCREENSHOT || join(root, 'workbench.png')
  } })
  assert.ifError(run.error)
  assert.equal(run.status, 0, run.stdout + run.stderr)
  const result = JSON.parse(run.stdout.match(/^Smoke script result: (.+)$/m)?.[1] || 'null')
  assert.equal(result?.tabsOpened, 2, JSON.stringify(result))
  console.log('PASS: responsive workbench', JSON.stringify(result))
} finally {
  rmSync(root, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 })
}
