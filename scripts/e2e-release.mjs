import { strict as assert } from 'node:assert'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import electron from 'electron'

async function checkRelease() {
  const q = selector => document.querySelector(selector)
  const button = name => q('button[aria-label="' + name + '"]')
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms))
  async function until(check, label) {
    for (let n = 0; n < 80; n++) {
      const result = check()
      if (result) return result
      await pause(50)
    }
    throw new Error(label)
  }
  async function input(el, value) {
    el.value = value
    el.dispatchEvent(new Event('input', { bubbles: true }))
    await pause(60)
  }
  await until(() => q('.tab.selected .tab-title')?.textContent.includes('旅行手记'), 'fixture')
  if (!q('.ribbon .tool.notes') || q('.navigation-stack')) throw new Error('wrong workbench')
  const opener = button('新建文件')
  opener.focus()
  opener.click()
  const name = await until(() => q('#prompt-input'), 'name prompt')
  await input(name, '旅行手记')
  q('.prompt-sheet button[type=submit]').click()
  await until(() => q('#prompt-error')?.textContent.includes('已存在'), 'duplicate feedback')
  if (!name.isConnected || name.value !== '旅行手记') throw new Error('input lost')
  q('.prompt-sheet button[type=button]').click()
  await until(() => document.activeElement === opener && !q('#prompt-input'), 'cancel focus')
  button('导出').click()
  const scale = await until(() => q('input[aria-label="缩放百分比"]'), 'PDF scale')
  for (const [value, disabled] of [['', true], ['101', false], ['201', true]]) {
    await input(scale, value)
    if (q('dialog.sheet button[type=submit]').disabled !== disabled) throw new Error('scale ' + value)
  }
  return 'release-ok'
}

const root = mkdtempSync(join(tmpdir(), 'xxpang-053-'))
try {
  const config = join(root, 'config')
  const workspace = join(root, 'workspace')
  for (const dir of [config, workspace]) mkdirSync(dir)
  const note = join(workspace, '旅行手记.md')
  writeFileSync(note, '# 旅行手记')
  writeFileSync(join(config, 'sessions.yaml'), JSON.stringify({ workspace, activeFile: note, openFiles: [note], sidebarVisible: true }))
  const run = spawnSync(electron, [process.cwd()], {
    env: {
      ...process.env, XXPANG_CONFIG_DIR: config, XXPANG_CACHE_DIR: join(root, 'cache'), XXPANG_NOTES_DIR: join(root, 'notes'),
      XXPANG_SMOKE_SCREENSHOT: join(root, 'test.png'), XXPANG_SMOKE_EVAL: '(' + checkRelease.toString() + ')().catch(e => String(e))'
    },
    timeout: 30000, windowsHide: true, encoding: 'utf8'
  })
  assert.ifError(run.error)
  assert.equal(run.status, 0, run.stderr)
  assert.match(run.stdout + run.stderr, /Smoke script result: "release-ok"/)
  console.log('PASS: classic UI, duplicate name, focus and PDF scale')
} finally {
  rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 })
}
