// Build first. Exercise the same Ctrl+J and outline button the user uses.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import electron from 'electron'

async function exercise(mac, capture) {
  const q = s => document.querySelector(s)
  const all = s => [...document.querySelectorAll(s)]
  const wait = async (probe, why) => {
    for (let i = 0; i < 160; i++) {
      const value = probe()
      if (value) return value
      await new Promise(resolve => setTimeout(resolve, 40))
    }
    throw Error(why)
  }
  const key = (node, key, extra = {}) => node.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...extra }))
  const open = () => key(window, 'j', { code: 'KeyJ', [mac ? 'metaKey' : 'ctrlKey']: true })
  const input = () => q('.picker input')
  const setQuery = (value) => {
    input().value = value
    input().dispatchEvent(new Event('input', { bubbles: true }))
  }
  const filtered = (n) => all('.picker [role=option]').length === n
  const view = () => window.__xxpangView
  const line = () => view().state.doc.lineAt(view().state.selection.main.head)
  const verify = (value, why) => { if (!value) throw Error(why) }

  await wait(() => view() && q('.outline .heading-jump') && q('.editor-host')?.dataset.mode === 'reading', 'reading fixture')
  const before = view().state.doc.toString()
  open()
  await wait(() => input() && document.activeElement === input(), 'global shortcut focuses input')
  setQuery('方法 验证')
  await wait(() => filtered(2) && all('.picker .result .label').every(el=>el.textContent === '验证'), 'filter duplicate headings by parent path')
  const hints = all('.picker .result kbd').map(el=>el.textContent)
  verify(hints[0] !== hints[1], 'duplicates show source lines')
  key(input(), 'ArrowDown')
  key(input(), 'Enter')
  await wait(() => !input() && 'L'+line().number === hints[1], 'second duplicate navigated')
  verify(view().state.doc.toString() === before, 'read-only search changed the document')

  const btn = q('.outline .heading-jump')
  btn.focus()
  btn.click()
  await wait(() => input() && document.activeElement === input(), 'outline entry')
  setQuery('末尾唯一章节')
  await wait(() => filtered(1) && q('.picker .label').textContent === '末尾唯一章节', 'heading beyond first 200')
  key(input(), 'Escape')
  await wait(() => !input() && document.activeElement === btn, 'Escape returns to outline')
  verify('L'+line().number === hints[1], 'cancel moved cursor')

  // Fresh (never saved) document: Ctrl+J must not read the previous outline
  // while it is still waiting for the normal 250ms outline debounce.
  key(window, 'n', { code: 'KeyN', [mac ? 'metaKey' : 'ctrlKey']: true })
  await wait(() => view().state.doc.length === 0 && q('.editor-host')?.dataset.mode === 'edit', 'untitled document')
  view().dispatch({ changes: { from: 0, insert: '题录\n===\n\n第二页\n---\n' } })
  open()
  await wait(() => input() && filtered(2), 'immediate untitled outline')
  setQuery('第二页')
  await wait(() => filtered(1), 'setext filtered')
  key(input(), 'Enter')
  await wait(() => !input() && line().number === 4, 'setext offset')

  // A document reload while the palette is up invalidates the chosen offset.
  open()
  await wait(() => input(), 'reopen')
  view().dispatch({ changes: { from: 0, insert: '序\n' }, selection: { anchor: 0 } })
  key(input(), 'Enter')
  await wait(() => !input(), 'stale picker closes')
  verify(line().number === 1, 'stale offset applied after document update')

  // A command started in one tab must not jump in a different one.
  open()
  await wait(() => input(), 'picker in unsaved tab')
  all('.toolbar .tab-main').find(el=>el.textContent.includes('手册')).click()
  await wait(() => view().state.doc.toString() === before, 'origin tab opened')
  const savedHead = view().state.selection.main.head
  if (input()) key(input(), 'Enter')
  verify(view().state.selection.main.head === savedHead, 'jump leaked across tabs')
  if (capture) {
    await wait(() => !input(), 'previous picker dismissed')
    all('.toast [aria-label="关闭通知"]').forEach(el => el.click())
    view().scrollDOM.scrollTop = 0
    open()
    await wait(() => input() && document.activeElement === input(), 'preview picker')
    setQuery('方法 验证')
    await wait(() => filtered(2), 'preview matching headings')
  }
  return 'heading-jump-ok'
}

const root = mkdtempSync(join(tmpdir(), 'xxpang-heading-jump-'))
try {
  const vault=join(root,'写作台'), config=join(root,'config'), notes=join(root,'notes')
  for (const path of [vault,config,notes]) mkdirSync(path)
  const note=join(vault,'手册.md')
  const text = ['# 实验手册：从假设到复核','','## 研究方法','','### 验证','先记录观察到的结果，再与原始假设逐项比较。','',
    '## 复核方法','','### 验证','重新运行同一组样例，记录与首次实验的差异。','',
    '> 提示：为每个阶段保留独立的验证记录，便于日后比较。','',
    '## 附录','','### 实验材料','在这里附上本次实验的输入、关键参数以及环境说明。','',
    '### 原始记录','按发生顺序保留测试条件和观察结果。','', '### 参考资料','记录资料来源与版本，方便下一次复核。','',
    ...Array.from({length:218}, (_,i)=>'### 条目 '+i+'\n'), '末尾唯一章节','---',''].join('\n')
  writeFileSync(note,text)
  writeFileSync(join(config,'sessions.yaml'), JSON.stringify({workspace:vault,openFiles:[note],activeFile:note,outlineVisible:true,sidebarVisible:true}))
  writeFileSync(join(config,'settings.yaml'), 'defaultMode: reading\nautoSave: false\nlightTheme: sage\nappearance: light\nuiScale: 1\n')
  const flags=process.platform==='linux'&&!process.env.DISPLAY&&!process.env.WAYLAND_DISPLAY?['--ozone-platform=headless','--screen-info={1400x1000}','--disable-gpu']:[]
  if (process.getuid?.()===0||process.env.XXPANG_E2E_NO_SANDBOX==='1') flags.push('--no-sandbox')
  const ret=spawnSync(electron,[process.cwd(),...flags,vault],{timeout:60000,encoding:'utf8',windowsHide:true,env:{...process.env,
    XXPANG_CONFIG_DIR:config,XXPANG_CACHE_DIR:join(root,'cache'),XXPANG_NOTES_DIR:notes,XXPANG_SMOKE_SCREENSHOT:process.env.XXPANG_HEADING_SCREENSHOT || join(root,'sample.png'),
    XXPANG_SMOKE_EVAL:'('+exercise.toString()+')('+JSON.stringify(process.platform==='darwin')+','+Boolean(process.env.XXPANG_HEADING_SCREENSHOT)+').catch(e=>({error:String(e),stack:e.stack}))'}})
  assert.ifError(ret.error)
  const log=ret.stdout+ret.stderr
  assert.equal(ret.status,0,log)
  assert.ok(log.includes('Smoke script result: "heading-jump-ok"'),log)
  assert.equal(readFileSync(note,'utf8'),text)
  console.log('PASS: keyboard and outline jump, duplicates, 200+ headings, cancel, unsaved setext headings, stale document/tab guards')
} finally { rmSync(root,{recursive:true,force:true,maxRetries:6,retryDelay:100}) }
