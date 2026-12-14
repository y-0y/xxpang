// Build first. Cross-feature test with a synthetic workspace and no disk edits.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import electron from 'electron'

async function exercise() {
  const viewErrors = []
  const onError = console.error
  console.error = (...args) => {
    if (args.some(value => /Invalid position/.test(String(value)))) viewErrors.push(args.map(String).join(' '))
    onError(...args)
  }
  const q = (selector) => document.querySelector(selector)
  const all = (selector) => [...document.querySelectorAll(selector)]
  const check = (value, reason) => { if (!value) throw Error(reason) }
  const wait = async (probe, reason) => {
    for (let i = 0; i < 160; i++) {
      const result = probe()
      if (result) return result
      await new Promise(r => setTimeout(r, 40))
    }
    throw Error(reason)
  }
  const view = () => window.__xxpangView
  const doc = () => view()?.state.doc.toString()
  const item = (label) => all('.menu [role="menuitem"]').find(b => b.textContent.trim().startsWith(label))
  const more = async (label) => {
    q('.toolbar button[aria-label="更多"]').click()
    const action = await wait(() => item(label), 'More menu: ' + label)
    action.click()
    await wait(() => !q('.menu'), 'close menu')
  }
  const pick = async (label) => {
    const row = await wait(() => all('.picker .result').find(r => r.querySelector('.label')?.textContent.startsWith(label)), 'Pick: ' + label)
    row.dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true, cancelable: true }))
  }
  const sentence = '独立复核三次。'
  await wait(() => doc()?.includes(sentence) && q('.toolbar button[aria-label="更多"]'), 'source ready')
  const original = doc()

  await more('从模板新建笔记')
  await pick('实验日志')
  const template = await wait(() => doc()?.includes('## 下一轮实验') ? doc() : null, 'experiment draft')
  const draftTab = await wait(() => all('.tab-main').find(b => b.textContent.includes('实验日志')), 'draft tab')
  const edited = template.replace('- [ ] ', '- [ ] 第二轮保留参数表')
  check(edited !== template, 'template checklist starter')
  view().dispatch({ changes: { from: 0, to: view().state.doc.length, insert: edited } })

  await more('本文待办')
  const task = await wait(() => all('.outline .tasks button[role="checkbox"]').find(b => b.getAttribute('aria-label').includes('第二轮保留参数表')), 'new task appears from unsaved draft')
  task.click()
  await wait(() => doc()?.includes('- [x] 第二轮保留参数表'), 'explicit task check mutates edit buffer')
  const checked = doc()

  all('.tab-main').find(b => b.textContent.includes('阅读摘记')).click()
  await wait(() => doc() === original, 'returned to original')
  const start = original.indexOf(sentence)
  view().dispatch({ selection: { anchor: start, head: start + sentence.length } })
  await more('摘录选区到笔记')
  await pick('实验日志')
  const append = await wait(() => q('.choice[data-id="end"]'), 'preview before insert')
  append.click()
  await wait(() => doc()?.includes('> ' + sentence), 'inserted into draft')
  check(draftTab.isConnected && doc().includes('- [x] 第二轮保留参数表') && doc().includes('来源：阅读摘记.md'),
    'should preserve draft edits and show plain reference for the unsaved target')
  check(!doc().includes('](file:') && !doc().includes('xxpang-research-flow'), 'private path leaked to draft')
  q('.toolbar button[aria-label="撤销"]').click()
  await wait(() => doc() === checked, 'undo only the excerpt')
  all('.tab-main').find(b => b.textContent.includes('阅读摘记')).click()
  await wait(() => doc() === original, 'source stays unchanged')
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  check(viewErrors.length === 0, 'stale editor geometry after tab switch: ' + viewErrors.join('; '))
  console.error = onError
  return 'research-flow-ok'
}

const root = mkdtempSync(join(tmpdir(), 'xxpang-research-flow-'))
try {
  const vault = join(root, '研究手记'), config = join(root, 'config'), notes = join(root, 'notes')
  for (const dir of [vault, config, notes]) mkdirSync(dir)
  const source = join(vault, '阅读摘记.md')
  const text = '# 阅读摘记\n\n## 复核规则\n\n独立复核三次。\n'
  writeFileSync(source, text)
  writeFileSync(join(config, 'sessions.yaml'), JSON.stringify({ workspace: vault, openFiles: [source], activeFile: source, outlineVisible: true }))
  writeFileSync(join(config, 'settings.yaml'), 'defaultMode: reading\nautoSave: false\npluginDocumentTasks: true\nuiScale: 1\n')
  const flags = process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY
    ? ['--ozone-platform=headless', '--screen-info={1400x1000}', '--disable-gpu'] : []
  if (process.getuid?.() === 0 || process.env.XXPANG_E2E_NO_SANDBOX === '1') flags.push('--no-sandbox')
  const result = spawnSync(electron, [process.cwd(), ...flags, vault], {
    encoding: 'utf8', timeout: 60000, windowsHide: true,
    env: { ...process.env, XXPANG_CONFIG_DIR: config, XXPANG_CACHE_DIR: join(root, 'cache'), XXPANG_NOTES_DIR: notes,
      XXPANG_SMOKE_SCREENSHOT: join(root, 'shot.png'),
      XXPANG_SMOKE_EVAL: '(' + exercise.toString() + ')().catch(e => ({error:String(e), stack:e.stack}))' }
  })
  const report = result.stdout + '\n' + result.stderr
  assert.ifError(result.error)
  assert.equal(result.status, 0, report)
  assert.match(report, /Smoke script result: "research-flow-ok"/, report)
  assert.equal(readFileSync(source, 'utf8'), text)
  assert.deepEqual(readdirSync(vault), ['阅读摘记.md'])
  console.log('PASS: template to unsaved draft, tasks plugin, Markdown excerpt and undo in one workspace')
} finally {
  rmSync(root, { recursive: true, force: true, maxRetries: 6, retryDelay: 100 })
}
