// End-to-end check of table layout in the real Electron app: short cells
// ("Ver", "V0", "T1") and label columns ("M（Misleading）") stay whole on one line instead of being squeezed and
// broken letter by letter, while long cells still wrap to fit the editor.
// Throwaway config, cache and file.
// Usage (after `npm run build`): node scripts/e2e-tables.mjs
import { spawnSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = join(tmpdir(), 'xxpang-e2e', 'tables')
rmSync(root, { recursive: true, force: true })
const configDir = join(root, 'config')
const cacheDir = join(root, 'cache')
for (const dir of [configDir, cacheDir]) mkdirSync(dir, { recursive: true })
const doc = join(root, 'tables.md')
writeFileSync(
  doc,
  `# Tables

| Ver | Method | Purpose |
| --- | --- | --- |
| V0 | Serial, pure-Python row loop (run on a 1-month subset, then extrapolated) | Naive baseline |
| V1 | Serial, vectorized NumPy/pandas | **Fair baseline.** All speedups are also reported against this one |
| V2 | Multithreading (\`ThreadPoolExecutor\`): pure-Python loop vs NumPy kernels | Shows the GIL: threads don't help pure Python but do help code that releases the GIL (NumPy/pyarrow) |

| # | Knob | Values swept | Expected mechanism to explain |
| --- | --- | --- | --- |
| T1 | Number of processes (V3) | 1, 2, 4, 6, 8, 10, 12, 16 | Amdahl's law (serial load/merge part); **i7-12650H = 6 P-cores + 4 E-cores, 16 threads**, so scaling should bend after about 6 and flatten after 10 |
| T2 | Chunk / task granularity | 1 file/task ... 100k rows/task | Scheduling overhead vs load imbalance |

| 编号 | 调整对象 | 取值范围 | 预期要解释的机制 |
| --- | --- | --- | --- |
| T1 | 进程数（V3） | 1、2、4、6、8、10、12、16 | 阿姆达尔定律（串行的加载与合并部分）；i7-12650H 有 6 个性能核加 4 个能效核、共 16 线程，所以加速比应在约 6 个进程后弯折、10 个后趋平 |
| T2 | 任务粒度（每个任务分到多少数据） | 每个任务 1 个文件到 10 万行 | 调度开销与负载不均之间的取舍 |

| 标签 | 含义 |
| --- | --- |
| I（Insightful） | 与某个专家论点观点相同，或通过**同一关注点或质量属性**支持决策；只提到同一组件不算。每个专家论点最多被一个生成论点匹配，必须填写对应的 expert_id。 |
| H（Helpful） | 正确且对决策有帮助，但不在专家论点中。泛泛但合理的收益或代价归 H。 |
| U（Uncertain） | 太含糊，或依赖没有给出的上下文，无法判断对错。 |
| M（Misleading） | 主要论断错误，或会把读者引向错误结论。只是措辞夸大（如“ensures”“eliminates”）不算 M，按其背后的论点判断。 |
`
)
writeFileSync(join(configDir, 'settings.yaml'), 'defaultMode: reading\n')
writeFileSync(join(configDir, 'sessions.yaml'), `workspace: null\nopenFiles:\n  - ${JSON.stringify(doc)}\nactiveFile: ${JSON.stringify(doc)}\nsidebarVisible: false\n`)

// Counts the text lines each first-column cell takes, and whether long cells wrap.
const MEASURE = `(async () => {
  for (let i = 0; i < 40 && document.querySelectorAll('.cm-lp-table-wrap table').length < 4; i++) await new Promise((r) => setTimeout(r, 250))
  const lines = (el) => {
    const range = document.createRange()
    range.selectNodeContents(el)
    return new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top))).size
  }
  return [...document.querySelectorAll('.cm-lp-table-wrap table')].map((table) => ({
    first: [...table.querySelectorAll('tr > :first-child')].map((c) => ({ text: c.textContent.trim(), lines: lines(c) })),
    longest: Math.max(...[...table.querySelectorAll('td')].map(lines)),
    headers: [...table.querySelectorAll('th')].map((c) => ({ text: c.textContent.trim(), lines: lines(c) })),
    fits: table.getBoundingClientRect().width <= table.parentElement.clientWidth + 1
  }))
})()`

const run = spawnSync(process.execPath, [join(process.cwd(), 'node_modules/electron/cli.js'), process.cwd()], {
  env: {
    ...process.env,
    XXPANG_SMOKE_SCREENSHOT: join(root, 'shot.png'),
    XXPANG_CONFIG_DIR: configDir,
    XXPANG_CACHE_DIR: cacheDir,
    XXPANG_SMOKE_EVAL: MEASURE
  },
  encoding: 'utf8',
  timeout: 90000
})

const results = []
function check(name, ok, detail = '') {
  results.push(ok)
  console.log(`${ok ? 'PASS' : 'FAIL'}  [tables] ${name}${detail ? '  — ' + detail : ''}`)
}

const line = (run.stdout ?? '').split('\n').find((l) => l.startsWith('Smoke script result: '))
const tables = line ? JSON.parse(line.slice('Smoke script result: '.length)) : null
check('all four tables render', tables?.length === 4, run.stderr?.slice(-300))
if (tables?.length === 4) {
  for (const table of tables) {
    const broken = table.first.filter((c) => c.lines !== 1)
    check(`short first-column cells stay on one line (${table.first[0].text} …)`, broken.length === 0, JSON.stringify(broken))
    check(`long cells still wrap (${table.first[0].text} table)`, table.longest > 1, String(table.longest))
    check(`table fits the editor width (${table.first[0].text} table)`, table.fits)
    const tallHeaders = table.headers.filter((c) => c.text.length <= 4 && c.lines !== 1)
    check(`short headers stay on one line (${table.first[0].text} table)`, tallHeaders.length === 0, JSON.stringify(tallHeaders))
  }
}
process.exit(results.every(Boolean) ? 0 : 1)
