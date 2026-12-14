// Build first. Runs against disposable notes; no network or user profile.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import electron from 'electron'

async function exercise(capture) {
  const q = (s) => document.querySelector(s)
  const sleep = (ms) => new Promise(r => setTimeout(r, ms))
  const wait = async (getter, why) => {
    for (let i = 0; i < 150; i++) { const x = getter(); if (x) return x; await sleep(40) }
    throw Error(why)
  }
  const row = (name) => [...document.querySelectorAll('.sidebar .row')].find(n => n.querySelector('.name')?.textContent === name)
  const fill = (input, text) => { input.value = text; input.dispatchEvent(new Event('input', { bubbles: true })) }
  const rect = el => el.getBoundingClientRect()
  const inside = (el, container) => rect(el).left >= rect(container).left - 1 && rect(el).right <= rect(container).right + 1
  ;(await wait(() => row('阅读索引.csv'), 'workspace')).click()
  const data = await wait(() => q('.data:not(.hidden) .cell-value') && q('.data:not(.hidden)'), 'data painted')
  if (!data.querySelector('.bar [data-tree-glyph="table"]')) throw Error('missing file mark')
  fill(data.querySelector('input[type=search]'), 'no-such-row')
  const clear = await wait(() => q('.data .clear-filter'), 'empty state recovery')
  clear.click()
  await wait(() => !q('.data .clear-filter') && q('.data .cell-value'), 'filter cleared')
  if (capture === 'data') { data.querySelector('.cell-value').click(); await sleep(150); return 'viewer-ok' }

  row('图稿.html').click()
  const html = await wait(() => q('.html:not(.hidden) iframe') && q('.html:not(.hidden)'), 'HTML rendered')
  html.style.width = '330px'
  await sleep(40)
  const edit = html.querySelector('[aria-label="编辑源码"]')
  if (!inside(edit, html) || getComputedStyle(edit.querySelector('span')).display !== 'none') throw Error('HTML actions exceed narrow pane')
  html.style.width = ''

  q('.ribbon button[data-plugin-id="graph"]').click()
  const graph = await wait(() => q('.graph:not(.hidden) .search') && q('.graph:not(.hidden)'), 'graph')
  graph.style.width = '305px'
  graph.style.height = '260px'
  graph.querySelector('[aria-label="图谱选项"]').click()
  const panel = await wait(() => graph.querySelector('.panel'), 'graph options')
  await sleep(200)
  if (rect(graph.querySelector('.search')).bottom > rect(graph.querySelector('.controls')).top ||
    !inside(panel, graph) || rect(panel).bottom > rect(graph).bottom + 1) throw Error('graph options clipped')
  panel.scrollTop = panel.scrollHeight
  if (panel.scrollTop <= 0 || rect(panel.lastElementChild).bottom > rect(panel).bottom + 1) throw Error('last graph option cannot be reached')
  graph.style.width = ''; graph.style.height = ''

  window.dispatchEvent(new CustomEvent('xxpang:diagram-view', { detail: {kind: 'mermaid', svg: '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80"><rect x="2" y="2" width="116" height="76" fill="#abbcaf"/></svg>'} }))
  const diagram = await wait(() => q('[role="dialog"][aria-label="查看图表"]'), 'diagram open')
  diagram.querySelector('[aria-label="实际大小"]').click()
  await wait(() => diagram.querySelector('.zoom').textContent.trim() === '100%', 'diagram reset')
  window.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}))
  await wait(() => !q('[role="dialog"][aria-label="查看图表"]'), 'diagram close')
  return 'viewer-ok'
}

const root = mkdtempSync(join(tmpdir(), 'xxpang-viewer-finish-'))
try {
  const folder = join(root, '手稿'), config = join(root, 'config'), notes = join(root, 'notes')
  for (const d of [folder, config, notes]) mkdirSync(d)
  writeFileSync(join(folder, '阅读索引.csv'), '\ufeff篇目,领域,阅读状态,摘记\n散步,随笔,读完,留意行文的节奏\n窗边,手稿,在读,再读第二节\n留白,设计,待续,图版待整理\n')
  writeFileSync(join(folder, '图稿.html'), '<!doctype html><title>图稿</title><p>排版样张</p>')
  writeFileSync(join(folder, '读书札记.md'), '# 读书札记\n')
  writeFileSync(join(config, 'settings.yaml'), 'appearance: light\nlightTheme: sage\ndefaultMode: reading\n')
  writeFileSync(join(config, 'sessions.yaml'), 'workspace: '+JSON.stringify(folder)+'\nopenFiles: []\nsidebarVisible: true\n')
  const flags = process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY
    ? ['--ozone-platform=headless','--screen-info={1400x1000}','--disable-gpu'] : []
  if (process.getuid?.() === 0 || process.env.XXPANG_E2E_NO_SANDBOX === '1') flags.push('--no-sandbox')
  const res = spawnSync(electron, [process.cwd(), ...flags, folder], { encoding: 'utf8', timeout: 70000, windowsHide: true, env: {...process.env,
    XXPANG_CONFIG_DIR: config, XXPANG_CACHE_DIR: join(root, 'cache'), XXPANG_NOTES_DIR: notes,
    XXPANG_SMOKE_SCREENSHOT: process.env.XXPANG_VIEWER_SHOT || join(root, 'sample.png'),
    XXPANG_SMOKE_EVAL: '('+exercise.toString()+')('+JSON.stringify(process.env.XXPANG_VIEWER_SHOT ? 'data' : '')+').catch(error=>String(error))'
  } })
  assert.ifError(res.error)
  assert.equal(res.status, 0, res.stdout + res.stderr)
  assert.match(res.stdout, /Smoke script result: "viewer-ok"/, res.stdout)
  console.log('PASS: viewer finish')
} finally { rmSync(root, {recursive:true, force:true, maxRetries:5, retryDelay:100}) }
