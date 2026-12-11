// End-to-end check that switching light/dark is quick in the real Electron
// app: on a long document the new colors land within a couple of frames, no
// element runs its own color transition (the old per-element fade made the
// switch lag and stutter), nothing blocks the main thread, and the View
// Transitions API used for the cross-fade is available. Throwaway files.
// Usage (after `npm run build`): node scripts/e2e-theme-switch.mjs
import { spawnSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = join(tmpdir(), 'xxpang-e2e', 'theme-switch')
rmSync(root, { recursive: true, force: true })
for (const d of ['config', 'cache']) mkdirSync(join(root, d), { recursive: true })
let md = '# 实验报告\n\n```mermaid\ngraph TD\nA[开始] --> B{判断}\nB -->|是| C[处理]\n```\n\n'
for (let i = 1; i <= 120; i++) {
  md += `## ${i}. 第 ${i} 节\n\n本节**说明**了两组的差异，*差值*很小，\`code_${i}\` 与 [链接](https://example.com)。${'这是一段较长的正文，用于模拟真实文档。'.repeat(4)}\n\n`
  if (i % 10 === 0) md += '| 编号 | 调整对象 | 说明 |\n| --- | --- | --- |\n| T1 | 进程数 | 阿姆达尔定律 |\n\n'
}
const doc = join(root, 'report.md')
writeFileSync(doc, md)
writeFileSync(join(root, 'config', 'settings.yaml'), 'defaultMode: reading\nappearance: light\nlightTheme: sujian-light\ndarkTheme: sujian\n')
writeFileSync(join(root, 'config', 'sessions.yaml'), `workspace: null\nopenFiles:\n  - ${JSON.stringify(doc)}\nactiveFile: ${JSON.stringify(doc)}\nsidebarVisible: true\n`)

const EVAL = `(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms))
  for (let i = 0; i < 60 && !document.querySelector('.cm-lp-table-wrap, .cm-lp-heading'); i++) await wait(250)
  await wait(1500)
  const button = () => document.querySelector('button[aria-label="切换深色"], button[aria-label="切换浅色"]')
  const runs = []
  for (let n = 0; n < 4; n++) {
    const longTasks = []
    const observer = new PerformanceObserver((list) => list.getEntries().forEach((e) => longTasks.push(Math.round(e.duration))))
    observer.observe({ entryTypes: ['longtask'] })
    // The page background before the switch; the switch is visible once it changes.
    const before = getComputedStyle(document.querySelector('.main')).backgroundColor
    const start = performance.now()
    button().click()
    let faded = false
    let applied = null
    for (let f = 0; f < 60 && (applied === null || (!faded && f < 20)); f++) {
      await new Promise((r) => requestAnimationFrame(r))
      faded ||= document.getAnimations().some((a) => String(a.effect?.pseudoElement ?? '').startsWith('::view-transition'))
      if (applied === null && getComputedStyle(document.querySelector('.main')).backgroundColor !== before) applied = Math.round(performance.now() - start)
    }
    const transitions = document.getAnimations().filter((a) => a instanceof CSSTransition).length
    await wait(500)
    observer.disconnect()
    runs.push({ applied, faded, transitions, longTasks })
  }
  return { viewTransitions: typeof document.startViewTransition === 'function', runs }
})()`

const result = spawnSync(process.execPath, [join(process.cwd(), 'node_modules/electron/cli.js'), process.cwd()], {
  env: { ...process.env, XXPANG_SMOKE_SCREENSHOT: join(root, 'shot.png'), XXPANG_CONFIG_DIR: join(root, 'config'), XXPANG_CACHE_DIR: join(root, 'cache'), XXPANG_SMOKE_EVAL: EVAL, XXPANG_SMOKE_ANIMATE: '1' },
  encoding: 'utf8',
  timeout: 120000
})

const results = []
function check(name, ok, detail = '') {
  results.push(ok)
  console.log(`${ok ? 'PASS' : 'FAIL'}  [theme-switch] ${name}${detail ? '  — ' + detail : ''}`)
}
const line = (result.stdout ?? '').split('\n').find((l) => l.startsWith('Smoke script result: '))
const r = line ? JSON.parse(line.slice('Smoke script result: '.length)) : null
check('the app measured four switches', r?.runs?.length === 4, line ? '' : (result.stderr ?? '').slice(-300))
if (r?.runs) {
  const applied = r.runs.map((x) => x.applied)
  // The first switch also sets up the cross-fade and snapshots the screen (a few
  // frames at 60 Hz); later ones land within about two frames. Both are far
  // below the ~300 ms the old per-element fade took.
  const [first, ...rest] = applied
  check('the first switch lands within 100 ms (was ~300 ms)', first !== null && first <= 100, String(first))
  check('later switches land within ~2 frames', rest.every((ms) => ms !== null && ms <= 50), JSON.stringify(rest))
  check('the switch cross-fades as one view transition', r.runs.every((x) => x.faded), JSON.stringify(r.runs.map((x) => x.faded)))
  // Only the controls' own hover transitions (about 20), not one per element as with the old fade.
  check('no per-element color transitions run', r.runs.every((x) => x.transitions <= 30), JSON.stringify(r.runs.map((x) => x.transitions)))
  check('no long main-thread tasks during a switch', r.runs.every((x) => x.longTasks.every((t) => t < 100)), JSON.stringify(r.runs.map((x) => x.longTasks)))
  check('View Transitions are available for the cross-fade', r.viewTransitions === true)
}
process.exit(results.every(Boolean) ? 0 : 1)
