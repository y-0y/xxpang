// Run after npm run build: node scripts/e2e-save-history.mjs
// The real main process and renderer preload work on a disposable workspace.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import electron from 'electron'

const root = mkdtempSync(join(tmpdir(), 'xxpang-save-history-'))
try {
  for (const dir of ['config', 'cache', 'notes', 'work', 'work/original', 'work/destination', 'work/copies']) {
    mkdirSync(join(root, dir))
  }
  const doc = join(root, 'work', 'original', 'before.md')
  const renamed = join(root, 'work', 'original', 'after.md')
  const moved = join(root, 'work', 'destination', 'original', 'after.md')
  const copied = join(root, 'work', 'copies', 'after.md')
  const original = '\ufeff原文\r\n'
  const after = '新版\n第二行\n'
  writeFileSync(doc, original)
  const fixture = {
    doc, renamed, moved, copied, after,
    folder: join(root, 'work', 'original'), dest: join(root, 'work', 'destination'),
    copyDest: join(root, 'work', 'copies')
  }
  const script = `(async () => {
    const p = ${JSON.stringify(fixture)}
    const assert = (ok, message) => { if (!ok) throw new Error(message) }
    const call = async (channel, ...args) => {
      const reply = await window.api.invoke(channel, ...args)
      assert(reply.ok, channel + ': ' + JSON.stringify(reply))
      return reply.value
    }
    const file = await call('fs:read', p.doc)
    const req = { path: p.doc, text: p.after, eol: file.eol, bom: file.bom, expectedMtimeMs: file.mtimeMs, overwrite: false }
    assert((await call('fs:write', { ...req, expectedMtimeMs: 0 })).status === 'conflict', 'stale version was not rejected')
    assert((await call('fs:write', req)).status === 'saved', 'save failed')
    await call('history:record', p.doc, '原文\\n', p.after)
    const originalHistory = await call('history:list', p.doc)
    assert(originalHistory.length === 2, 'original history missing')
    assert(await call('fs:rename', p.doc, 'after.md') === p.renamed, 'rename failed')
    assert((await call('history:list', p.doc)).length === 0, 'old path still has history')
    assert((await call('history:list', p.renamed)).length === 2, 'rename lost history')
    await call('fs:move', p.folder, p.dest)
    assert((await call('history:list', p.renamed)).length === 0, 'old directory still has history')
    const finalHistory = await call('history:list', p.moved)
    assert(finalHistory.length === 2, 'folder move lost history')
    assert(await call('history:read', p.moved, finalHistory[0].id) === p.after, 'current snapshot changed')
    assert(await call('history:read', p.moved, finalHistory[1].id) === '原文\\n', 'original snapshot changed')
    assert(await call('fs:move', p.moved, p.copyDest, { copy: true }) === p.copied, 'file copy failed')
    assert((await call('history:list', p.copied)).length === 0, 'copy took existing history')
    assert((await call('history:list', p.moved)).length === 2, 'copy removed source history')
    return 'xxpang-save-history-ok'
  })().catch(error => ({ failure: String(error), stack: error.stack }))`
  const flags = process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY
    ? ['--ozone-platform=headless', '--screen-info={1400x1000}', '--disable-gpu']
    : []
  if (process.getuid?.() === 0 || process.env.XXPANG_E2E_NO_SANDBOX === '1') flags.push('--no-sandbox') // Isolated test only, never used by the app.
  const child = spawnSync(electron, [...flags, process.cwd()], {
    encoding: 'utf8', timeout: 30000, windowsHide: true,
    env: {
      ...process.env,
      XXPANG_SMOKE_SCREENSHOT: join(root, 'shot.png'),
      XXPANG_CONFIG_DIR: join(root, 'config'),
      XXPANG_CACHE_DIR: join(root, 'cache'),
      XXPANG_NOTES_DIR: join(root, 'notes'),
      XXPANG_SMOKE_EVAL: script
    }
  })
  const report = child.stdout + '\n' + child.stderr
  assert.ifError(child.error)
  assert.equal(child.status, 0, 'Electron exit signal: ' + child.signal + '\n' + report)
  assert.match(report, /Smoke script result: "xxpang-save-history-ok"/, report)
  for (const path of [moved, copied]) assert.equal(readFileSync(path, 'utf8'), '\ufeff新版\r\n第二行\r\n')
  assert.deepEqual(readdirSync(join(root, 'work', 'destination', 'original')), ['after.md'])
  console.log('PASS: save, conflict handling, BOM/CRLF, version history after rename/move, copy isolation')
} finally {
  rmSync(root, { recursive: true, force: true, maxRetries: 6, retryDelay: 100 })
}
