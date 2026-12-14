// Build first. Exercise the route layout with a realistic zoom and settings profile.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import electron from 'electron'

const pages = {
  appearance: ['mode', 'theme', 'accent', 'scale', 'tree'],
  background: ['wallpaper', 'glass'],
  typography: ['fonts', 'spacing', 'tables', 'code'],
  editor: ['opening', 'writing'],
  files: ['saving', 'recovery', 'folders'],
  shortcuts: ['global-keys', 'markup-keys'],
  plugins: ['plugins', 'plugin-webview', 'plugin-pdf', 'plugin-html', 'plugin-data', 'plugin-document-tasks', 'plugin-graph', 'plugin-reading-status', 'plugin-anchor'],
  advanced: ['config']
}

async function tour(pages, capture) {
  const q = (selector) => document.querySelector(selector)
  const option = (section) => q('.nav-item[data-section="' + section + '"]')
  const select = () => q('.section-select')
  const wait = async (probe, reason) => {
    for (let i = 0; i < 150; i++) {
      const value = probe()
      if (value) return value
      await new Promise(r => setTimeout(r, 40))
    }
    throw new Error(reason)
  }
  const check = (ok, reason) => { if (!ok) throw new Error(reason) }
  const pane = () => q('[role="dialog"][aria-label="设置"]')
  const group = (anchor) => document.getElementById('pref-' + anchor)
  const open = await wait(() => q('.ribbon button[aria-label="设置"]'), 'settings available')
  open.click()
  await wait(pane, 'settings opens')
  const go = async (section, anchor) => {
    const compact = select()
    if (compact?.getBoundingClientRect().width > 0) {
      check([...compact.options].some(item => item.value === section), 'compact menu omits ' + section)
      compact.value = section
      compact.dispatchEvent(new Event('change', { bubbles: true }))
    } else {
      const nav = await wait(() => option(section), 'route in navigation: ' + section)
      nav.click()
    }
    const actual = await wait(() => group(anchor), 'route rendered: ' + section)
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const rect = pane().getBoundingClientRect()
    const box = actual.getBoundingClientRect()
    check(rect.left >= -1 && rect.right <= innerWidth + 1 && rect.bottom <= innerHeight + 1, section + ' dialog clipped')
    check(box.left >= rect.left - 1 && box.right <= rect.right + 1, section + ' group crosses page edge')
    if (compact?.getBoundingClientRect().width > 0) check(compact.value === section, section + ' compact active state wrong')
    else check(option(section)?.getAttribute('aria-current') === 'page', section + ' active nav wrong')
  }
  for (const [section, anchors] of Object.entries(pages)) {
    await go(section, anchors[0])
    for (const a of anchors) check(group(a), section + ' missing ' + a)
    const scroll = pane().querySelector('.scroll')
    check(scroll.scrollWidth <= scroll.clientWidth + 1, section + ' overflows horizontally')
    if (section === 'appearance') {
      check(!group('tables') && !group('fonts'), 'appearance still contains document layout')
      const themes = () => pane().querySelectorAll('.theme-card').length
      check(themes() === 5 && pane().querySelectorAll('.theme-card.active').length === 1, 'active palette only')
      q('.compare').click()
      await wait(() => themes() === 10, 'all light/dark proofs available')
      q('.compare').click()
      await wait(() => themes() === 5, 'comparison closes')
    }
    if (section === 'typography') {
      const links = [...pane().querySelectorAll('.jump button')]
      for (const [i, name] of ['spacing', 'fonts', 'tables', 'code'].entries()) {
        links[i].click()
        await wait(() => document.activeElement === group(name), 'jump to ' + name)
      }
    }
    if (section === 'editor') {
      const selected = () => q('.segmented [aria-checked="true"]')
      const radio = selected()
      radio.focus()
      radio.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }))
      await wait(() => selected() !== radio && selected() === document.activeElement && q('.mode-sample code'), 'arrow key changes mode and sample')
      radio.click()
      await wait(() => selected() === radio && !q('.mode-sample code'), 'restore reading mode')
    }
  }
  const input = q('input[aria-label="查找设置"]')
  check(input, 'settings finder missing')
  const key = (element, key) => element.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  const search = (value) => {
    input.focus({ preventScroll: true })
    input.value = value
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }
  for (const [query, anchor] of [['Markdown 表格', 'tables'], ['上次位置', 'opening'], ['PDF', 'plugin-pdf']]) {
    search(query)
    await wait(() => pane().querySelector('.result'), 'find settings: ' + query)
    key(input, 'Enter')
    await wait(() => group(anchor) && document.activeElement === group(anchor), 'focus intended settings group: ' + anchor)
    const bounds = pane().querySelector('.scroll').getBoundingClientRect()
    const target = group(anchor).getBoundingClientRect()
    check(target.top >= bounds.top - 2 && target.top < bounds.bottom, 'found setting not scrolled into view: ' + anchor)
  }
  const pdf = group('plugin-pdf')
  check(pdf.querySelector('.disclosure').getAttribute('aria-expanded') === 'true', 'search expands the plugin controls')
  pdf.querySelector('.disclosure').click()
  await wait(() => pdf.querySelector('.plugin-extras').hidden, 'disclosure closes plugin controls')
  search('字体')
  await wait(() => q('.result'), 'font search results')
  key(input, 'ArrowDown')
  check(document.activeElement === q('.result'), 'down focuses first result')
  key(document.activeElement, 'ArrowUp')
  check(document.activeElement === input, 'up returns to search')
  search('并不存在的配置选项')
  await wait(() => pane().textContent.includes('没有找到相关设置'), 'explicit no-results state')
  key(input, 'Escape')
  await wait(() => pane() && input.value === '' && group('plugin-pdf'), 'Escape clears search without closing settings')
  if (capture) {
    input.blur()
    await go(capture.section, pages[capture.section][0])
    if (capture.anchor) {
      const target = await wait(() => group(capture.anchor), 'preview group')
      target.scrollIntoView({ block: 'start', behavior: 'instant' })
    }
  } else {
    pane().querySelector('button[aria-label="关闭"]').click()
    await wait(() => !pane(), 'settings closes')
  }
  return 'settings-organization-ok'
}

const root = mkdtempSync(join(tmpdir(), 'xxpang-settings-organization-'))
try {
  const folder = join(root, '研究手记'), config = join(root, 'config'), notes = join(root, 'notes')
  for (const d of [folder, config, notes]) mkdirSync(d)
  const note = join(folder, '编排样张.md')
  writeFileSync(note, '# 编排样张\n\n设置预览用的本地样张。\n\n## 研究记录\n\n- [ ] 核对排版\n')
  const scale = Number(process.env.XXPANG_PREFS_SCALE || '1.25')
  const theme = process.env.XXPANG_PREFS_DARK === '1' ? 'dark' : 'light'
  const surface = { section: process.env.XXPANG_PREFS_PAGE || 'appearance', anchor: process.env.XXPANG_PREFS_ANCHOR }
  const shot = process.env.XXPANG_PREFS_SCREENSHOT
  writeFileSync(join(config, 'settings.yaml'), `appearance: ${theme}\nlightTheme: sage\ndarkTheme: slate\nuiScale: ${scale}\ndefaultMode: reading\n`)
  writeFileSync(join(config, 'sessions.yaml'), JSON.stringify({ workspace: folder, openFiles: [note], activeFile: note, sidebarVisible: true }))
  const flags = process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY
    ? ['--ozone-platform=headless', '--screen-info={1400x1000}', '--disable-gpu'] : []
  if (process.getuid?.() === 0 || process.env.XXPANG_E2E_NO_SANDBOX === '1') flags.push('--no-sandbox')
  const result = spawnSync(electron, [process.cwd(), ...flags, folder], {
    encoding: 'utf8', timeout: 65000, windowsHide: true,
    env: {
      ...process.env, XXPANG_CONFIG_DIR: config, XXPANG_CACHE_DIR: join(root, 'cache'), XXPANG_NOTES_DIR: notes,
      XXPANG_SMOKE_SCREENSHOT: shot || join(root, 'test.png'),
      XXPANG_SMOKE_EVAL: '(' + tour.toString() + ')(' + JSON.stringify(pages) + ',' + JSON.stringify(shot ? surface : '') + ').catch(e => ({error:String(e), stack:e.stack}))'
    }
  })
  const report = result.stdout + '\n' + result.stderr
  assert.ifError(result.error)
  assert.equal(result.status, 0, report)
  assert.match(report, /Smoke script result: "settings-organization-ok"/, report)
  console.log(`PASS: eight settings routes, placement, navigation and bounds at ${Math.round(scale * 100)}% (${theme})`)
} finally {
  rmSync(root, { recursive: true, force: true, maxRetries: 6, retryDelay: 100 })
}
