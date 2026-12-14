// After npm run build: node scripts/e2e-outline-layout.mjs
// Check the real outline, filesystem backlinks, scrolling and footer at different UI scales.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import electron from 'electron'

const root = mkdtempSync(join(tmpdir(), 'xxpang-outline-layout-'))
try {
  const folder = join(root, 'workspace')
  const config = join(root, 'config')
  for (const dir of [folder, config, join(root, 'notes')]) mkdirSync(dir)
  const files = ['No links', 'Many links'].map((name) => join(folder, name + '.md'))
  const content = Array.from({ length: 300 }, (_, i) => `## Outline heading ${i + 1}\n\nParagraph ${i + 1}.\n`).join('\n')
  for (const file of files) writeFileSync(file, content)
  writeFileSync(join(folder, 'Index.md'), Array.from({ length: 75 }, (_, i) => `${i + 1}. [[Many links]]`).join('\n'))
  writeFileSync(join(config, 'sessions.yaml'), [
    'workspace: ' + JSON.stringify(folder), 'openFiles: ' + JSON.stringify(files), 'activeFile: ' + JSON.stringify(files[0]),
    'outlineVisible: true', 'outlineWidth: 246', 'sidebarVisible: false'
  ].join('\n'))
  writeFileSync(join(config, 'settings.yaml'), 'uiScale: 1\nautoSave: false\n')
  // This function is serialized into the app's unpackaged smoke renderer.
  async function exercise() {
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
    const q = (selector) => document.querySelector(selector)
    const wait = async (probe) => { for (let i = 0; i < 120; i++) { if (probe()) return; await sleep(50) } throw new Error('Timed out: ' + probe + '; tab=' + q('.tab.selected .tab-title')?.textContent + '; panel=' + q('.backlinks')?.textContent?.slice(0,130) + '; count=' + document.querySelectorAll('.backlinks .link').length) }
    const frames = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const ensureOpen = async () => {
      if (!q('.outline')) window.dispatchEvent(new KeyboardEvent('keydown', { key: '1', code: 'Digit1', ctrlKey: true, altKey: true, cancelable: true }))
      await wait(() => document.querySelectorAll('.outline nav .item').length === 300)
    }
    const checks = []
    for (const [factor, tabTitle] of [[1, 'No links.md'], [1, 'Many links.md'], [1.5, 'Many links.md'], [2, 'Many links.md'], [1.5, 'No links.md']]) {
      const reply = await window.api.invoke('settings:update', { uiScale: factor })
      if (!reply.ok) throw new Error('Failed to set UI scale')
      // Simulate the central CSS viewport of a 360-DIP-high window at 200%.
      q('.app').style.height = factor === 2 ? '180px' : ''
      await frames()
      const button = [...document.querySelectorAll('.tab-main')].find((b) => b.querySelector('.tab-title')?.textContent === tabTitle)
      if (!button) throw new Error('Test tab not found: ' + tabTitle)
      if (!button.closest('.tab')?.classList.contains('selected')) button.click()
      await ensureOpen()
      const many = tabTitle.startsWith('Many')
      await wait(() => many ? document.querySelectorAll('.backlinks .link').length === 75 : Boolean(q('.backlinks .empty')))
      await frames()
      const nav = q('.outline nav'), links = q('.backlinks .links'), title = q('.backlinks .title')
      const box = (el) => el.getBoundingClientRect()
      const footer = box(q('.statusbar')), header = box(title), section = box(q('.backlinks')), body = box(links)
      const caption = document.createRange()
      caption.selectNodeContents(title)
      const label = caption.getBoundingClientRect()
      const values = { scale: factor, links: many ? 75 : 0, floating: !!q('.outline-floating'), paneHeight: box(q('.content')).height, headerBottom: +label.bottom.toFixed(1), footerTop: +footer.top.toFixed(1), linksHeight: links.clientHeight }
      if (label.bottom > footer.top + 0.5 || header.bottom > section.bottom + 0.5 || body.bottom > footer.top + 0.5 ||
          section.bottom > footer.top + 0.5 || body.top < header.bottom - 0.5 || links.clientHeight < 12)
        throw new Error('Backlink content outside bounds: ' + JSON.stringify(values))
      if (!document.elementFromPoint(label.x + 1, label.top + label.height / 2)?.closest('.backlinks .title'))
        throw new Error('Backlink title is obscured')
      const before = box(title).top
      nav.scrollTop = nav.scrollHeight
      if (nav.scrollTop <= 0 || Math.abs(before - box(title).top) > 1) throw new Error('Headings must scroll independently')
      if (many) {
        const pos = nav.scrollTop
        links.scrollTop = links.scrollHeight
        if (links.scrollTop <= 0 || box(links.lastElementChild).bottom > body.bottom + 1 || nav.scrollTop !== pos) throw new Error('Last backlink unreachable')
      }
      links.scrollTop = nav.scrollTop = 0
      checks.push(values)
    }
    // Leave an ordinary docked window for the optional visual reference.
    await window.api.invoke('settings:update', { uiScale: 1 })
    await ensureOpen()
    await frames()
    return checks
  }
  const script = '(' + exercise.toString() + ')().catch(error => ({ failure: String(error) }))'
  const flags = process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY
    ? ['--ozone-platform=headless', '--screen-info={1400x1000}', '--disable-gpu'] : []
  if (process.getuid?.() === 0 || process.env.XXPANG_E2E_NO_SANDBOX === '1') flags.push('--no-sandbox')
  const result = spawnSync(electron, [process.cwd(), ...flags, folder], {
    encoding: 'utf8', timeout: 60000, windowsHide: true,
    env: { ...process.env, XXPANG_CONFIG_DIR: config, XXPANG_CACHE_DIR: join(root, 'cache'), XXPANG_NOTES_DIR: join(root, 'notes'),
      XXPANG_SMOKE_SCREENSHOT: process.env.XXPANG_LAYOUT_SCREENSHOT || join(root, 'shot.png'), XXPANG_SMOKE_EVAL: script }
  })
  assert.ifError(result.error)
  assert.equal(result.status, 0, result.stdout + result.stderr)
  const report = JSON.parse(result.stdout.match(/^Smoke script result: (.+)$/m)?.[1] ?? 'null')
  assert.ok(Array.isArray(report) && report.length === 5, JSON.stringify(report))
  console.log('PASS: outline/empty and populated backlinks/status bar at 100%, 150% and 200%', JSON.stringify(report))
} finally {
  rmSync(root, { recursive: true, force: true, maxRetries: 6, retryDelay: 100 })
}
