// After build. Verifies dialogs in the real renderer with a synthetic workspace.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import electron from 'electron'

async function exercise(view) {
  const q = (selector) => document.querySelector(selector)
  const all = (selector) => [...document.querySelectorAll(selector)]
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const until = async (fn, label) => {
    for (let i = 0; i < 100; i++) {
      const value = fn()
      if (value) return value
      await sleep(50)
    }
    throw Error(label)
  }
  const key = (el, key, extra = {}) => el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...extra }))
  const check = (value, label) => { if (!value) throw Error(label) }
  await until(() => q('.tab.selected .tab-title')?.textContent.includes('旅行手记'), 'open fixture')
  q('.ribbon button[aria-label="命令面板"]').click()
  const input = await until(() => q('.picker input') === document.activeElement && document.activeElement, 'immediate command focus')
  key(input, 'ArrowDown')
  await sleep(30)
  check(document.getElementById(input.getAttribute('aria-activedescendant'))?.getAttribute('aria-selected') === 'true', 'combobox option')
  key(input, 'Enter', { isComposing: true })
  await sleep(100)
  check(q('.picker input') === input, 'IME Enter dismissed picker')

  const setQuery = (value) => {
    input.value = value
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }
  for (const query of ['Save As', '另存为']) {
    setQuery(query)
    await until(() => all('.picker [role=option]').some(item => item.textContent.includes('另存为')), 'bilingual command search: ' + query)
  }
  setQuery('')
  if (view === 'palette') {
    await sleep(250)
    return view
  }
  key(input, 'Escape')
  await until(() => !q('.picker'), 'dismiss')
  if (view === 'preferences') {
    q('.ribbon button[aria-label="设置"]').click()
    await until(() => q('.window[role=dialog] .nav-item[aria-current=page]'), 'settings current')
    for (const button of all('.nav-item')) {
      button.click()
      await sleep(45)
      check(button.getAttribute('aria-current') === 'page', 'current aria')
      check(q('.content h2').textContent === button.textContent.trim(), 'page heading')
    }
    q('.nav-item[data-section=plugins]').click()
    await sleep(300)
    return view
  }
  q('.toolbar button[aria-label="导出"]').click()
  await until(() => q('dialog.sheet[open]'), 'export open')
  check(all('.format [data-tree-glyph]').map(n => n.dataset.treeGlyph).join(',') === 'pdf,html,image,word', 'export file marks')
  for (const button of all('.format input')) {
    button.click()
    await sleep(30)
    check(button.checked, 'format working')
  }
  all('.format input')[0].click()
  await sleep(250)
  return view
}

const root = mkdtempSync(join(tmpdir(), 'xxpang-dialog-fixture-'))
try {
  const folder = join(root, '手记'), config = join(root, 'config'), notes = join(root, 'notes')
  for (const path of [folder, config, notes]) mkdirSync(path)
  const note = join(folder, '旅行手记.md')
  writeFileSync(note, '# 旅行手记\n\n## 溪边\n\n整理今天在山里看到的植物。\n')
  writeFileSync(join(config, 'sessions.yaml'), JSON.stringify({ workspace: folder, openFiles: [note], activeFile: note, sidebarVisible: true }))
  const dest = process.env.XXPANG_DIALOG_SHOTS || root
  mkdirSync(dest, { recursive: true })
  const flags = process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY
    ? ['--ozone-platform=headless', '--screen-info={1400x1000}', '--disable-gpu'] : []
  if (process.getuid?.() === 0 || process.env.XXPANG_E2E_NO_SANDBOX === '1') flags.push('--no-sandbox')
  for (const [surface, theme] of [['export', 'sage'], ['preferences', 'slate'], ['palette', 'sage']]) {
    const dark = theme === 'slate'
    writeFileSync(join(config, 'settings.yaml'), JSON.stringify({
      uiScale: 1, appearance: dark ? 'dark' : 'light', [dark ? 'darkTheme' : 'lightTheme']: theme, defaultMode: 'reading'
    }))
    const result = spawnSync(electron, [process.cwd(), ...flags], {
      timeout: 45000, encoding: 'utf8', windowsHide: true,
      env: {
        ...process.env, XXPANG_CACHE_DIR: join(root, 'cache'), XXPANG_CONFIG_DIR: config, XXPANG_NOTES_DIR: notes,
        XXPANG_SMOKE_SCREENSHOT: join(dest, surface + '-' + theme + '.png'),
        XXPANG_SMOKE_EVAL: '(' + exercise.toString() + ')(' + JSON.stringify(surface) + ').catch(e => ({error:String(e), stack:e.stack}))'
      }
    })
    const report = result.stdout + '\n' + result.stderr
    assert.ifError(result.error)
    assert.equal(result.status, 0, report)
    assert.ok(report.includes('Smoke script result: ' + JSON.stringify(surface)), report)
    console.log('PASS: accessible dialog and controls / ' + surface)
  }
} finally {
  rmSync(root, { recursive: true, force: true, maxRetries: 6, retryDelay: 100 })
}
