// Build first. Use an isolated synthetic vault, never the user’s workspace.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import electron from 'electron'

async function exercise(mac, capture) {
  const q=s=>document.querySelector(s), panel=()=>q('.document-find'), word=()=>q('.document-find [main-field]')
  const view=()=>window.__xxpangView, n=()=>q('.find-count')?.textContent
  const verify=(ok,why)=>{if(!ok) throw Error(why)}
  const wait=async(probe,why)=>{
    for(let i=0;i<150;i++) {const value=probe(); if(value) return value; await new Promise(r=>setTimeout(r,35))}
    throw Error(why+'; count='+n()+' focus='+document.activeElement?.outerHTML.slice(0,120))
  }
  const set=value=>{word().value=value;word().dispatchEvent(new Event('input',{bubbles:true}))}
  const key=(target,key,extra={})=>target.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,...extra}))
  const mod=mac?'metaKey':'ctrlKey'
  const find=()=>key(document.body,'f',{code:'KeyF',[mod]:true})
  const readHit=()=>{const s=view().state.selection.main;return view().state.sliceDoc(s.from,s.to)}
  const next=()=>q('.document-find [aria-label="下一处"]').click()
  const open=async()=>{find();await wait(()=>word()&&document.activeElement===word(),'reading shortcut focus')}
  await wait(()=>view()&&q('.editor-host')?.dataset.mode==='reading','read-only fixture')
  const before=view().state.doc.toString()
  await open()
  set('证据');await wait(()=>n()==='1 / 3','first CJK match')
  verify(readHit()==='证据','selected first matched source')
  key(word(),'Enter',{isComposing:true})
  verify(n()==='1 / 3','IME confirmation advanced')
  next()
  await wait(()=>n()==='2 / 3' && q('td.doc-find-cell')?.textContent.includes('证据'),'table match is visible')
  key(word(),'Enter')
  await wait(()=>n()==='3 / 3' && view().viewport.from>0 && view().scrollDOM.scrollTop>1000,'offscreen selection scroll')
  verify(readHit()==='证据','offscreen selected source')
  key(word(),'Enter')
  await wait(()=>n()==='1 / 3','forward wrap')
  key(word(),'Enter',{shiftKey:true})
  await wait(()=>n()==='3 / 3','reverse wrap')
  q('.document-find [aria-label="上一处"]').click()
  await wait(()=>n()==='2 / 3','previous arrow')
  set('本篇无此词');await wait(()=>n()==='无匹配','empty state')
  verify(q('.document-find [aria-label="下一处"]').disabled,'no-match navigation disabled')
  q('.document-find [aria-label="查找选项"]').click()
  verify(q('.find-replace').hidden,'read-only replace controls')
  q('.find-options label:last-of-type input').click()
  set('[');await wait(()=>n()==='正则无效','invalid regex')
  q('.find-options label:last-of-type input').click()
  set('证据')
  await wait(()=>n()==='1 / 3','recover valid query')
  key(word(),'Escape')
  await wait(()=>!panel(),'Escape closes')
  key(document.body,'f',{code:'KeyF',[mod]:true,shiftKey:true})
  await wait(()=>q('input[aria-label="搜索文档内容"]'),'workspace shortcut unchanged')
  verify(!panel(),'workspace shortcut opened doc find')
  verify(view().state.doc.toString()===before,'find mutated note')
  if(capture) {
    const files=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='文件')
    files?.click()
    await open();set('证据')
    await wait(()=>n()?.includes('/ 3'),'preview search')
    while(n()!=='2 / 3') {next(); await new Promise(r=>setTimeout(r,50))}
    await wait(()=>q('td.doc-find-cell'),'preview table')
  }
  return 'document-find-ok'
}

const root = mkdtempSync(join(tmpdir(), 'xxpang-document-find-'))
try {
  const vault=join(root,'写作台'), config=join(root,'config'), notes=join(root,'notes')
  for (const path of [vault,config,notes]) mkdirSync(path)
  const note=join(vault,'研究手札.md')
  const text = ['# 研究手札：从观察到证据','','> 阅读笔记 · 方法与复核','',
    '记录结论之前，先辨认观察、假设与解释。把一个问题拆成可重复验证的步骤，下一次复核时才知道从哪里开始。','',
    '## 观察记录','','| 阶段 | 方法 |','| --- | --- |','| 采样 | 保存原始证据 |','| 复核 | 与基线对照 |','',
    '## 工作手记','','第一轮实验采用相同输入，第二轮只调整一个变量。先解释差异，再整理结论。','',
    ...Array.from({length:150},(_,i) => '第 '+(i+1)+' 条记录。分别复核样本、条件与边界。\n'),
    '## 归档','','最后保留能复现结论的证据。',''].join('\n')
  writeFileSync(note,text)
  writeFileSync(join(config,'sessions.yaml'), JSON.stringify({workspace:vault,openFiles:[note],activeFile:note,outlineVisible:true,sidebarVisible:true}))
  writeFileSync(join(config,'settings.yaml'), 'defaultMode: reading\nautoSave: false\nlightTheme: sage\nappearance: '+(process.env.XXPANG_FIND_DARK ? 'dark' : 'light')+'\nuiScale: 1\n')
  const flags=process.platform==='linux'&&!process.env.DISPLAY&&!process.env.WAYLAND_DISPLAY?['--ozone-platform=headless','--screen-info={1400x1000}','--disable-gpu']:[]
  if (process.getuid?.()===0||process.env.XXPANG_E2E_NO_SANDBOX==='1') flags.push('--no-sandbox')
  const ret=spawnSync(electron,[process.cwd(),...flags,vault],{timeout:60000,encoding:'utf8',windowsHide:true,env:{...process.env,
    XXPANG_CONFIG_DIR:config,XXPANG_CACHE_DIR:join(root,'cache'),XXPANG_NOTES_DIR:notes,XXPANG_SMOKE_SCREENSHOT:process.env.XXPANG_FIND_SCREENSHOT || join(root,'sample.png'),
    XXPANG_SMOKE_EVAL:'('+exercise.toString()+')('+JSON.stringify(process.platform==='darwin')+','+Boolean(process.env.XXPANG_FIND_SCREENSHOT)+').catch(e=>({error:String(e),stack:e.stack}))'}})
  assert.ifError(ret.error)
  const log=ret.stdout+ret.stderr
  assert.equal(ret.status,0,log)
  assert.ok(log.includes('Smoke script result: "document-find-ok"'),log)
  assert.equal(readFileSync(note,'utf8'),text)
  console.log('PASS: reading Ctrl+F, Chinese IME, cyclic navigation, visible table selection, offscreen result, no-match and invalid regex, no replacement in read-only mode, workspace search')
} finally { rmSync(root,{recursive:true,force:true,maxRetries:6,retryDelay:100}) }
