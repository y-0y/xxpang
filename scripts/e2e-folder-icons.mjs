// Real Electron; throwaway vault and independent config/cache/notes. Run after npm run build.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import electron from 'electron'
import { parse } from 'yaml'

const root = mkdtempSync(join(tmpdir(), 'xxpang-folder-icons-'))
const vault = join(root, '资料库'), config = join(root, 'config')
const key = path => path.replaceAll('/', '\\').toLowerCase()
const snapshot = () => parse(readFileSync(join(config, 'sessions.yaml'), 'utf8')).folderIcons

async function exercise(phase) {
  const q = s => document.querySelector(s)
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
  const until = async (fn, name) => {
    for (let i = 0; i < 70; i++) { const result = fn(); if (result) return result; await wait(80) }
    throw Error('Timed out: ' + name)
  }
  const expect = (condition, name) => { if (!condition) throw Error(name) }
  const rows = () => Array.from(document.querySelectorAll('.tree .row[data-kind="dir"]'))
  const row = name => rows().find(r => r.querySelector('.name')?.textContent.trim() === name)
  const icon = name => row(name)?.querySelector('.kind')?.dataset.icon ?? 'folder'
  const input = (el, val) => { el.value = val; el.dispatchEvent(new Event('input', { bubbles:true })) }
  const target = phase === 'reset' || phase === 'finish' ? '已改名' : '01 资料'
  await until(() => row(target), target)
  const menu = async (label) => {
    const targetRow = row(target), box = targetRow.getBoundingClientRect()
    targetRow.dispatchEvent(new MouseEvent('contextmenu', {bubbles:true,cancelable:true,clientX:box.left+20,clientY:box.top+8}))
    ;(await until(() => [...document.querySelectorAll('.menu button')].find(b => b.textContent.includes(label)), label)).click()
  }
  const picker = async () => {
    await menu('选择文件夹图标')
    return until(() => q('dialog.icon-picker[open]'), 'open picker')
  }
  if (phase === 'choose' || phase === 'preview') {
    expect(icon(target) === 'book', 'legacy icon was not retained')
    await until(() => row('子资料 B'), 'expanded folder restored')
    for (const level of ['1','2']) {
      const peers = rows().filter(r => r.getAttribute('aria-level') === level)
      const initial = peers.map(r => r.querySelector('.kind').dataset.icon)
      expect(initial.length >= 2 && initial.every(Boolean) && new Set(initial).size === initial.length, 'distinct default sibling icons: ' + level)
    }
    let sheet = await picker()
    const button = key => sheet.querySelector('[data-action="' + key + '"]')
    expect(sheet.querySelectorAll('[data-choice]').length === 20 && button('apply').disabled, 'initial catalogue/current choice')
    const plates = [...sheet.querySelectorAll('[data-choice]')].map(choice => {
      const glyph = choice.querySelector('.tree-glyph')
      expect(glyph.querySelector('[data-emblem]')?.dataset.emblem === choice.dataset.choice, 'chooser uses saved design')
      expect(!glyph.querySelector('.folder-back, .folder-front, .folder-seam'), 'no folder casing around custom art')
      const body = glyph.querySelector('.symbol-body')
      const bounds = body?.getBBox()
      expect(bounds && bounds.width >= 12 && bounds.height >= 11.9 && bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= 24 && bounds.y + bounds.height <= 24, 'legible unframed silhouette: ' + choice.dataset.choice)
      for (const layer of ['.symbol-facet', '.symbol-inlay', '.symbol-cut']) {
        const path = glyph.querySelector(layer)
        const extent = path?.getBBox()
        expect(extent && extent.width > 0 && extent.height > 0 && extent.x >= 0 && extent.y >= 0 &&
          extent.x + extent.width <= 24 && extent.y + extent.height <= 24, 'art stays inside viewBox: ' + choice.dataset.choice + layer)
      }
      return body.getAttribute('d')
    })
    expect(new Set(plates).size === 20, 'all choices differ in silhouette')
    expect(sheet.querySelector('.preview .symbol-body').getAttribute('d') === row(target).querySelector('.symbol-body').getAttribute('d'), 'tree and preview share the design')
    const cells = [...sheet.querySelectorAll('[data-choice]')]
    const nextRow = cells.find(cell => cell.offsetTop > cells[0].offsetTop)
    expect(nextRow && nextRow.offsetLeft === cells[0].offsetLeft, 'grid rows align')
    cells[0].focus()
    cells[0].dispatchEvent(new KeyboardEvent('keydown', { key:'ArrowDown', bubbles:true, cancelable:true }))
    expect(document.activeElement === nextRow && button('apply').disabled, 'move one visual row without choosing')
    sheet.querySelector('[data-choice="pen"]').dispatchEvent(new MouseEvent('mouseover', {bubbles:true}))
    expect(button('apply').disabled, 'hover must not even change the draft')
    button('random').click()
    await until(() => !button('apply').disabled, 'new random preview')
    expect(icon(target) === 'book', 'preview leaked into tree')
    button('cancel').click()
    await until(() => !q('dialog.icon-picker'), 'cancel')
    expect(icon(target) === 'book', 'cancel mutated tree')
    sheet = await picker()
    if (phase === 'preview') {
      sheet.querySelector('[data-choice="pen"]').click()
      await wait(150)
      return phase
    }
    const search = sheet.querySelector('input')
    input(search, 'xyz-unmatched')
    await until(() => sheet.querySelector('.empty button'), 'empty search')
    sheet.querySelector('.empty button').click()
    input(search, 'CaMeRa')
    const camera = await until(() => sheet.querySelectorAll('[data-choice]').length === 1 && sheet.querySelector('[data-choice="camera"]'), 'English search')
    search.dispatchEvent(new KeyboardEvent('keydown', {key:'ArrowDown', bubbles:true,cancelable:true}))
    expect(document.activeElement === camera, 'search → keyboard choices')
    camera.click()
    await until(() => !button('apply').disabled, 'camera preview')
    button('apply').click()
    await until(() => icon(target) === 'camera', 'applied explicit choice')
  } else if (phase === 'rename') {
    expect(icon(target) === 'camera', 'choice did not survive a restart')
    await until(() => row('04 新目录'), 'newly arrived folder')
    const otherIcons = rows().filter(r => r.getAttribute('aria-level') === '1' && r !== row('04 新目录')).map(r => r.querySelector('.kind').dataset.icon)
    expect(icon('04 新目录') !== 'folder' && !otherIcons.includes(icon('04 新目录')), 'new folder should avoid its siblings')
    await menu('重命名')
    const prompt = await until(() => q('#prompt-input'), 'rename prompt')
    input(prompt, '已改名')
    await wait(60)
    prompt.closest('form').requestSubmit()
    await until(() => row('已改名') && icon('已改名') === 'camera', 'renamed folder with its choice')
  } else if (phase === 'reset') {
    expect(icon(target) === 'camera', 'renamed icon not persisted')
    const sheet = await picker()
    sheet.querySelector('[data-action="default"]').click()
    await until(() => !sheet.querySelector('[data-action="apply"]').disabled, 'preview default')
    expect(sheet.querySelector('.preview .folder-back') && !sheet.querySelector('.preview [data-emblem]'), 'plain preview restores canonical folder')
    expect(icon(target) === 'camera', 'reset must wait for apply')
    sheet.querySelector('[data-action="apply"]').click()
    await until(() => icon(target) === 'folder', 'default applied')
  } else {
    expect(icon(target) === 'folder' && row(target).querySelector('.folder-seam'), 'reset retains ordinary closed folder')
    row(target).click()
    await until(() => row(target).querySelector('.folder-front'), 'ordinary open folder')
  }
  await wait(950) // wait out the actual debounced session save
  return phase
}

try {
  for (const dir of [vault, config, join(root, 'notes'), ...['01 资料','02 摘录','03 索引'].map(n => join(vault,n))]) mkdirSync(dir)
  const expanded = join(vault, '03 索引')
  for (const name of ['子资料 A','子资料 B']) mkdirSync(join(expanded, name))
  writeFileSync(join(vault, '导航.md'), '# 导航\n')
  const oldKey = key(join(vault, '01 资料')), newKey = key(join(vault, '已改名'))
  writeFileSync(join(config, 'sessions.yaml'), JSON.stringify({workspace:vault,expandedDirs:[expanded],sidebarVisible:true,folderIcons:{[oldKey]:'book'}}))
  const flags = process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY
    ? ['--ozone-platform=headless', '--screen-info={1400x1000}', '--disable-gpu'] : []
  if (process.getuid?.() === 0 || process.env.XXPANG_E2E_NO_SANDBOX === '1') flags.push('--no-sandbox')
  for (const phase of [...(process.env.XXPANG_FOLDER_ICON_SCREENSHOT ? ['preview'] : []),'choose','rename','reset','finish']) {
    if (phase === 'rename') mkdirSync(join(vault, '04 新目录'))
    const result = spawnSync(electron, [process.cwd(), ...flags], {encoding:'utf8', timeout:50000, windowsHide:true,
      env:{...process.env, XXPANG_CONFIG_DIR:config, XXPANG_CACHE_DIR:join(root,'cache'), XXPANG_NOTES_DIR:join(root,'notes'),
        XXPANG_SMOKE_SCREENSHOT:phase === 'preview' ? process.env.XXPANG_FOLDER_ICON_SCREENSHOT : join(root,'shot.png'), XXPANG_SMOKE_EVAL:'('+exercise.toString()+')('+JSON.stringify(phase)+').catch(e => ({error:String(e),stack:e.stack}))'}})
    assert.ifError(result.error)
    const log = result.stdout + result.stderr
    assert.equal(result.status, 0, log)
    assert.ok(log.includes('Smoke script result: '+JSON.stringify(phase)), log)
    if (phase === 'preview') continue
    const icons = snapshot()
    assert.equal(phase === 'choose' ? icons[oldKey] : icons[newKey], phase === 'choose' || phase === 'rename' ? 'camera' : 'folder')
    if (phase !== 'choose') assert.equal(icons[oldKey], undefined)
    console.log('PASS: folder icon', phase)
  }
} finally { rmSync(root, { recursive:true, force:true, maxRetries:5, retryDelay:100 }) }
