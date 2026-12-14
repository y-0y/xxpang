// After npm run build: node scripts/e2e-workbench-refresh.mjs [theme-for-preview]
// When XXPANG_WORKBENCH_SCREENSHOT is set, keep the app's actual screenshot.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import electron from 'electron'

const root = mkdtempSync(join(tmpdir(), 'xxpang-workbench-'))
try {
  const folder = join(root, '研读工作区'), config = join(root, 'config')
  for (const dir of [folder, config, join(root, 'notes')]) mkdirSync(dir)
  for (const dir of ['01 资料', '02 摘录', '03 写作']) mkdirSync(join(folder, dir))
  const note = join(folder, '读书笔记.md'), checklist = join(folder, '本周清单.md')
  const review = join(folder, '研究索引.md')
  writeFileSync(note, [
    '# 读书笔记',
    '',
    '把长篇资料读成可以复用的想法。今天聚焦一个问题：怎样在信息很多的时候，仍然看得清主线？',
    '',
    '## 一、先建立问题',
    '',
    '> 记录值得再看的证据，而不是把整段原文搬进笔记。',
    '',
    '先写下想回答的问题。这会决定哪些线索值得标记，哪些可以略读。',
    '',
    '## 二、按用途组织资料',
    '',
    '| 内容 | 下一步 |',
    '| --- | --- |',
    '| 原文与数据 | 保留来源与页码 |',
    '| 摘录与想法 | 写一句自己的判断 |',
    '',
    '## 三、留一条回去的路',
    '',
    '把每条证据放回上下文，再去检查它是否支持当前结论。',
    '',
    ...Array.from({ length: 26 }, (_, i) => `### 延伸资料 ${i + 1}\n\n这里是用于滚动检查的本地示例。\n`),
  ].join('\n'))
  writeFileSync(checklist, '# 本周清单\n\n- [ ] 查两份资料\n- [ ] 整理本周笔记\n')
  writeFileSync(review, '# 研究索引\n\n回顾本周的阅读路径：[[读书笔记]]。\n')
  writeFileSync(join(config, 'sessions.yaml'), [
    'workspace: ' + JSON.stringify(folder), 'openFiles: ' + JSON.stringify([review, checklist, note]),
    'activeFile: ' + JSON.stringify(note), 'outlineVisible: true', 'outlineWidth: 226', 'sidebarVisible: true'
  ].join('\n'))
  const theme = process.argv[2] || 'sage'
  const dark = ['slate','wasp','retroma','sujian','drafting'].includes(theme)
  writeFileSync(join(config, 'settings.yaml'), `defaultMode: reading\nautoSave: false\npluginDocumentTasks: true\nuiScale: 1\nappearance: ${dark ? 'dark' : 'light'}\n${dark ? 'darkTheme' : 'lightTheme'}: ${theme}\n`)

  async function exercise(opts) {
    const q = (sel) => document.querySelector(sel)
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
    const wait = async (probe, label) => {
      for (let i = 0; i < 180; i++) { const v = probe(); if (v) return v; await sleep(45) }
      throw new Error(label + ' (mode=' + q('.editor-host')?.dataset.mode + ', theme=' + document.documentElement.dataset.theme + ')')
    }
    const assert = (x, label) => { if (!x) throw new Error(label) }
    const call = async (channel, ...args) => {
      const result = await window.api.invoke(channel, ...args)
      assert(result.ok, channel + ': ' + JSON.stringify(result))
      return result.value
    }
    const prefs = { defaultMode: 'reading', autoSave: false, pluginDocumentTasks: true, uiScale: 1, appearance: opts.dark ? 'dark' : 'light',
      [opts.dark ? 'darkTheme' : 'lightTheme']: opts.theme }
    const settings = async (patch) => {
      Object.assign(prefs, patch)
      const old = await call('fs:read', opts.settings)
      const result = await call('fs:write', { path: opts.settings, text: JSON.stringify(prefs), eol: old.eol, bom: old.bom, expectedMtimeMs: old.mtimeMs, overwrite: false })
      assert(result.status === 'saved', 'write settings fixture')
    }
    await wait(() => q('.editor-host .cm-lp-h1') && q('.statusbar') && document.documentElement.dataset.theme === opts.theme, 'reading workspace')
    if (!q('.outline')) {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: '1', code: 'Digit1', ctrlKey: true, altKey: true, cancelable: true }))
    }
    await wait(() => q('.outline .backlinks .link'), 'outline/backlinks')
    assert(q('.tree [aria-current="page"] .name')?.textContent === '读书笔记.md', 'current document marker')
    assert(q('.statusbar .save-state')?.dataset.kind === 'saved', 'saved document has a distinct state')
    if (opts.captureOnly) {
      if (opts.surface === 'settings') {
        q('.ribbon button[aria-label="设置"]').click()
        await wait(() => q('[role="dialog"][aria-label="设置"]'), 'settings surface')
      }
      if (opts.surface === 'search') {
        q('.sidebar .view-tab[data-view="search"]').click()
        const input = await wait(() => q('.search-panel input'), 'search field')
        input.value = '证据'
        input.dispatchEvent(new Event('input', { bubbles: true }))
        await wait(() => q('.search-panel .excerpt mark'), 'search results')
      }
      return 'xxpang-workbench-ok'
    }

    q('.sidebar .view-tab[data-view="search"]').click()
    const input = await wait(() => q('.search-panel input'), 'search field')
    const setSearch = (text) => {
      input.value = text
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }
    assert(input.getAttribute('aria-label'), 'search field needs an accessible name')
    setSearch('这条检索措辞应不存在')
    await wait(() => q('.search-panel .no-hits') && q('.search-panel [role="status"]')?.textContent.includes('没有找到匹配'), 'explained empty search state')
    setSearch('证据')
    await wait(() => q('.search-panel .excerpt mark')?.textContent === '证据', 'highlighted excerpt')
    assert(/^\d+$/.test(q('.search-panel .match .line')?.textContent || ''), 'search preview lacks its source line')
    assert(q('.search-panel .file [data-tree-glyph="markdown"]'), 'search result lacks file type')
    q('.search-panel .clear').click()
    await wait(() => input.value === '' && document.activeElement === input && !q('.search-panel .match'), 'clear restores search focus')
    q('.sidebar .view-tab[data-view="files"]').click()
    await wait(() => q('.tree [aria-current="page"]'), 'returned to file tree')

    let styleWrites = 0
    const observed = new MutationObserver((changes) => { styleWrites += changes.length })
    observed.observe(document.documentElement, { attributes: true, attributeFilter: ['style'] })
    // An unrelated setting echoes back into app state, but can't repaint the theme.
    await settings({ draftRecovery: false })
    await sleep(500)
    observed.disconnect()
    assert(styleWrites === 0, 'unrelated setting rewrote theme/editor styles ' + styleWrites + ' times')

    const themes = [['light','sage'], ['dark','slate'], ['light','wasp-light'], ['dark','wasp'], ['light','retroma-light'],
      ['dark','retroma'], ['light','sujian-light'], ['dark','sujian'], ['light','sakura-cream'], ['dark','drafting']]
    for (const [appearance, id] of themes) {
      await settings({ appearance, [appearance === 'dark' ? 'darkTheme' : 'lightTheme']: id })
      await wait(() => document.documentElement.dataset.theme === id, 'theme ' + id)
      const app = q('.app').getBoundingClientRect(), footer = q('.statusbar').getBoundingClientRect()
      assert(footer.bottom <= app.bottom + 1, 'theme overflow ' + id)
      assert(q('.toolbar button[aria-label="更多"]'), 'More missing ' + id)
    }

    await settings({ appearance: opts.dark ? 'dark' : 'light', [opts.dark ? 'darkTheme' : 'lightTheme']: opts.theme })
    await wait(() => document.documentElement.dataset.theme === opts.theme, 'restore theme')
    const activate = async (label, mode) => {
      const button = q('.toolbar button[aria-label="' + label + '"]')
      assert(button, 'Missing button: ' + label)
      button.click()
      await wait(() => q('.editor-host')?.dataset.mode === mode, 'set ' + mode)
    }
    await activate('源码模式', 'source')
    await activate('阅读模式', 'reading')
    const scroller = q('.editor-host .cm-scroller')
    scroller.scrollTop = 950
    const currentReadingLine = () => {
      const view = window.__xxpangView
      const block = view.lineBlockAtHeight(scroller.scrollTop + 8)
      return view.state.doc.lineAt(block.from).number
    }
    const originalLine = currentReadingLine()
    const topButton = await wait(() => q('.to-top'), 'back to top')
    topButton.focus({ preventScroll: true })
    topButton.click()
    await wait(() => scroller.scrollTop <= 2, 'back to top reached zero')
    const returnButton = await wait(() => q('.return-reading'), 'return to reading chip')
    await wait(() => document.activeElement === returnButton, 'keyboard focus follows the temporary return action')
    returnButton.click()
    // Unrendered lines may be remeasured while moving to the beginning. Check
    // the anchored text, not an identical pixel scrollTop after reflow.
    await wait(() => Math.abs(currentReadingLine() - originalLine) <= 2, 'returned to the same reading passage')
    assert(!q('.return-reading') || scroller.scrollTop > 2, 'finished return hides the chip')
    const anotherTop = await wait(() => !q('.return-reading') && q('.to-top'), 'one-shot return disappears')
    anotherTop.click()
    await wait(() => q('.return-reading'), 'temporary place saved again')
    await activate('源码模式', 'source')
    await activate('阅读模式', 'reading')
    await wait(() => !q('.return-reading'), 'mode change clears temporary return')

    await activate('编辑模式', 'edit')
    const view = window.__xxpangView
    view.dispatch({ changes: { from: view.state.doc.length, insert: '\n未保存改动\n' } })
    const disk = await call('fs:read', opts.note)
    await call('fs:write', { path: opts.note, text: '# 外部变更\n', eol: disk.eol, bom: disk.bom, expectedMtimeMs: disk.mtimeMs, overwrite: false })
    await wait(() => q('.file-banner'), 'conflict banner')
    await settings({ uiScale: 2 })
    await sleep(250)
    const banner = q('.file-banner').getBoundingClientRect(), host = q('.editor-host').getBoundingClientRect()
    const more = q('.toolbar button[aria-label="更多"]')
    assert(banner.bottom <= host.top + 1 && host.height > 70, 'wrapped conflict banner covers the editor')
    assert(more && more.getBoundingClientRect().width > 10, 'More vanished at 200%')
    more.click()
    await wait(() => q('.menu button'), 'More opens at 200%')
    const labels = [...document.querySelectorAll('.menu button')].map((button) => button.textContent.trim())
    assert(labels.some((label) => label.startsWith('本篇查找')) && labels.some((label) => label.startsWith('跳转到本文标题')), 'reading actions remain discoverable at 200%')
    assert(labels.some((label) => label.startsWith('从模板新建笔记')), 'templates remain discoverable at 200%')
    assert(labels.some((label) => label.startsWith('本文待办')),
      'enabled task shortcut remains accessible under More')
    assert(!labels.some((label) => label.startsWith('摘录选区')), 'no inactive excerpt action without a selection')
    const dismissMenu = async () => {
      q('.menu').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      await wait(() => !q('.menu'), 'close more menu')
    }
    await dismissMenu()
    const phrase = '未保存改动', start = view.state.doc.toString().indexOf(phrase)
    assert(start >= 0, 'fixture phrase')
    view.dispatch({ selection: { anchor: start, head: start + phrase.length } })
    more.click()
    await wait(() => [...document.querySelectorAll('.menu button')].some(b => b.textContent.trim().startsWith('摘录选区')),
      'markdown selection exposes excerpt command at 200% and preserves it through menu focus')
    assert(view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to) === phrase, 'excerpt action lost selection')
    await dismissMenu()

    return 'xxpang-workbench-ok'
  }

  const script = '(' + exercise.toString() + ')(' + JSON.stringify({ note, theme, dark, settings: join(config, 'settings.yaml'), captureOnly: process.env.XXPANG_CAPTURE_ONLY === '1', surface: process.env.XXPANG_CAPTURE_SURFACE }) + ').catch(e => ({error:String(e), stack:e.stack}))'
  const flags = process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY
    ? ['--ozone-platform=headless', '--screen-info={1400x1000}', '--disable-gpu'] : []
  if (process.getuid?.() === 0 || process.env.XXPANG_E2E_NO_SANDBOX === '1') flags.push('--no-sandbox')
  const result = spawnSync(electron, [process.cwd(), ...flags, folder], {
    encoding: 'utf8', timeout: 65000, windowsHide: true,
    env: { ...process.env, XXPANG_CONFIG_DIR: config, XXPANG_CACHE_DIR: join(root, 'cache'), XXPANG_NOTES_DIR: join(root, 'notes'),
      XXPANG_SMOKE_SCREENSHOT: process.env.XXPANG_WORKBENCH_SCREENSHOT || join(root, 'shot.png'), XXPANG_SMOKE_EVAL: script }
  })
  const report = result.stdout + '\n' + result.stderr
  assert.ifError(result.error)
  assert.equal(result.status, 0, report)
  assert.match(report, /Smoke script result: "xxpang-workbench-ok"/, report)
  console.log('PASS: workbench, themes and reader', theme)
} finally {
  rmSync(root, { recursive: true, force: true, maxRetries: 6, retryDelay: 100 })
}
