// Run after npm run build. The fixture vault contains a collision sentinel:
// no picker action or autosave may create a file or overwrite it.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import electron from 'electron'

async function exercise(mac, capture) {
  const q = s => document.querySelector(s)
  const all = s => [...document.querySelectorAll(s)]
  const verify = (ok, why) => { if (!ok) throw Error(why) }
  const wait = async (fn, why) => {
    for (let i = 0; i < 110; i++) { const v = fn(); if (v) return v; await new Promise(r=>setTimeout(r,40)) }
    throw Error(why)
  }
  const key = (node, key, extra={}) => node.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,...extra}))
  const input = () => q('.picker input')
  const query = value => { input().value = value; input().dispatchEvent(new Event('input',{bubbles:true})) }
  const shortcut = () => all('.welcome .shortcut').find(b=>b.textContent.includes('从模板新建'))
  const view = () => window.__xxpangView
  const count = () => all('.toolbar .tab').length
  const picker = () => input()?.placeholder.includes('从模板新建') && document.activeElement === input()
  const palette = async () => {
    key(window,'F1',{code:'F1'})
    await wait(()=>input()?.placeholder.includes('搜索命令') && document.activeElement===input(),'command palette')
    query('file.fromTemplate')
    await wait(()=>all('.picker .result').length===1 && q('.picker .label').textContent.includes('从模板新建'),'command ID')
    key(input(),'Enter')
    await wait(picker,'template command')
  }
  await wait(shortcut,'Welcome template shortcut')
  shortcut().focus(); shortcut().click()
  await wait(picker,'Welcome entry')
  verify(count()===0 && all('.template-preview li').length===5,'initial preview')
  key(input(),'ArrowDown'); await wait(()=>q('.template-preview')?.textContent.includes('复现步骤'),'dynamic preview')
  key(input(),'Escape')
  await wait(()=>!input() && document.activeElement===shortcut(),'Escape restores the launching button')
  verify(count()===0,'cancelling created a note')

  for (const [alias,label,prompt] of [['lab','实验日志','实验名称'],['reading','文献阅读','论文题目'],['minutes','组会纪要','组会议题'],['lab','实验日志','实验名称']]) {
    const before = count()
    if (!before) { shortcut().click(); await wait(picker,'reopened from Welcome') }
    else await palette()
    query('zzzzzzzz')
    await wait(()=>q('.picker .empty') && !q('.template-preview'),'no match has no stale preview')
    key(input(),'Enter'); verify(count()===before,'empty selection must not create')
    query(alias)
    await wait(()=>all('.picker .result').length===1 && q('.picker .label').textContent===label,'find by alias')
    const expected = all('.template-preview li').map(el=>el.textContent)
    key(input(),'Enter')
    await wait(()=>!input() && count()===before+1 && q('.toolbar .tab.selected.dirty') && document.activeElement===view()?.contentDOM,'new focused dirty tab')
    const state=view().state, sel=state.selection.main
    verify(state.sliceDoc(sel.from,sel.to)===prompt && q('.editor-host')?.dataset.mode==='edit','overwriteable title in edit mode')
    verify(JSON.stringify(state.doc.toString().split('\n').filter(l=>l.startsWith('## ')).map(l=>l.slice(3)))===JSON.stringify(expected),'preview does not match note')
    verify(q('.toolbar .tab.selected').title.startsWith(label+'-'),'suggested filename')
    if (before===3) verify(q('.toolbar .tab.selected').title.endsWith('(2)'),'duplicate drafts should be distinguishable')
    view().dispatch(state.replaceSelection('实际记录'))
    verify(view().state.doc.line(1).text==='# 实际记录','typing replaces title only')
  }
  key(window,'n',{code:'KeyN',[mac?'metaKey':'ctrlKey']:true})
  await wait(()=>count()===5 && view().state.doc.length===0,'Ctrl+N stays blank')
  verify(!q('.toolbar .tab.selected.dirty'),'blank new note is not dirty')
  if (capture) { await palette(); key(input(),'ArrowDown'); await wait(()=>q('.template-preview')?.textContent.includes('复现步骤'),'screenshot preview') }
  return 'note-templates-ok'
}

const root=mkdtempSync(join(tmpdir(),'xxpang-templates-smoke-'))
try {
  const vault=join(root,'笔记库'), config=join(root,'config'), notes=join(root,'notes')
  for (const p of [vault,config,notes]) mkdirSync(p)
  const date=new Date()
  const sentinel='实验日志-'+[date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-')+'.md'
  writeFileSync(join(vault,sentinel),'# 既有文件，不可覆盖\n')
  writeFileSync(join(config,'sessions.yaml'),JSON.stringify({workspace:vault,openFiles:[],activeFile:null,sidebarVisible:false}))
  writeFileSync(join(config,'settings.yaml'),'defaultMode: reading\nautoSave: true\nlightTheme: sage\nappearance: light\n')
  const flags=process.platform==='linux'&&!process.env.DISPLAY&&!process.env.WAYLAND_DISPLAY ? ['--ozone-platform=headless','--screen-info={1400x1000}','--disable-gpu'] : []
  if(process.getuid?.()===0 || process.env.XXPANG_E2E_NO_SANDBOX==='1') flags.push('--no-sandbox')
  const ret=spawnSync(electron,[process.cwd(),...flags,vault],{timeout:60000,encoding:'utf8',windowsHide:true,env:{...process.env,
    XXPANG_CONFIG_DIR:config,XXPANG_CACHE_DIR:join(root,'cache'),XXPANG_NOTES_DIR:notes,XXPANG_SMOKE_SCREENSHOT:process.env.XXPANG_TEMPLATES_SCREENSHOT || join(root,'preview.png'),
    XXPANG_SMOKE_EVAL:'('+exercise.toString()+')('+JSON.stringify(process.platform==='darwin')+','+Boolean(process.env.XXPANG_TEMPLATES_SCREENSHOT)+').catch(e=>({error:String(e),stack:e.stack}))'}})
  assert.ifError(ret.error)
  const log=ret.stdout+ret.stderr
  assert.equal(ret.status,0,log)
  assert.ok(log.includes('Smoke script result: "note-templates-ok"'),log)
  assert.deepEqual(readdirSync(vault),[sentinel])
  assert.equal(readFileSync(join(vault,sentinel),'utf8'),'# 既有文件，不可覆盖\n')
  console.log('PASS: Welcome + command entry, preview/search/cancel, 3 editable templates, correct title selection, collision isolation, Ctrl+N')
} finally { rmSync(root,{recursive:true,force:true,maxRetries:6,retryDelay:100}) }
