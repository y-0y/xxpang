// Real Electron integration, using only a disposable workspace and a loopback web server.
// After npm run build: node scripts/e2e-plugin-workflows.mjs
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import electron from 'electron'

async function exercise(url, htmlPath) {
  const q = (s) => document.querySelector(s)
  const wait = async (probe, why) => {
    for (let i=0;i<160;i++) { const result=probe(); if(result) return result; await new Promise(r=>setTimeout(r,50)) }
    throw new Error(why + ': ' + q('.tab.selected')?.textContent)
  }
  const fx = (node, value) => { node.value=value; node.dispatchEvent(new Event('input',{bubbles:true})) }
  const key = (node, key) => node.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}))
  const tool = (prefix) => q('.ribbon button[aria-label^="'+prefix+'："]')
  const chooseFirst = async () => (await wait(()=>q('.picker [role="option"]'),'picker')).dispatchEvent(new MouseEvent('mousedown',{bubbles:true,cancelable:true}))
  const row = (name) => [...document.querySelectorAll('.sidebar .row')].find(n=>n.querySelector('.name')?.textContent===name)
  const selected = name => q('.tab.selected .tab-title')?.textContent===name
  await wait(()=>row('Report.html'),'workspace')

  // The local HTML page signals that it actually rendered. Do not inspect its sandbox.
  let frames=0
  const received=event=>{if(event.source===q('.html:not(.hidden) iframe')?.contentWindow && event.data==='xxpang-test-rendered') frames++}
  window.addEventListener('message', received)
  row('Report.html').click()
  await wait(()=>frames>0,'HTML rendered')
  const html = () => q('.html:not(.hidden)')
  html().querySelector('[aria-label="放大"]').click()
  await wait(()=>html()?.querySelector('.percent')?.textContent!=='100%','HTML zoom')
  html().querySelector('.percent').click()
  await wait(()=>html()?.querySelector('.percent')?.textContent==='100%','HTML reset')
  // Delay only the load notification. A local page is already interactive
  // before all resources settle; switching tabs here must retain its state.
  const watchedFrame = html().querySelector('iframe')
  let heldLoads=0
  const holdLoad = event => { heldLoads++; event.stopImmediatePropagation() }
  watchedFrame.addEventListener('load',holdLoad,true)
  html().querySelector('[aria-label="刷新"]').click()
  await wait(()=>frames>=2 && heldLoads>=1,'HTML refresh before iframe load notification')
  const viewerTab=q('.tab.selected .tab-main')
  const sameFrame=html().querySelector('iframe').src
  row('Index.md').click()
  await wait(()=>selected('Index.md'),'switch away from HTML')
  viewerTab.click()
  await wait(()=>html(),'return to HTML')
  await new Promise(r=>setTimeout(r,250))
  if(html()?.querySelector('iframe')?.src!==sameFrame || frames!==2) throw Error('Unchanged HTML page reloaded')
  watchedFrame.removeEventListener('load',holdLoad,true)
  row('Index.md').click()
  await wait(()=>selected('Index.md'),'switch away again')
  const source=await window.api.invoke('fs:read', htmlPath)
  if(!source.ok) throw Error('read synthetic HTML')
  const saved=await window.api.invoke('fs:write',{path:htmlPath,text:source.value.text+'\n<p>Fresh change</p>',eol:source.value.eol,bom:source.value.bom,expectedMtimeMs:source.value.mtimeMs,overwrite:false})
  if(!saved.ok || saved.value.status!=='saved') throw Error('save synthetic HTML')
  viewerTab.click()
  await wait(()=>frames>=3 && html().querySelector('iframe').src!==sameFrame,'changed HTML refreshed')
  window.removeEventListener('message',received)
  html().querySelector('[aria-label="编辑源码"]').click()
  await wait(()=>selected('Report.html') && !html() && q('.cm-content')?.textContent.includes('xxpang-test-rendered'),'HTML source')

  tool('关系图谱').click()
  const stats=()=>q('.graph:not(.hidden) .stats')?.textContent
  await wait(()=>stats()?.includes('2 个笔记') && stats()?.includes('1 条链接'),'graph resolved real wikilink: '+stats())
  const query=q('.graph:not(.hidden) input')
  fx(query,'Target')
  await new Promise(r=>setTimeout(r,90))
  key(query,'Enter')
  await wait(()=>selected('Target.md'),'graph search opens note')

  tool('Markdown 锚点与注释清理').click()
  await wait(()=>q('.picker .result')?.textContent.includes('发现 1 处'),'anchor + comment count')
  await chooseFirst()
  await wait(()=>[...document.querySelectorAll('.tab.selected')].some(n=>n.querySelector('.dirty')||/unsaved|未保存/.test(n.innerHTML)) ||
    document.body.innerText.includes('移除 1 处'), 'anchor edit')
  window.dispatchEvent(new KeyboardEvent('keydown',{ctrlKey:true,key:'s',code:'KeyS',bubbles:true,cancelable:true}))

  tool('网页视图').click()
  const newPage = await wait(()=>[...document.querySelectorAll('.picker .result')].find(n=>n.textContent.includes('新网页…')),'new web page')
  newPage.dispatchEvent(new MouseEvent('mousedown',{bubbles:true,cancelable:true}))
  const prompt=await wait(()=>q('#prompt-input'),'web address prompt')
  fx(prompt,url+'/first'); await Promise.resolve(); prompt.form.requestSubmit()
  const web=()=>q('.web:not(.hidden)')
  const done=(path)=>web()?.querySelector('.rest')?.textContent===path && web()?.querySelector('button[aria-label="刷新"]') && q('.tab.selected .tab-title')?.textContent==='Page '+path
  await wait(()=>done('/first'),'first web page')
  web().querySelector('.address').click()
  const address=await wait(()=>web()?.querySelector('.address input'),'edit address')
  fx(address,url+'/second'); await Promise.resolve(); address.form.requestSubmit()
  await wait(()=>done('/second') && !web().querySelector('[aria-label="后退"]').disabled,'navigate to second')
  web().querySelector('[aria-label="后退"]').click()
  await wait(()=>done('/first') && !web().querySelector('[aria-label="前进"]').disabled,'go back')
  web().querySelector('[aria-label="前进"]').click()
  await wait(()=>done('/second'),'go forward')
  web().querySelector('[aria-label="收起地址栏"]').click()
  const restore=await wait(()=>web()?.querySelector('[aria-label="展开地址栏"]'),'collapse address')
  restore.click()
  await wait(()=>web()?.querySelector('.address'),'reopen address')
  return 'HTML · graph · anchor · web'
}

const root=mkdtempSync(join(tmpdir(),'xxpang-plugin-e2e-'))
const server=createServer((req,res)=>{res.writeHead(200,{'content-type':'text/html; charset=utf-8'});res.end('<!doctype html><title>Page '+(req.url==='/second'?'/second':'/first')+'</title>Local fixture')})
try {
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)})
  const vault=join(root,'vault'),config=join(root,'config'),notes=join(root,'notes')
  ;[vault,config,notes].forEach(p=>mkdirSync(p))
  writeFileSync(join(vault,'Report.html'),'<!doctype html><title>Report</title><h1>Report</h1><script>parent.postMessage("xxpang-test-rendered","*")</script>')
  writeFileSync(join(vault,'Index.md'),'# Index\n\n[[Target]]\n')
  const target=join(vault,'Target.md')
  writeFileSync(target,'[jump](#legacy)\n\n<a id="legacy"></a>\n## Result\n\n<!-- remove me -->\n\n`<!-- keep -->`\n')
  writeFileSync(join(config,'sessions.yaml'),'workspace: '+JSON.stringify(vault)+'\nopenFiles: []\nsidebarVisible: true\n')
  writeFileSync(join(config,'settings.yaml'),'autoSave: false\ndefaultMode: reading\n')
  const flags=process.platform==='linux'&&!process.env.DISPLAY&&!process.env.WAYLAND_DISPLAY?['--ozone-platform=headless','--screen-info={1400x1000}','--disable-gpu']:[]
  if(process.getuid?.()===0||process.env.XXPANG_E2E_NO_SANDBOX==='1')flags.push('--no-sandbox')
  const url='http://127.0.0.1:'+server.address().port
  const child=spawn(electron,[process.cwd(),...flags,vault],{env:{...process.env,XXPANG_CONFIG_DIR:config,XXPANG_CACHE_DIR:join(root,'cache'),XXPANG_NOTES_DIR:notes,
    XXPANG_SMOKE_SCREENSHOT:join(root,'test.png'),XXPANG_SMOKE_EVAL:'('+exercise.toString()+')('+JSON.stringify(url)+','+JSON.stringify(join(vault,'Report.html'))+').catch(e=>({error:String(e)}))'},stdio:['ignore','pipe','pipe'],windowsHide:true})
  let out='',err='';child.stdout.on('data',d=>out+=d);child.stderr.on('data',d=>err+=d)
  const timer=setTimeout(()=>child.kill(),70000)
  try { const code=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',resolve)})
    assert.equal(code,0,out+err);assert.equal(JSON.parse(out.match(/^Smoke script result: (.+)$/m)?.[1]??'null'),'HTML · graph · anchor · web',out)
  } finally {clearTimeout(timer)}
  const cleaned=readFileSync(target,'utf8')
  assert.ok(!cleaned.includes('legacy')&&!cleaned.includes('remove me')&&cleaned.includes('(#result)')&&cleaned.includes('`<!-- keep -->`'),cleaned)
  console.log('PASS: HTML render / refresh / zoom / source, graph link / search / open, anchor cleanup / saved link / inline code, loopback web navigation / history / toolbar.')
} finally {server.closeAllConnections();server.close();rmSync(root,{recursive:true,force:true,maxRetries:5,retryDelay:100})}
