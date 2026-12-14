// Build first. Exercise the actual picker, preview, source and destination editor states.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import electron from 'electron'

async function exercise(mac, preview) {
  const q = s => document.querySelector(s)
  const all = s => [...document.querySelectorAll(s)]
  const wait = async (f, why) => {
    for (let i = 0; i < 140; i++) { const val = f(); if (val) return val; await new Promise(r => setTimeout(r, 40)) }
    throw Error(why + '; ' + document.body.innerText.slice(-350))
  }
  const view = () => window.__xxpangView
  const doc = () => view().state.doc.toString()
  const check = (ok, why) => { if (!ok) throw Error(why) }
  const docTab = name => all('.tab-main').find(b => b.textContent.includes(name))
  const option = name => all('.picker .result').find(r => r.querySelector('.label')?.textContent.includes(name))
  const pick = async name => (await wait(() => option(name), 'picker: ' + name)).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }))
  const key = (key, opts = {}) => document.body.dispatchEvent(new KeyboardEvent('keydown', { key, cancelable: true, bubbles: true, ...opts }))
  const select = () => {
    const text = '先核对观察，再记录结论。', anchor = doc().indexOf(text)
    check(anchor >= 0, 'source text missing')
    view().dispatch({ selection: { anchor, head: anchor + text.length } })
  }
  const context = async () => {
    select()
    q('.cm-content').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 240, clientY: 180 }))
    const item = await wait(() => all('.menu .item').find(b => b.textContent.includes('摘录选区到笔记')), 'context action')
    item.click()
    await wait(() => option('新建未命名草稿'), 'target picker')
    check(!option('原文'), 'source selectable as destination')
  }
  const end = () => q('.choice[data-id=end]')
  const selectTarget = async (name) => { await pick(name); await wait(end, 'confirmation missing') }
  await wait(() => view() && doc().includes('先核对观察'), 'source')
  const source = doc()
  // Earlier, uncommitted changes in an open target must survive paste AND one undo.
  docTab('研究手记').click()
  await wait(() => doc().includes('保留笔记开头'), 'open target')
  view().dispatch({ changes: { from: view().state.doc.length, insert: '\n草稿尚未保存' }, selection: { anchor: 2 }, userEvent: 'input.type' })
  const dirty = doc()
  docTab('原文').click()
  await wait(() => doc() === source, 'back to source')
  await context(); await selectTarget('研究手记'); q('.choice[data-id=cancel]').click()
  await wait(() => !end(), 'cancel'); check(doc() === source, 'cancel mutated source')
  await context(); await selectTarget('研究手记'); q('.choice[data-id=cursor]').click()
  await wait(() => doc().includes('来源：'), 'insert')
  check(doc().startsWith('保留\n\n> 先核对观察，再记录结论。') && doc().includes('](../%E5%8E%9F%E6%96%87%20%231.md)') && doc().endsWith('草稿尚未保存'), 'wrong source, cursor, or target: ' + doc())
  key('z', { code: 'KeyZ', [mac ? 'metaKey' : 'ctrlKey']: true })
  await wait(() => doc() === dirty, 'one undo must preserve previous edits')
  docTab('原文').click(); await wait(() => doc() === source, 'original changed')
  select(); key('F1', { code: 'F1' })
  const input = await wait(() => q('.picker input'), 'command palette')
  input.value = '摘录'; input.dispatchEvent(new Event('input', { bubbles: true }))
  await pick('摘录选区到笔记')
  await selectTarget('新建未命名草稿')
  end().click(); await wait(() => doc().includes('来源：原文'), 'scratch insert')
  check(!doc().includes('](') && !doc().includes('workspace') && doc().includes('来源：原文 \\#1.md'), 'unsafe scratch citation: ' + doc())
  docTab('原文').click(); await wait(() => doc() === source, 'scratch insertion wrote original')
  if (preview) {
    for (const close of all('.toast [aria-label="关闭通知"]')) close.click()
    await wait(() => !q('.toast'), 'previous notifications clear')
    await context(); await selectTarget('研究手记')
  }
  return 'markdown-excerpt-ok'
}

const root = mkdtempSync(join(tmpdir(), 'xxpang-md-excerpt-'))
try {
  const vault = join(root, 'workspace'), sub = join(vault, '笔记'), config = join(root, 'config'), notes = join(root, 'notes')
  for (const dir of [vault, sub, config, notes]) mkdirSync(dir)
  const source = join(vault, '原文 #1.md'), target = join(sub, '研究手记.md')
  const raw = '# 阅读与证据\n\n先核对观察，再记录结论。\n\n证据应能独立复核。\n'
  writeFileSync(source, raw); writeFileSync(target, '保留笔记开头。')
  writeFileSync(join(config, 'sessions.yaml'), JSON.stringify({ workspace: vault, openFiles: [target, source], activeFile: source }))
  writeFileSync(join(config, 'settings.yaml'), 'defaultMode: ' + (process.argv.includes('--edit') ? 'edit' : 'reading') + '\nautoSave: false\nlightTheme: sage\nappearance: light\n')
  const flags = process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY ? ['--ozone-platform=headless', '--screen-info={1400x1000}', '--disable-gpu'] : []
  if (process.getuid?.() === 0 || process.env.XXPANG_E2E_NO_SANDBOX === '1') flags.push('--no-sandbox')
  const shot = process.env.XXPANG_EXCERPT_SCREENSHOT
  const result = spawnSync(electron, [process.cwd(), ...flags, vault], { encoding: 'utf8', timeout: 60000, windowsHide: true,
    env: { ...process.env, XXPANG_CONFIG_DIR: config, XXPANG_CACHE_DIR: join(root, 'cache'), XXPANG_NOTES_DIR: notes,
      XXPANG_SMOKE_SCREENSHOT: shot || join(root, 'test.png'),
      XXPANG_SMOKE_EVAL: '(' + exercise.toString() + ')(' + (process.platform === 'darwin') + ',' + Boolean(shot) + ').catch(e=>({error:String(e)}))' } })
  assert.ifError(result.error); assert.equal(result.status, 0, result.stdout + result.stderr)
  const report = JSON.parse(result.stdout.match(/^Smoke script result: (.+)$/m)?.[1] ?? 'null')
  assert.equal(report, 'markdown-excerpt-ok', JSON.stringify(report))
  assert.equal(readFileSync(source, 'utf8'), raw); assert.equal(readFileSync(target, 'utf8'), '保留笔记开头。')
  console.log('PASS: Markdown selection via context and palette, cancel, relative link, dirty target cursor insertion, single undo, private scratch, original unchanged')
} finally { rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) }
