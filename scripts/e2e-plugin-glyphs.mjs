// Build first, then run using the official Electron runtime. Temporary profile only.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import electron from 'electron'

const root = mkdtempSync(join(tmpdir(), 'xxpang-plugin-glyphs-'))
try {
  const config = join(root, 'config'), folder = join(root, '读写工作区')
  for (const d of [config, folder, join(root, 'notes')]) mkdirSync(d)
  const note = join(folder, '阅读笔记.md')
  writeFileSync(note, '# 阅读笔记\n\n工作区里的插件各有独立的入口。\n\n| 内容 | 说明 |\n| --- | --- |\n| 色彩 | 区分用途，不抢正文 |\n')
  const dark = process.env.XXPANG_GLYPH_DARK === '1'
  const scale = Number(process.env.XXPANG_GLYPH_SCALE || 1)
  for (const dir of ['01 阅读', '02 摘录', '03 手稿']) mkdirSync(join(folder, dir))
  writeFileSync(join(config, 'settings.yaml'),
    'appearance: ' + (dark ? 'dark' : 'light') + '\nlightTheme: sage\ndarkTheme: slate\ndefaultMode: reading\nuiScale: ' + scale + '\n')
  writeFileSync(join(config, 'sessions.yaml'), `workspace: ${JSON.stringify(folder)}\nopenFiles: [${JSON.stringify(note)}]\nactiveFile: ${JSON.stringify(note)}\nsidebarVisible: true\n`)
  async function exercise(capture) {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
    const q = (s) => document.querySelector(s)
    const all = (s) => [...document.querySelectorAll(s)]
    const wait = async (test, message) => {
      for (let i = 0; i < 150; i++) { if (test()) return; await sleep(40) }
      throw new Error(message)
    }
    const ids = ['webview', 'pdf', 'html', 'data', 'graph', 'anchor', 'reading-status']
    const railGlyph = id => q('.ribbon [data-plugin-glyph="' + id + '"]')
    const drawn = el => el?.querySelector('svg g[data-symbol]')?.children.length >= 2
    await wait(() => ids.every(id => drawn(railGlyph(id))) && drawn(railGlyph('notes')), 'local glyphs')
    const marks = [...ids, 'notes'].map(id => [...railGlyph(id).querySelector('g').children]
      .map(node => node.getAttribute('d') ?? node.outerHTML.replace(/ class="[^"]+"/g, '')).join(' '))
    if (new Set(marks).size !== marks.length) throw new Error('module silhouettes must be distinct')
    const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
    const luma = (color) => {
      canvas.clearRect(0, 0, 1, 1)
      canvas.fillStyle = color
      canvas.fillRect(0, 0, 1, 1)
      const lin = v => { const n = v / 255; return n <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4 }
      const [r,g,b] = canvas.getImageData(0, 0, 1, 1).data
      return .2126 * lin(r) + .7152 * lin(g) + .0722 * lin(b)
    }
    for (const id of [...ids, 'notes']) {
      const glyph = railGlyph(id), button = glyph.closest('button'), rect = glyph.getBoundingClientRect()
      if ((id !== 'notes' && !button.matches('[data-plugin-id="' + id + '"]')) || !button.getAttribute('aria-label') ||
           glyph.getAttribute('aria-hidden') !== 'true' || glyph.querySelector('img, image, use')) {
        throw new Error('glyph must be self-contained and keep the accessible control: ' + id)
      }
      if (rect.width < 23 || rect.width > 28) throw new Error('rail graphic at unexpected size')
      const background = luma(getComputedStyle(glyph.querySelector('.face')).fill)
      for (const node of glyph.querySelectorAll('.ink, .detail, .detail-fill')) {
        const css = getComputedStyle(node)
        const foreground = luma(node.classList.contains('detail-fill') ? css.fill : css.stroke)
        const contrast = (Math.max(background, foreground) + .05) / (Math.min(background, foreground) + .05)
        if (contrast < 3) throw new Error('mark lost contrast: ' + id + ' ' + contrast)
      }
    }
    if (capture === 'rail') {
      window.dispatchEvent(new Event('focus'))
      await sleep(150)
      return 'plugin-glyphs-ok'
    }
    q('.ribbon button[aria-label="设置"]').click()
    await wait(() => all('.nav-item').some(x => x.textContent.trim() === '插件'), 'settings plugin tab')
    all('.nav-item').find(x => x.textContent.trim() === '插件').click()
    await wait(() => ids.every(id => drawn(q('.plugin[data-plugin="' + id + '"] [data-plugin-glyph]'))), 'settings uses matching glyphs')
    if (capture === 'settings') return 'plugin-glyphs-ok'
    for (const id of ids) {
      const toggle = q('.plugin[data-plugin="' + id + '"] .switch')
      toggle.click()
      await wait(() => !railGlyph(id), 'disable ' + id)
      toggle.click()
      await wait(() => drawn(railGlyph(id)), 'enable ' + id)
    }
    q('[role="dialog"][aria-label="设置"] button[aria-label="关闭"]').click()
    await wait(() => !q('.workbench[inert]'), 'settings closed')
    await wait(() => document.querySelector('.ribbon [data-plugin-id="graph"]'), 'graph entrance')
    q('.ribbon [data-plugin-id="graph"]').click()
    await wait(() => q('.ribbon [data-plugin-id="graph"][aria-current="page"]'), 'active viewer marked')
    return 'plugin-glyphs-ok'
  }
  const source = '(' + exercise.toString() + ')(' + JSON.stringify(process.env.XXPANG_GLYPH_CAPTURE || '') + ').catch(e=>({failure:String(e),stack:e.stack}))'
  const flags = process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY
    ? ['--ozone-platform=headless', '--screen-info={1400x1000}', '--disable-gpu'] : []
  if (process.getuid?.() === 0 || process.env.XXPANG_E2E_NO_SANDBOX === '1') flags.push('--no-sandbox')
  const result = spawnSync(electron, [process.cwd(), ...flags, folder], {
    encoding: 'utf8', timeout: 75000, windowsHide: true,
    env: { ...process.env, XXPANG_CONFIG_DIR: config, XXPANG_CACHE_DIR: join(root, 'cache'), XXPANG_NOTES_DIR: join(root, 'notes'),
      XXPANG_SMOKE_SCREENSHOT: process.env.XXPANG_GLYPH_SCREENSHOT || join(root, 'shot.png'), XXPANG_SMOKE_EVAL: source }
  })
  const report = result.stdout + '\n' + result.stderr
  assert.ifError(result.error)
  assert.equal(result.status, 0, report)
  assert.match(report, /Smoke script result: "plugin-glyphs-ok"/, report)
  console.log('PASS: original offline SVGs, size and contrast, seven switches and active viewer')
} finally {
  rmSync(root, { recursive: true, force: true, maxRetries: 6, retryDelay: 100 })
}
