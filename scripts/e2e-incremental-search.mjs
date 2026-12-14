// Run after npm run build. Tests the real editor, sidebar and local IPC using synthetic workspaces.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import electron from 'electron'

const root = mkdtempSync(join(tmpdir(), 'xxpang-incremental-ui-'))
try {
  const first = join(root, '语料一'), second = join(root, '语料二'), config = join(root, 'config')
  for (const dir of [first, second, config, join(root, 'notes')]) mkdirSync(dir)
  const open = join(first, '正在编辑.md'), disk = join(first, '磁盘一.md')
  const disk2 = join(second, '磁盘二.md')
  const target = join(first, '原文.md'), citing = join(first, '引用.md')
  writeFileSync(open, '# 正在编辑\n')
  writeFileSync(disk, '# 磁盘资源标记\n这是第一个工作区。\n')
  writeFileSync(disk2, '# 磁盘资源标记\n这是第二个工作区。\n')
  writeFileSync(target, '# 原文\n')
  writeFileSync(citing, '# 引用\n这里有一条 [[原文]]。\n')
  for (let i = 0; i < 350; i++) writeFileSync(join(first, `杂项-${i}.md`), '普通内容。\n')
  writeFileSync(join(config, 'settings.yaml'), 'defaultMode: edit\nautoSave: false\nuiScale: 1\n')
  writeFileSync(join(config, 'sessions.yaml'), [
    'workspace: ' + JSON.stringify(first), 'recentWorkspaces: ' + JSON.stringify([first, second]),
    'openFiles: ' + JSON.stringify([open]), 'activeFile: ' + JSON.stringify(open), 'sidebarVisible: true'
  ].join('\n'))

  async function exercise(p) {
    const q = (sel) => document.querySelector(sel)
    const qa = (sel) => [...document.querySelectorAll(sel)]
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
    const assert = (condition, message) => { if (!condition) throw new Error(message) }
    const wait = async (test, message) => {
      for (let i = 0; i < 180; i++) { if (test()) return; await sleep(45) }
      throw new Error(message + ': ' + q('.search-panel')?.textContent.slice(0, 240))
    }
    const set = (text) => {
      const input = q('.search-panel input')
      input.value = text
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }
    const groups = () => qa('.search-panel .file-name').map((el) => el.textContent.trim())
    const done = () => Boolean(q('.search-panel .status')?.textContent.includes('处匹配'))
    const call = async (channel, ...args) => {
      const result = await window.api.invoke(channel, ...args)
      assert(result.ok, channel + ': ' + JSON.stringify(result))
      return result.value
    }
    await wait(() => window.__xxpangView && q('.sidebar .switcher-name')?.textContent === '语料一', 'first workspace')
    const view = window.__xxpangView
    view.dispatch({ changes: { from: view.state.doc.length, insert: '没有保存的磁盘资源标记。\n' } })
    q('.sidebar .view-tab[aria-label="搜索"]').click()
    await wait(() => q('.search-panel input'), 'search box')
    const seen = []
    const watch = new MutationObserver(() => seen.push(groups()))
    watch.observe(q('.search-panel .hits'), { childList: true, subtree: true })
    set('磁盘资源标记')
    await wait(() => done() && groups().includes('正在编辑.md') && groups().includes('磁盘一.md'), 'open and disk matches')
    watch.disconnect()
    assert(seen.some((g) => g.includes('正在编辑.md') && !g.includes('磁盘一.md')), 'dirty result did not render before folder results')
    assert(!(await call('fs:read', p.open)).text.includes('磁盘资源标记'), 'search wrote the dirty document')

    // An unchanged search must also react to edits made after results load.
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: '# 正在编辑\n' } })
    await wait(() => done() && groups().includes('磁盘一.md') && !groups().includes('正在编辑.md'), 'updated open buffer')
    view.dispatch({ changes: { from: view.state.doc.length, insert: '没有保存的磁盘资源标记。\n' } })
    await wait(() => done() && groups().includes('磁盘一.md') && groups().includes('正在编辑.md'), 'restored open buffer result')

    set('应当不存在')
    await sleep(230)
    set('磁盘资源标记')
    await wait(() => done() && groups().includes('磁盘一.md'), 'new keyword')
    assert(!q('.search-panel .hits').textContent.includes('应当不存在'), 'stale query was rendered')

    const old = await call('fs:read', p.disk)
    await call('fs:write', { path: p.disk, text: '# 热索引刷新验证\n', eol: old.eol, bom: old.bom, expectedMtimeMs: old.mtimeMs, overwrite: false })
    set('热索引刷新验证')
    await wait(() => done() && groups().includes('磁盘一.md'), 'on-disk edit after cached query')

    const backs = await call('graph:backlinks', p.first, p.target)
    assert(backs.some((b) => b.path === p.citing && b.line === 2), 'backlink missing')
    const citing = await call('fs:read', p.citing)
    await call('fs:write', { path: p.citing, text: '# 引用已撤回\n', eol: citing.eol, bom: citing.bom, expectedMtimeMs: citing.mtimeMs, overwrite: false })
    assert(!(await call('graph:backlinks', p.first, p.target)).some((b) => b.path === p.citing), 'stale backlink after edit')

    // Change query and workspace close together; old-disk results cannot appear in the new root.
    set('磁盘资源标记')
    q('.sidebar .switcher').click()
    await wait(() => qa('.menu button').some((b) => b.textContent.includes('语料二')), 'folder switcher')
    qa('.menu button').find((b) => b.textContent.trim().startsWith('语料二')).click()
    await wait(() => q('.sidebar .switcher-name')?.textContent === '语料二', 'second workspace')
    if (!q('.search-panel input')) q('.sidebar .view-tab[aria-label="搜索"]').click()
    set('磁盘资源标记')
    await wait(() => done() && groups().includes('磁盘二.md'), 'second workspace matches')
    assert(!groups().includes('磁盘一.md'), 'first-workspace disk result leaked')
    return 'xxpang-search-ui-ok'
  }
  const fixture = { first, open, disk, target, citing }
  const script = '(' + exercise.toString() + ')(' + JSON.stringify(fixture) + ').catch(e => ({failure:String(e), stack:e.stack}))'
  const flags = process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY
    ? ['--ozone-platform=headless', '--screen-info={1400x1000}', '--disable-gpu'] : []
  if (process.getuid?.() === 0 || process.env.XXPANG_E2E_NO_SANDBOX === '1') flags.push('--no-sandbox')
  const child = spawnSync(electron, [process.cwd(), ...flags, first], {
    encoding: 'utf8', timeout: 65000, windowsHide: true,
    env: {
      ...process.env,
      XXPANG_CONFIG_DIR: config, XXPANG_CACHE_DIR: join(root, 'cache'), XXPANG_NOTES_DIR: join(root, 'notes'),
      XXPANG_SMOKE_SCREENSHOT: join(root, 'shot.png'), XXPANG_SMOKE_EVAL: script
    }
  })
  const report = child.stdout + '\n' + child.stderr
  assert.ifError(child.error)
  assert.equal(child.status, 0, report)
  assert.match(report, /Smoke script result: "xxpang-search-ui-ok"/, report)
  console.log('PASS: dirty-first search, query replacement, disk/backlink invalidation and workspace isolation')
} finally {
  rmSync(root, { recursive: true, force: true, maxRetries: 6, retryDelay: 100 })
}
