// After npm run build: node scripts/e2e-pdf-excerpt.mjs
// A real two-page PDF, two real tabs, and a disposable workspace. No user data.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import electron from 'electron'

function pdf() {
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Count 2 /Kids [3 0 R 5 0 R] >>']
  for (const [i, line] of ['First page only', 'Second page excerpt'].entries()) {
    const stream = 'BT /F1 14 Tf 50 740 Td (' + line + ') Tj ET'
    objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 7 0 R >> >> /Contents ' + (4 + i * 2) + ' 0 R >>',
      '<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream')
  }
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')
  let doc = '%PDF-1.4\n'
  const offsets = []
  objects.forEach((obj, i) => { offsets.push(doc.length); doc += (i + 1) + ' 0 obj\n' + obj + '\nendobj\n' })
  const start = doc.length
  return doc + 'xref\n0 8\n0000000000 65535 f \n' + offsets.map((n) => String(n).padStart(10,'0') + ' 00000 n \n').join('') +
    'trailer\n<< /Size 8 /Root 1 0 R >>\nstartxref\n' + start + '\n%%EOF\n'
}

async function exercise() {
  const q = (s) => document.querySelector(s)
  const wait = async (f) => {
    for (let i = 0; i < 150; i++) { if (f()) return; await new Promise((r) => setTimeout(r, 60)) }
    throw new Error('Timed out: ' + String(f) + '; tab=' + q('.tab.selected')?.textContent + '; pdf error=' + q('.pdf .error')?.textContent + '; alerts=' + q('[role=alertdialog]')?.textContent)
  }
  const activePdf = () => q('.pdf:not(.hidden)')
  const page = () => activePdf()?.querySelector('[aria-label="页码"]')?.value
  const span = (p) => [...(activePdf()?.querySelectorAll('[data-page-number="' + p + '"] .textLayer span') ?? [])].find((s) => s.textContent?.includes(p === 1 ? 'First page only' : 'Second page excerpt'))
  const action = () => activePdf()?.querySelector('[aria-label="摘录到笔记"]')
  function select(start, end = start) {
    const range = new Range()
    range.setStart(start.firstChild, 0)
    range.setEnd(end.firstChild, end.firstChild.textContent.length)
    const s = window.getSelection()
    s.removeAllRanges()
    s.addRange(range)
  }
  async function target(name, newName) {
    select(span(2))
    await wait(() => action() && !action().disabled)
    action().click()
    const option = () => [...document.querySelectorAll('.picker .result')].find((r) => r.querySelector('.label')?.textContent?.includes(name))
    await wait(() => option())
    option().dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }))
    if (newName) {
      await wait(() => q('#prompt-input'))
      const input = q('#prompt-input')
      input.value = newName
      input.dispatchEvent(new Event('input', { bubbles: true }))
      q('form.prompt').requestSubmit()
    }
    await wait(() => q('.choice[data-id="end"]'))
    if (!q('.choice').parentElement.parentElement.textContent.includes('第 2 页')) throw new Error('Wrong citation page in preview')
  }
  await wait(() => span(1))
  if (!action().disabled) throw new Error('An excerpt needs a real selection')
  // A single input event must search the complete text, without requiring Enter
  // or an extra character. A cross-page match must move the viewport as well.
  activePdf().querySelector('[aria-label="查找"]').click()
  await wait(() => activePdf()?.querySelector('.find input'))
  const search = activePdf().querySelector('.find input')
  search.value = 'Second page excerpt'
  search.dispatchEvent(new Event('input', { bubbles: true }))
  await wait(() => activePdf()?.querySelector('.find .count')?.textContent.trim() === '1 / 1' && page() === '2')
  search.value = 'absent-in-document'
  search.dispatchEvent(new Event('input', { bubbles: true }))
  await wait(() => activePdf()?.querySelector('.find .count')?.textContent.trim() === '无结果')
  search.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape', bubbles:true}))
  await wait(() => !activePdf()?.querySelector('.find input'))
  activePdf().querySelector('[aria-label="上一页"]').click()
  await wait(() => page() === '1')
  activePdf().querySelector('[aria-label="下一页"]').click()
  await wait(() => span(2) && page() === '2')
  if (span(1)) {
    select(span(2))
    await wait(() => !action().disabled)
    select(span(1), span(2))
    await wait(() => action().disabled)
  }
  await target('Notebook.md')
  q('.choice[data-id="cancel"]').click()
  await wait(() => !q('.choice'))
  await target('Notebook.md')
  q('.choice[data-id="end"]').click()
  const doc = () => window.__xxpangView?.state.doc.toString()
  await wait(() => doc()?.includes('#page=2'))
  const expected = 'Keep original.\n\n> Second page excerpt\n>\n> 来源：'
  if (!doc().startsWith(expected) || !doc().includes('](Paper%20%23%281%29.pdf#page=2)') || doc().split('Second page excerpt').length !== 2)
    throw new Error('Incorrect note: ' + doc())
  // Put the previously open PDF back on p1 so the backlink must genuinely navigate.
  const selectTab = (part) => [...document.querySelectorAll('.tab-main')].find((el) => el.textContent.includes(part)).click()
  selectTab('Paper #')
  await wait(() => activePdf())
  activePdf().querySelector('[aria-label="上一页"]').click()
  await wait(() => page() === '1')
  selectTab('Notebook.md')
  const link = () => [...document.querySelectorAll('.cm-lp-link')].find((el) => el.textContent.includes('第 2 页'))
  await wait(() => link())
  link().scrollIntoView({ block: 'center' })
  const rect = link().getBoundingClientRect()
  link().dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, ctrlKey: true, clientX: rect.x + rect.width / 2, clientY: rect.y + rect.height / 2, button: 0 }))
  await wait(() => activePdf() && page() === '2')
  activePdf().querySelector('[aria-label="上一页"]').click()
  await wait(() => page() === '1')
  await new Promise((r) => setTimeout(r, 150))
  if (page() !== '1') throw new Error('Backlink locked PDF navigation')
  activePdf().querySelector('[aria-label="下一页"]').click()
  await wait(() => span(2) && page() === '2')
  await target('在工作区新建摘录笔记', 'Notebook.md')
  q('.choice[data-id="end"]').click()
  await wait(() => document.body.innerText.includes('already exists'))
  if (!activePdf()) throw new Error('A failed exclusive create changed the active tab')
  await target('在工作区新建摘录笔记', 'Fresh')
  q('.choice[data-id="end"]').click()
  await wait(() => q('.tab.selected .tab-title')?.textContent === 'Fresh.md' && doc()?.includes('#page=2'))
  selectTab('Paper #')
  await wait(() => span(2))
  await target('新建未命名草稿')
  q('.choice[data-id="end"]').click()
  await wait(() => q('.tab.selected .tab-title')?.textContent?.startsWith('Untitled') && doc()?.includes('来源：'))
  if (doc().includes('#page=') || doc().includes('workspace') || !doc().endsWith(' · 第 2 页\n')) throw new Error('Scratch disclosed a path')
  return { quote: true, cancellation: true, backlink: true, navigation: true, scratch: true, exclusiveCreate: true }
}

const root = mkdtempSync(join(tmpdir(), 'xxpang-pdf-excerpt-'))
try {
  const folder = join(root,'workspace'), config = join(root,'config'), notes = join(root,'notes')
  for (const dir of [folder, config, notes]) mkdirSync(dir)
  const source = join(folder, 'Paper #(1).pdf'), note = join(folder, 'Notebook.md')
  writeFileSync(source, pdf()); writeFileSync(note, 'Keep original.\n')
  writeFileSync(join(config, 'sessions.yaml'), 'workspace: ' + JSON.stringify(folder) + '\nopenFiles: ' + JSON.stringify([note,source]) + '\nactiveFile: ' + JSON.stringify(source))
  writeFileSync(join(config, 'settings.yaml'), 'autoSave: false\npluginPdf: true\ndefaultMode: reading\n')
  const args = process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY ? ['--ozone-platform=headless','--screen-info={1400x1000}','--disable-gpu'] : []
  if (process.getuid?.() === 0 || process.env.XXPANG_E2E_NO_SANDBOX === '1') args.push('--no-sandbox')
  const result = spawnSync(electron, [process.cwd(), ...args, folder], {
    encoding: 'utf8', timeout: 60000, windowsHide: true,
    env: { ...process.env, XXPANG_CONFIG_DIR: config, XXPANG_CACHE_DIR: join(root,'cache'), XXPANG_NOTES_DIR: notes,
      XXPANG_SMOKE_SCREENSHOT: join(root,'shot.png'), XXPANG_SMOKE_EVAL: '(' + exercise.toString() + ')().catch(e=>({error:String(e)}))' }
  })
  assert.ifError(result.error)
  assert.equal(result.status, 0, result.stdout + result.stderr)
  const report = JSON.parse(result.stdout.match(/^Smoke script result: (.+)$/m)?.[1] ?? 'null')
  assert.deepEqual(report, { quote: true, cancellation: true, backlink: true, navigation: true, scratch: true, exclusiveCreate: true }, JSON.stringify(report))
  assert.equal(readFileSync(note, 'utf8'), 'Keep original.\n', 'Auto-save off: never modify disk before explicit save.')
  assert.equal(readFileSync(join(folder, 'Fresh.md'), 'utf8'), '', 'A new file is created explicitly; its excerpt follows normal save rules.')
  console.log('PASS: live cross-page PDF search, real PDF selection, excerpt cancellation and insertion, relative backlink, free page navigation')
} finally { rmSync(root, {recursive:true,force:true,maxRetries:5,retryDelay:100}) }
