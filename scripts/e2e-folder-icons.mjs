// End-to-end check of folder icons in the real Electron app, over three
// launches sharing one config: every folder gets its own design (siblings
// never repeat) and keeps it across restarts; a folder that appears later
// (dragged in) gets a fresh design unlike its siblings; "换个图标" in the
// folder's menu re-rolls it and the choice is saved. Throwaway files.
// Usage (after `npm run build`): node scripts/e2e-folder-icons.mjs
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = join(tmpdir(), 'xxpang-e2e', 'folder-icons')
rmSync(root, { recursive: true, force: true })
const vault = join(root, 'vault')
const configDir = join(root, 'config')
const cacheDir = join(root, 'cache')
const TOP = ['10 科研', '20 学习', '30 提示词', '40 英语', '50 个人材料', '学习如何使用claude']
for (const name of TOP) mkdirSync(join(vault, name), { recursive: true })
for (const sub of ['论文写作', '论文阅读', '模板']) mkdirSync(join(vault, '30 提示词', sub), { recursive: true })
writeFileSync(join(vault, '00 导航.md'), '# 导航\n')
for (const dir of [configDir, cacheDir]) mkdirSync(dir, { recursive: true })
writeFileSync(join(configDir, 'settings.yaml'), 'defaultMode: reading\nappearance: light\n')
const writeSession = (extra = '') =>
  writeFileSync(
    join(configDir, 'sessions.yaml'),
    `workspace: ${JSON.stringify(vault)}\nopenFiles: []\nexpandedDirs:\n  - ${JSON.stringify(join(vault, '30 提示词'))}\nsidebarVisible: true\n${extra}`
  )

/** Reads each folder row's design and color; optionally re-rolls one folder first. */
const measure = (reroll) => `(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms))
  for (let i = 0; i < 40 && document.querySelectorAll('.tree .row[data-kind="dir"] .kind[data-icon]').length < ${TOP.length + 3}; i++) await wait(250)
  const read = () => [...document.querySelectorAll('.tree .row[data-kind="dir"]')].map((r) => ({
    name: r.querySelector('.name').textContent.trim(),
    depth: Number(r.getAttribute('aria-level')),
    icon: r.querySelector('.kind').dataset.icon ?? null,
    color: getComputedStyle(r.querySelector('.kind')).color
  }))
  const before = read()
  let menu = null
  if (${JSON.stringify(reroll ?? null)}) {
    const row = [...document.querySelectorAll('.tree .row[data-kind="dir"]')].find((r) => r.textContent.includes(${JSON.stringify(reroll)}))
    const box = row.getBoundingClientRect()
    row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: box.left + 20, clientY: box.top + 8 }))
    await wait(300)
    const item = [...document.querySelectorAll('.menu button')].find((b) => b.textContent.includes('换个图标'))
    menu = Boolean(item)
    item?.click()
    await wait(300)
  }
  await wait(900) // let the session save
  return { before, after: read(), menu }
})()`

function launch(reroll) {
  const result = spawnSync(process.execPath, [join(process.cwd(), 'node_modules/electron/cli.js'), process.cwd()], {
    env: {
      ...process.env,
      XXPANG_SMOKE_SCREENSHOT: join(root, 'shot.png'),
      XXPANG_CONFIG_DIR: configDir,
      XXPANG_CACHE_DIR: cacheDir,
      XXPANG_SMOKE_EVAL: measure(reroll)
    },
    encoding: 'utf8',
    timeout: 90000
  })
  const line = (result.stdout ?? '').split('\n').find((l) => l.startsWith('Smoke script result: '))
  if (!line) throw new Error('no result: ' + (result.stderr ?? '').slice(-300))
  return JSON.parse(line.slice('Smoke script result: '.length))
}

const results = []
function check(name, ok, detail = '') {
  results.push(ok)
  console.log(`${ok ? 'PASS' : 'FAIL'}  [folder-icons] ${name}${detail ? '  — ' + detail : ''}`)
}
const iconsOf = (rows, depth) => rows.filter((r) => r.depth === depth).map((r) => r.icon)
const unique = (list) => new Set(list).size === list.length
const byName = (rows) => Object.fromEntries(rows.map((r) => [r.name, r.icon]))

try {
  writeSession()
  const first = launch().after
  check('every folder gets a design', first.length === TOP.length + 3 && first.every((r) => r.icon), JSON.stringify(first.map((r) => r.icon)))
  check('top-level siblings all differ', unique(iconsOf(first, 1)), iconsOf(first, 1).join(', '))
  check('subfolder siblings all differ', unique(iconsOf(first, 2)), iconsOf(first, 2).join(', '))
  check('icons are colored, not one color', new Set(first.map((r) => r.color)).size >= 4, String(new Set(first.map((r) => r.color)).size))
  const saved = readFileSync(join(configDir, 'sessions.yaml'), 'utf8')
  check('the designs are saved in the session', /folderIcons:/.test(saved) && first.every((r) => saved.includes(r.icon)))

  // A folder "dragged in" while the app was closed.
  mkdirSync(join(vault, '60 新拖入'))
  const second = launch().after
  const was = byName(first)
  check('existing folders keep their icons after a restart', first.every((r) => byName(second)[r.name] === was[r.name]))
  const newcomer = second.find((r) => r.name === '60 新拖入')
  check('a new folder gets its own design', Boolean(newcomer?.icon) && unique(iconsOf(second, 1)), `${newcomer?.icon} among ${iconsOf(second, 1).join(', ')}`)

  const third = launch('10 科研')
  const before = byName(third.before)['10 科研']
  const after = byName(third.after)['10 科研']
  check('the folder menu offers 换个图标', third.menu === true)
  check('换个图标 changes the icon, still unlike its siblings', after !== before && unique(iconsOf(third.after, 1)), `${before} → ${after}`)
  const fourth = launch().after
  check('the re-rolled icon is kept after a restart', byName(fourth)['10 科研'] === after, byName(fourth)['10 科研'])
} catch (error) {
  check('script', false, String(error))
}
process.exit(results.every(Boolean) ? 0 : 1)
