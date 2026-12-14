// After npm run build: node scripts/e2e-editor-finish.mjs
// Isolated synthetic notes only. No changes to actual user settings or files.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import electron from 'electron'

const root = mkdtempSync(join(tmpdir(), 'xxpang-editor-finish-'))
try {
  const folder = join(root, 'workspace')
  const config = join(root, 'config')
  for (const dir of [folder, config, join(root, 'notes')]) mkdirSync(dir)
  const note = join(folder, '排版手记.md')
  writeFileSync(note, ['# 排版手记', '', '## 观察记录', '', '| 字段 | 说明 |', '| --- | --- |', '| 纸面 | 墨线 |', '', '```js', 'let note = 1', '```'].join('\n'))
  writeFileSync(join(folder, '旁注.md'), '# 旁注\n[[排版手记]]\n')
  writeFileSync(join(config, 'sessions.yaml'), JSON.stringify({ workspace:folder, openFiles:[note], activeFile:note, outlineVisible:true, outlineWidth:210, sidebarVisible:true,sidebarWidth:210 }))
  writeFileSync(join(config, 'settings.yaml'), 'uiScale: 1\nlightTheme: sage\nappearance: light\nautoSave: false\n')
  async function exercise() {
    const q = (s) => document.querySelector(s)
    const all = (s) => [...document.querySelectorAll(s)]
    const wait = async (fn, label) => {
      for (let i = 0; i < 100; i++) { if (fn()) return; await new Promise(r => setTimeout(r, 40)) }
      throw new Error(label)
    }
    const key = (el, k) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }))
    const mode = (label) => q('.toolbar button[aria-label="' + label + '模式"]').click()
    const assert = (ok, label) => { if (!ok) throw new Error(label) }
    await wait(() => q('.tab.selected .tab-title')?.textContent === '排版手记.md', 'open fixture')
    mode('源码')
    await wait(() => all('.cm-lineNumbers .cm-gutterElement').some(e=>e.textContent === '3'), 'source line numbers')
    mode('阅读')
    await wait(() => q('.cm-lp-table-wrap th') && q('.cm-lp-code-copy'), 'reading table/code')
    assert(!q('.cm-lineNumbers'), 'no source gutter beside prose')
    assert(getComputedStyle(q('.cm-lp-table-wrap')).boxShadow === 'none' && getComputedStyle(q('.cm-lp-table-wrap th')).backgroundImage === 'none', 'matte table')
    assert(getComputedStyle(q('.cm-lp-code-copy')).opacity === '1', 'visible copy without a hover')
    await wait(() => q('.outline .heading-index') && q('.backlinks .line-number')?.textContent === 'L2', 'outline and backlink labels')
    mode('编辑')
    await wait(() => q('.editor-host').dataset.mode === 'edit', 'edit toggled')
    q('.toolbar [aria-label="格式与插入"]').click()
    await wait(() => q('.panel .mark-groups button'), 'format panel')
    assert(all('.mark-group[role=group]').map(e=>e.getAttribute('aria-label')).join('/') === '高亮/列表与引用', 'named formatting groups')
    key(document.activeElement, 'Escape')
    await wait(() => !q('.panel[aria-label="格式与插入"]') && document.activeElement?.classList.contains('cm-content'), 'Escape restores editor focus')
    const row = all('.tree .row').find(el=>el.querySelector('.name')?.textContent === '旁注.md')
    row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 100, clientY: 160 }))
    await wait(() => all('.menu .item').some(el => el.textContent.includes('与当前文件')), 'compare action')
    all('.menu .item').find(el => el.textContent.includes('与当前文件')).click()
    const dialog = () => q('[role=dialog][aria-label="比较版本"]')
    await wait(() => dialog() && dialog() === document.activeElement, 'compare gets focus')
    assert(all('.folio').map(el=>el.textContent).join('/') === 'A/B', 'named columns')
    const close = dialog().querySelector('[aria-label="关闭"]')
    close.focus(); key(close, 'Tab')
    assert(document.activeElement === dialog().querySelector('button:not(:disabled)'), 'Tab wraps within sheet')
    key(document.activeElement, 'Escape')
    await wait(() => !dialog(), 'compare dismisses')
    return 'editor-finish-ok'
  }
  const script = '(' + exercise.toString() + ')().catch(error => ({ failure: String(error) }))'
  const flags = process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY
    ? ['--ozone-platform=headless', '--screen-info={1400x1000}', '--disable-gpu'] : []
  if (process.getuid?.() === 0 || process.env.XXPANG_E2E_NO_SANDBOX === '1') flags.push('--no-sandbox')
  const result = spawnSync(electron, [process.cwd(), ...flags, folder], {
    encoding: 'utf8', timeout: 60000, windowsHide: true,
    env: { ...process.env, XXPANG_CONFIG_DIR: config, XXPANG_CACHE_DIR: join(root, 'cache'), XXPANG_NOTES_DIR: join(root, 'notes'),
      XXPANG_SMOKE_SCREENSHOT: process.env.XXPANG_EDITOR_SCREENSHOT || join(root, 'shot.png'), XXPANG_SMOKE_EVAL: script }
  })
  assert.ifError(result.error)
  assert.equal(result.status, 0, result.stdout + result.stderr)
  const report = JSON.parse(result.stdout.match(/^Smoke script result: (.+)$/m)?.[1] ?? 'null')
  assert.equal(report, 'editor-finish-ok', JSON.stringify(report))
  console.log('PASS: whitespace, typesetting, source references, format tools and comparison focus in the running editor')
} finally {
  rmSync(root, { recursive: true, force: true, maxRetries: 6, retryDelay: 100 })
}
