// Exercise the native checklist using an isolated vault; no network or real files.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import electron from 'electron'

async function exercise(mac, capture) {
  const q = s => document.querySelector(s), all = s => [...document.querySelectorAll(s)]
  const wait = async (f, why) => { for(let i=0;i<160;i++){const v=f();if(v)return v;await new Promise(r=>setTimeout(r,40))}throw Error(why) }
  const ok = (cond, why) => { if(!cond)throw Error(why) }
  const view = () => window.__xxpangView
  const keys = (target,key,extra={}) => target.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,...extra}))
  const mod = mac?'metaKey':'ctrlKey'
  const entry = () => q('.outline .task-entry')
  const labels = () => all('.tasks .locate .label').map(x=>x.textContent.trim())
  const filter = (name) => all('.tasks .filters button').find(b=>b.textContent.trim()===name).click()
  const progress = () => q('.tasks progress')
  const position = () => view().state.doc.lineAt(view().state.selection.main.head).number
  const setMode = mode => q('button[aria-label="'+mode+'模式"]').click()
  const row = label => all('.tasks .row').find(el=>el.querySelector('.label').textContent===label)

  await wait(()=>view() && entry() && q('.editor-host')?.dataset.mode==='reading','initial fixture')
  const original = view().state.doc.toString()
  entry().click()
  await wait(()=>labels().length===2 && progress()?.value===1 && progress().max===3,'default: only remaining tasks')
  ok(all('.tasks .box-hit[role="checkbox"]').length===0,'reading mode must not offer editing')
  ok(all('.tasks h3').map(h=>h.textContent).join('|')==='观察记录|同行复核','group by section')
  filter('已完成')
  await wait(()=>labels().join()==='记录基线','completed')
  filter('全部')
  await wait(()=>labels().length===3,'all')
  row('核对样本编号').querySelector('.locate').click()
  await wait(()=>position()===5,'locate selected task in reading mode')
  ok(view().state.doc.toString()===original,'navigation changed source')
  setMode('编辑')
  await wait(()=>q('.tasks [role=checkbox]'),'editable checkbox')
  row('核对样本编号').querySelector('[role=checkbox]').click()
  await wait(()=>progress().value===2 && view().state.doc.line(5).text.includes('[x]'),'explicit edit')
  view().focus()
  keys(view().contentDOM,'z',{code:'KeyZ',[mod]:true})
  await wait(()=>view().state.doc.toString()===original && progress().value===1,'ordinary editor undo')
  // Mutate the buffer and click an old row in the same tick. The old position must be rejected.
  const old=row('核对样本编号').querySelector('[role=checkbox]')
  view().dispatch({changes:{from:0,insert:'# 未保存的清单\n\n- [ ] 新提取的变量\n\n'},selection:{anchor:0}})
  old.click()
  await wait(()=>labels().includes('新提取的变量'),'live unsaved buffer')
  ok(progress().value===1 && position()===1,'stale click changed new source')
  ok(view().state.doc.toString().endsWith(original),'wrong row edited on stale click')

  // Changing documents while the checklist remains open uses only the new buffer.
  keys(window,'n',{code:'KeyN',[mod]:true})
  await wait(()=>view().state.doc.length===0 && q('.tasks .empty')?.textContent.includes('本文还没有待办'),'empty new document')
  view().dispatch({changes:{from:0,insert:'- [ ] 仅新文档\n'}})
  await wait(()=>labels().join()==='仅新文档','untitled unsaved task')
  const resizer=q('.outline .resizer')
  keys(resizer,'ArrowRight',{shiftKey:true})
  await wait(()=>q('.outline').clientWidth<235,'narrower outline')
  keys(resizer,'ArrowRight',{shiftKey:true})
  await wait(()=>q('.outline').clientWidth<=182,'minimum outline width')
  const huge=Array.from({length:237},(_,n)=>'- [ ] '+(n===0?'LongUnbrokenToken'.repeat(20):'阶段 '+n)).join('\n')
  view().dispatch({changes:{from:0,to:view().state.doc.length,insert:huge}})
  await wait(()=>progress().max===237 && labels().length===100,'large list renders the first batch')
  const scroller=q('.task-list')
  ok(scroller.scrollWidth<=scroller.clientWidth+1 && q('.tasks .filters').scrollWidth<=q('.tasks .filters').clientWidth+1,'narrow pane overflows horizontally')
  q('.tasks .more').click()
  await wait(()=>labels().length===200,'second batch')
  q('.tasks .more').click()
  await wait(()=>labels().length===237 && !q('.tasks .more'),'all tasks reachable')
  keys(resizer,'ArrowLeft',{shiftKey:true})
  await wait(()=>q('.outline').clientWidth>200,'restore pane')
  keys(resizer,'ArrowLeft',{shiftKey:true})
  q('.tasks [aria-label="返回大纲"]').click()
  await wait(()=>entry() && document.activeElement===entry(),'return to outline with keyboard focus')
  q('.ribbon [aria-label="设置"]').click()
  await wait(()=>all('.nav-item').some(x=>x.textContent.trim()==='插件'),'settings')
  all('.nav-item').find(x=>x.textContent.trim()==='插件').click()
  const toggle=()=>q('.plugin[data-plugin="document-tasks"] [role=switch]')
  await wait(()=>toggle(),'plugin card')
  toggle().click()
  await wait(()=>!entry() && toggle().getAttribute('aria-checked')==='false','disabled contextual entry')
  ok(!q('.ribbon [data-plugin-id="document-tasks"]'),'must not add a permanent rail slot')
  toggle().click()
  await wait(()=>entry() && toggle().getAttribute('aria-checked')==='true','enabled contextual entry')
  q('[role="dialog"][aria-label="设置"] button[aria-label="关闭"]').click()
  await wait(()=>!q('.workbench[inert]'),'settings closed')
  if(capture) {
    all('.toolbar .tab-main').find(el=>el.textContent.includes('实验记录')).click()
    await wait(()=>view().state.doc.toString().includes('同行复核'),'preview tab')
    view().dispatch({changes:{from:0,to:view().state.doc.length,insert:original}})
    setMode('阅读')
    entry().click()
    await wait(()=>progress()?.max===3,'preview checklist')
    filter('全部')
    await wait(()=>labels().length===3,'preview all')
  }
  return 'document-tasks-ok'
}

const dir=mkdtempSync(join(tmpdir(),'xxpang-doc-tasks-'))
try {
  const vault=join(dir,'实验手札'), config=join(dir,'config'), notes=join(dir,'notes')
  for(const p of [vault,config,notes]) mkdirSync(p)
  const file=join(vault,'实验记录.md')
  const text=['# 实验记录','','## 观察记录','','- [ ] 核对样本编号','- [x] 记录基线','','## 同行复核','','- [ ] 复核结论与证据','','~~~md','- [ ] 示例，不要列入','~~~',''].join('\n')
  writeFileSync(file,text)
  writeFileSync(join(config,'sessions.yaml'), JSON.stringify({workspace:vault,openFiles:[file],activeFile:file,outlineVisible:true,sidebarVisible:true}))
  writeFileSync(join(config,'settings.yaml'),'defaultMode: reading\nautoSave: false\nlightTheme: sage\nappearance: light\nuiScale: 1\n')
  const flags=process.platform==='linux'&&!process.env.DISPLAY&&!process.env.WAYLAND_DISPLAY?['--ozone-platform=headless','--screen-info={1400x1000}','--disable-gpu']:[]
  if(process.getuid?.()===0||process.env.XXPANG_E2E_NO_SANDBOX==='1')flags.push('--no-sandbox')
  const ret=spawnSync(electron,[process.cwd(),...flags,vault],{encoding:'utf8',timeout:65000,windowsHide:true,env:{...process.env,
    XXPANG_CONFIG_DIR:config, XXPANG_CACHE_DIR:join(dir,'cache'), XXPANG_NOTES_DIR:notes,
    XXPANG_SMOKE_SCREENSHOT:process.env.XXPANG_TASKS_SCREENSHOT||join(dir,'screenshot.png'),
    XXPANG_SMOKE_EVAL:'('+exercise.toString()+')('+JSON.stringify(process.platform==='darwin')+','+Boolean(process.env.XXPANG_TASKS_SCREENSHOT)+').catch(e=>({error:String(e),stack:e.stack}))'}})
  assert.ifError(ret.error)
  assert.equal(ret.status,0,ret.stderr)
  assert.match(ret.stdout+ret.stderr,/Smoke script result: "document-tasks-ok"/)
  assert.equal(readFileSync(file,'utf8'),text,'plugin must not write the file')
  console.log('PASS: read-only tasks, completion filters and progress, section navigation, edit/undo, live/untitled and stale guards, plugin switch, original disk bytes')
} finally { rmSync(dir,{recursive:true,force:true,maxRetries:6,retryDelay:100}) }
