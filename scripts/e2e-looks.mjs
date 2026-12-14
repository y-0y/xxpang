// End-to-end check of theme looks in the real Electron app: the 素笺 theme's
// grid tables, labeled headings and outlined code; default themes keeping
// card tables and accent headings; the table-style setting overriding the
// theme, switched live from the settings panel; short cells staying whole in
// every style. Throwaway config, cache and file.
// Usage (after `npm run build`): node scripts/e2e-looks.mjs
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = mkdtempSync(join(tmpdir(), 'xxpang-e2e-looks-'))
const doc = join(root, 'looks.md')
mkdirSync(root, { recursive: true })
writeFileSync(
  doc,
  `# 标题一

## 标题二

正文 \`Ctrl + K\` 与 **加粗**。

| Ver | Method | Purpose |
| --- | --- | --- |
| V0 | Serial, pure-Python row loop (run on a 1-month subset, then extrapolated) | Naive baseline |
| V1 | Serial, vectorized NumPy/pandas | **Fair baseline.** All speedups are also reported against this one |
`
)

// Reads the look of headings, tables and inline code, optionally after clicking a table style in Settings.
const measure = (click) => `(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms))
  for (let i = 0; i < 40 && !document.querySelector('.cm-lp-table-wrap table'); i++) await wait(250)
  if (${JSON.stringify(click ?? null)}) {
    document.querySelector('.ribbon button[aria-label="设置"]').click()
    await wait(500)
    document.querySelector('.nav-item[data-section=typography]').click()
    await wait(120)
    const group = document.querySelector('[role="radiogroup"][aria-label="表格样式"]')
    ;[...group.querySelectorAll('button')].find((b) => b.textContent.trim() === ${JSON.stringify(click)}).click()
    await wait(500)
  }
  const root = document.documentElement
  const wrap = document.querySelector('.cm-lp-table-wrap')
  const lines = (el) => {
    const range = document.createRange()
    range.selectNodeContents(el)
    return new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top))).size
  }
  // A 1px line measured in this run (the interface zoom varies with the monitor).
  const probe = document.createElement('div')
  probe.style.borderTop = '1px solid black'
  document.body.append(probe)
  const unit = getComputedStyle(probe).borderTopWidth
  probe.remove()
  const h1 = document.querySelector('.cm-lp-h1')
  const h2 = document.querySelector('.cm-lp-h2')
  return {
    unit,
    table: root.dataset.table,
    headings: root.dataset.headings,
    h1Label: getComputedStyle(h1, '::before').content,
    h2Label: getComputedStyle(h2, '::before').content,
    h1Rule: getComputedStyle(h1).borderBottomWidth,
    wrapTop: getComputedStyle(wrap).borderTopWidth,
    cellDivider: getComputedStyle(wrap.querySelector('td + td')).borderLeftWidth,
    code: getComputedStyle(document.querySelector('.cm-lp-inline-code')).boxShadow,
    firstColumnLines: [...wrap.querySelectorAll('tr > :first-child')].map(lines)
  }
})()`

function run(name, settings, click) {
  const dir = join(root, name)
  for (const d of ['config', 'cache']) mkdirSync(join(dir, d), { recursive: true })
  writeFileSync(join(dir, 'config', 'settings.yaml'), `defaultMode: reading\nappearance: light\n${settings}`)
  writeFileSync(join(dir, 'config', 'sessions.yaml'), `workspace: null\nopenFiles:\n  - ${JSON.stringify(doc)}\nactiveFile: ${JSON.stringify(doc)}\nsidebarVisible: false\n`)
  const result = spawnSync(process.execPath, [join(process.cwd(), 'node_modules/electron/cli.js'), process.cwd()], {
    env: {
      ...process.env,
      XXPANG_SMOKE_SCREENSHOT: join(dir, 'shot.png'),
      XXPANG_CONFIG_DIR: join(dir, 'config'),
      XXPANG_CACHE_DIR: join(dir, 'cache'),
      XXPANG_SMOKE_EVAL: measure(click)
    },
    encoding: 'utf8',
    timeout: 90000
  })
  const line = (result.stdout ?? '').split('\n').find((l) => l.startsWith('Smoke script result: '))
  return line ? JSON.parse(line.slice('Smoke script result: '.length)) : { error: (result.stderr ?? '').slice(-300) }
}

const results = []
function check(name, ok, detail = '') {
  results.push(ok)
  console.log(`${ok ? 'PASS' : 'FAIL'}  [looks] ${name}${detail ? '  — ' + detail : ''}`)
}
const oneLine = (r) => r.firstColumnLines?.every((n) => n === 1)
// The interface zoom (uiScale) scales CSS pixels, so widths are compared to
// the 1px grid border rather than to absolute pixel values.
const px = (v) => parseFloat(v)

const sujian = run('sujian', 'lightTheme: sujian-light\n')
check('素笺 tables follow the theme: grid', sujian.table === 'grid', JSON.stringify(sujian))
check('grid draws column dividers', px(sujian.cellDivider) > 0 && sujian.cellDivider === sujian.unit, `${sujian.cellDivider} vs 1px = ${sujian.unit}`)
check('素笺 headings are labeled H1, H2', sujian.headings === 'labeled' && sujian.h1Label === '"H1"' && sujian.h2Label === '"H2"')
check('素笺 rules H1 with a fine 1px line', sujian.h1Rule === sujian.unit, `${sujian.h1Rule} vs 1px = ${sujian.unit}`)
check('素笺 outlines inline code', /inset/.test(sujian.code) && !/rgba\(0, 0, 0, 0\)/.test(sujian.code), sujian.code)
check('grid keeps short cells on one line', oneLine(sujian), JSON.stringify(sujian.firstColumnLines))

const sage = run('sage', 'lightTheme: sage\n')
check('default theme keeps card tables', sage.table === 'card', sage.table)
check('card has no column dividers', px(sage.cellDivider) === 0, sage.cellDivider)
check('default theme keeps accent headings (no labels)', sage.headings === 'accent' && sage.h1Label === 'none' && sage.h2Label === '""')

const minimal = run('minimal', 'lightTheme: sujian-light\ntableStyle: minimal\n')
check('the setting overrides the theme (minimal over 素笺 grid)', minimal.table === 'minimal', minimal.table)
// Chromium snaps borders of 1px or more to whole device pixels under zoom, so a
// 2px rule is not always exactly twice a 1px one; it is always clearly heavier.
check('minimal draws a heavier (2px) top rule', px(minimal.wrapTop) >= 1.5 * px(minimal.unit), `${minimal.wrapTop} vs 1px = ${minimal.unit}`)
check('minimal keeps short cells on one line', oneLine(minimal), JSON.stringify(minimal.firstColumnLines))

const live = run('live', 'lightTheme: sage\n', '网格')
check('choosing 网格 in Settings switches tables live', live.table === 'grid' && px(live.cellDivider) > 0, JSON.stringify({ table: live.table, divider: live.cellDivider }))

// The settings panel previews each table style as it is chosen (the panel covers the document).
const PREVIEW = `(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms))
  for (let i = 0; i < 40 && !document.querySelector('.cm-lp-table-wrap table'); i++) await wait(250)
  document.querySelector('.ribbon button[aria-label="设置"]').click()
  await wait(500)
  document.querySelector('.nav-item[data-section=typography]').click()
  await wait(120)
  const group = document.querySelector('[role="radiogroup"][aria-label="表格样式"]')
  const frame = () => document.querySelector('iframe.table-preview')
  const look = async () => {
    for (let i = 0; i < 20 && !frame()?.contentDocument?.querySelector('td + td'); i++) await wait(100)
    const doc = frame()?.contentDocument
    const table = doc?.querySelector('table')
    if (!table) return null
    const cs = doc.defaultView.getComputedStyle(table)
    return { top: cs.borderTopWidth, radius: cs.borderTopLeftRadius, divider: doc.defaultView.getComputedStyle(doc.querySelector('td + td')).borderLeftWidth }
  }
  const out = {}
  for (const label of ['简约', '网格', '卡片', '跟随主题']) {
    ;[...group.querySelectorAll('button')].find((b) => b.textContent.trim() === label).click()
    await wait(500)
    out[label] = await look()
  }
  return out
})()`
{
  const dir = join(root, 'preview')
  for (const d of ['config', 'cache']) mkdirSync(join(dir, d), { recursive: true })
  writeFileSync(join(dir, 'config', 'settings.yaml'), 'defaultMode: reading\nappearance: light\nlightTheme: sujian-light\n')
  writeFileSync(join(dir, 'config', 'sessions.yaml'), `workspace: null\nopenFiles:\n  - ${JSON.stringify(doc)}\nactiveFile: ${JSON.stringify(doc)}\nsidebarVisible: false\n`)
  const result = spawnSync(process.execPath, [join(process.cwd(), 'node_modules/electron/cli.js'), process.cwd()], {
    env: { ...process.env, XXPANG_SMOKE_SCREENSHOT: join(dir, 'shot.png'), XXPANG_CONFIG_DIR: join(dir, 'config'), XXPANG_CACHE_DIR: join(dir, 'cache'), XXPANG_SMOKE_EVAL: PREVIEW },
    encoding: 'utf8',
    timeout: 90000
  })
  const line = (result.stdout ?? '').split('\n').find((l) => l.startsWith('Smoke script result: '))
  const p = line ? JSON.parse(line.slice('Smoke script result: '.length)) : {}
  check('settings show a live table preview', Boolean(p['简约'] && p['网格'] && p['卡片']), JSON.stringify(p))
  check('preview follows 简约 (rules, square corners, no dividers)', p['简约']?.radius === '0px' && px(p['简约']?.divider) === 0 && px(p['简约']?.top) > 1)
  check('preview follows 网格 (column dividers)', px(p['网格']?.divider) > 0 && p['网格']?.radius === '6px')
  check('preview follows 卡片 (rounded card)', px(p['卡片']?.radius) > px(p['网格']?.radius) && px(p['卡片']?.divider) === 0)
  check('preview follows 跟随主题 (素笺 → grid)', px(p['跟随主题']?.divider) > 0)
}

process.exit(results.every(Boolean) ? 0 : 1)
