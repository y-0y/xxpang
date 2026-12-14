// Real Electron, same isolated profile across boots. No contents or caches from a real user.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import electron from 'electron'

const root = mkdtempSync(join(tmpdir(), 'xxpang-resume-'))
try {
  const workspace = join(root, '资料'), config = join(root, 'config'), notes = join(root, 'notes')
  for (const dir of [workspace, config, notes]) mkdirSync(dir)
  const name = '长篇读本.md', other = '短笺.md', note = join(workspace, name)
  const body = '# 长篇读本\n\n' + Array.from({ length: 640 }, (_, i) => i === 60 ? '## 指定章节' : `第 ${i} 段的阅读笔记。`).join('\n')
  writeFileSync(note, body)
  writeFileSync(join(workspace, other), '# 短笺\n\n[[长篇读本#指定章节|阅读指定章节]]\n')
  async function exercise(name, other, phase) {
    const wait = async (probe, label) => {
      for (let i = 0; i < 140; i++) {
        if (probe()) return
        await new Promise(r => setTimeout(r, 40))
      }
      throw new Error(label)
    }
    const view = () => window.__xxpangView, key = 'xxpang.md.reading-positions.v1'
    const record = () => JSON.parse(localStorage.getItem(key) || '[]').find(e => e.path.endsWith(name))
    const line = () => {
      const v = view()
      return v.state.doc.lineAt(v.lineBlockAtHeight(Math.max(0, v.scrollDOM.scrollTop - v.documentPadding.top + 1)).from).number
    }
    const near = (where, target) => Math.abs(where - target) <= 3
    const row = n => [...document.querySelectorAll('.tree .row')].find(el => el.querySelector('.name')?.textContent === n)
    const selected = () => document.querySelector('.tab.selected .tab-title')?.textContent
    const scrollTo = n => { const v = view(); v.scrollDOM.scrollTop = v.lineBlockAt(v.state.doc.line(n).from).top + v.documentPadding.top }
    await wait(() => selected() === name && row(other) && view()?.state.doc.lines >= 640, 'open fixture')
    if (phase === 'stale' || phase === 'off') {
      await new Promise(r => setTimeout(r, 180))
      if (!near(line(), 1)) throw new Error(phase + ' restored unexpectedly at ' + line())
      if (phase === 'off') {
        scrollTo(300)
        await new Promise(r => setTimeout(r, 800))
        if (localStorage.getItem(key) !== null) throw new Error('opt-out retained or created history')
      }
      return 'resume-ok'
    }
    if (phase === 'restart') {
      await wait(() => near(line(), 400), 'resume after restarting; got ' + line())
      return 'resume-ok'
    }
    scrollTo(240)
    await wait(() => near(record()?.line, 240), 'record viewport rather than caret (or file contents)')
    document.querySelector('.tab.selected .tab-close').click()
    await wait(() => selected() !== name, 'closed the long note')
    row(other).click()
    await wait(() => selected() === other && near(line(), 1), 'different saved note starts at beginning')
    row(name).click()
    await wait(() => selected() === name && near(line(), 240), 'restore on reopen')
    if (view().state.selection.main.head !== 0) throw new Error('resume should not move caret')
    document.querySelector('.tab.selected .tab-close').click()
    await wait(() => selected() === other && document.querySelector('.cm-lp-wikilink'), 'back to linked note')
    const link = document.querySelector('.cm-lp-wikilink'), bounds = link.getBoundingClientRect()
    link.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0,
      clientX: bounds.left + Math.min(bounds.width / 2, 10), clientY: bounds.top + bounds.height / 2 }))
    await wait(() => selected() === name && view().state.doc.lineAt(view().state.selection.main.head).text.includes('指定章节') &&
      near(line(), 63), 'explicit heading destination beats stored line 240')
    scrollTo(400)
    await wait(() => near(record()?.line, 400), 'persist second viewport')
    return 'resume-ok'
  }
  const flags = process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY
    ? ['--ozone-platform=headless', '--screen-info={1400x1000}', '--disable-gpu'] : []
  if (process.getuid?.() === 0 || process.env.XXPANG_E2E_NO_SANDBOX === '1') flags.push('--no-sandbox')
  for (const phase of ['first', 'restart', 'stale', 'off']) {
    writeFileSync(join(config, 'settings.yaml'), JSON.stringify({ defaultMode: 'reading', rememberReadingPosition: phase !== 'off' }))
    writeFileSync(join(config, 'sessions.yaml'), JSON.stringify({workspace, openFiles: [note], activeFile: note, sidebarVisible: true}))
    if (phase === 'stale') writeFileSync(note, body + '\n外部更新！')
    const script = '(' + exercise.toString() + ')(' + [name, other, phase].map(x => JSON.stringify(x)).join(',') + ').catch(e=>({failure:String(e),stack:e.stack}))'
    const run = spawnSync(electron, [process.cwd(), ...flags, workspace], { encoding: 'utf8', timeout: 50000, env: {
      ...process.env, XXPANG_CONFIG_DIR: config, XXPANG_CACHE_DIR: join(root, 'cache'), XXPANG_NOTES_DIR: notes,
      XXPANG_SMOKE_SCREENSHOT: join(root, phase + '.png'), XXPANG_SMOKE_EVAL: script
    }})
    const report = run.stdout + '\n' + run.stderr
    assert.ifError(run.error); assert.equal(run.status, 0, report)
    assert.match(report, /Smoke script result: "resume-ok"/, phase + '\n' + report)
    assert.equal(readFileSync(note, 'utf8'), phase === 'first' || phase === 'restart' ? body : body + '\n外部更新！')
    console.log('PASS reading resume: ' + phase)
  }
} finally { rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) }
