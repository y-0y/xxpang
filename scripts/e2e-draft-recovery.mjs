// Run after npm run build. Only synthetic content and disposable app directories.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import electron from 'electron'

const root = mkdtempSync(join(tmpdir(), 'xxpang-recovery-'))
const config = join(root, 'config'), journal = join(config, 'recovery-drafts')
const doc = join(root, 'sample.md'), disk = 'source on disk', changed = 'edited draft 正文', unnamed = 'untitled draft 草稿'
const flags = process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY
  ? ['--ozone-platform=headless', '--screen-info={1400x1000}', '--disable-gpu'] : []
if (process.getuid?.() === 0 || process.env.XXPANG_E2E_NO_SANDBOX === '1') flags.push('--no-sandbox')
const argv = [process.cwd(), ...flags]
const env = script => ({
  ...process.env, XXPANG_CONFIG_DIR: config, XXPANG_NOTES_DIR: join(root, 'notes'), XXPANG_CACHE_DIR: join(root, 'cache'),
  XXPANG_SMOKE_SCREENSHOT: join(root, 'shot.png'), XXPANG_SMOKE_EVAL: script
})
const helpers = `
  const until = async (fn, description) => {
    for(let i=0; i<160; i++) { const value=fn(); if(value) return value; await new Promise(r=>setTimeout(r,50)) }
    throw new Error(description)
  }
  const button = async id => (await until(()=>document.querySelector('button[data-id="'+id+'"]'), 'button '+id)).click()
  const key = (k, shift=false) => window.dispatchEvent(new KeyboardEvent('keydown', { key:k, shiftKey:shift,
    ctrlKey:!navigator.userAgent.includes('Mac OS'), metaKey:navigator.userAgent.includes('Mac OS'), bubbles:true, cancelable:true }))
  const text = () => window.__xxpangView?.state.doc.toString()
  const edit = t => { const v=window.__xxpangView; v.dispatch({changes:{from:0,to:v.state.doc.length,insert:t}}) }
  const use = async label => { const row=await until(()=>[...document.querySelectorAll('.picker [role=option]')].find(x=>x.textContent.includes(label)),label); row.dispatchEvent(new MouseEvent('mousedown',{bubbles:true,cancelable:true})) }
  const drafts = async () => (await window.api.invoke('drafts:list')).value
`
const script = body => '(async()=>{'+helpers+body+'})().catch(e=>({error:String(e),stack:e.stack}))'
function phase(body) {
  const child = spawnSync(electron, argv, { env: env(script(body)), windowsHide:true, timeout:35000, encoding:'utf8' })
  assert.ifError(child.error)
  const report = child.stdout + '\n' + child.stderr
  assert.equal(child.status,0,report)
  assert.match(report,/Smoke script result: "draft-ok"/, report)
}
let running
try {
  for (const d of [config, join(root,'notes'), join(root,'cache')]) mkdirSync(d)
  writeFileSync(doc,disk)
  writeFileSync(join(config,'settings.yaml'),'defaultMode: edit\nautoSave: false\n')
  writeFileSync(join(config,'sessions.yaml'), `workspace: null\nopenFiles: [${JSON.stringify(doc)}]\nactiveFile: ${JSON.stringify(doc)}\n`)
  // Drive actual CodeMirror transactions, then kill the process, bypassing all close prompts.
  let output=''
  running = spawn(electron, argv,{ env:env(script(`
    await until(()=>text()===${JSON.stringify(disk)},'open sample')
    edit(${JSON.stringify(changed)}); key('n')
    await until(()=>text()==='', 'new untitled'); edit(${JSON.stringify(unnamed)})
    return await new Promise(()=>{})
  `)), windowsHide:true, stdio:['ignore','pipe','pipe'] })
  running.stdout.on('data', b=>output+=b); running.stderr.on('data', b=>output+=b)
  const exit = once(running,'exit')
  let ready=false
  for(let i=0;i<260;i++) {
    try { const texts=readdirSync(journal).filter(n=>n.endsWith('.json')).map(n=>JSON.parse(readFileSync(join(journal,n),'utf8')).text); ready=texts.includes(changed)&&texts.includes(unnamed) } catch {}
    if(ready||running.exitCode!==null) break
    await new Promise(r=>setTimeout(r,50))
  }
  assert.ok(ready,'both dirty documents must be journaled before crash\n'+output)
  running.kill('SIGKILL'); await exit; running=null
  assert.equal(readFileSync(doc,'utf8'),disk)
  phase(`
    await button('list'); await use('sample.md'); await button('restore')
    await until(()=>text()===${JSON.stringify(changed)},'restored content')
    if(document.querySelectorAll('.tab-title').length!==2 || ![...document.querySelectorAll('.tab-title')].some(x=>x.textContent.startsWith('恢复-'))) throw new Error('restore did not create independent tab')
    if((await drafts()).length!==1) throw new Error('adoption affected other draft')
    key('w'); await button('discard')
    await until(()=>text()===${JSON.stringify(disk)},'back to untouched original')
    return 'draft-ok'
  `)
  assert.equal(readFileSync(doc,'utf8'),disk)
  assert.equal(readdirSync(journal).filter(n=>n.endsWith('.json')).length,1)
  phase(`
    await button('list'); await use('未命名文档'); await button('discard'); await button('ok')
    for(let i=0;i<100;i++){if(!(await drafts()).length) return 'draft-ok';await new Promise(r=>setTimeout(r,40))}
    throw new Error('explicit discard did not clear draft')
  `)
  assert.equal(readdirSync(journal).filter(n=>n.endsWith('.json')).length,0)
  writeFileSync(join(config,'settings.yaml'),'defaultMode: edit\nautoSave: false\ndraftRecovery: false\n')
  phase(`
    await until(()=>text()===${JSON.stringify(disk)},'open original'); edit('opt-out scratch')
    await new Promise(r=>setTimeout(r,800))
    return 'draft-ok'
  `)
  assert.equal(readdirSync(journal).filter(n=>n.endsWith('.json')).length,0,'disabled recovery must not record dirty text')
  assert.equal(readFileSync(doc,'utf8'),disk)
  writeFileSync(join(config,'settings.yaml'),'defaultMode: edit\nautoSave: false\ndraftRecovery: true\n')
  phase(`
    await until(()=>text()===${JSON.stringify(disk)},'open original'); edit('saved normally')
    await new Promise(r=>setTimeout(r,800)); key('s')
    await until(()=>!document.querySelector('.tab-main .dot'),'clean after save')
    return 'draft-ok'
  `)
  assert.equal(readFileSync(doc,'utf8'),'saved normally')
  assert.equal(readdirSync(journal).filter(n=>n.endsWith('.json')).length,0,'successful save must clear the journal')
  console.log('PASS: opt-out and normal save cleanup; abrupt process death, named + unnamed recovery, separate tab, original unchanged, scoped adoption and explicit discard')
} finally {
  if(running && running.exitCode===null && !running.signalCode) { const stopped=once(running,'exit'); running.kill('SIGKILL'); await stopped }
  rmSync(root,{recursive:true,force:true,maxRetries:5,retryDelay:100})
}
