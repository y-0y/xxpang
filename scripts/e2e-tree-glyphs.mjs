// Build first. Verify real sidebar artwork without opening unsupported formats.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import electron from 'electron'

const root = mkdtempSync(join(tmpdir(), 'xxpang-tree-glyphs-'))
try {
  const config = join(root, 'config'), workspace = join(root, '阅读资料库')
  const samples = [['01 提示词','pen'], ['02 论文','bulb'], ['03 归档','box'], ['04 数学','star']]
  const dirs = samples.map(([name]) => join(workspace, name))
  const folder = dirs[0]
  for (const dir of [config, workspace, ...dirs, join(root, 'notes')]) mkdirSync(dir)
  const files = [
    ['01 文献整理与研究方法笔记.md', 'markdown'], ['02 矩阵分析参考论文.pdf', 'pdf'], ['03 实验数据.csv', 'table'],
    ['04 文献索引.json', 'json'], ['05 实验结果.html', 'html'], ['06 数据示意图.png', 'image'],
    ['07 写作提纲.txt', 'text'], ['08 实验报告.docx', 'word'], ['09 成绩表.xlsx', 'sheet'],
    ['10 组会汇报.pptx', 'slides'], ['11 原始附件.zip', 'archive'], ['12 说明', 'file']
  ]
  for (const [name] of files) writeFileSync(join(workspace, name), name.endsWith('.md')
    ? '# 文献整理与研究方法\n\nMarkdown 用 M 与向下箭头。PDF 有独立的印字条，数据文件用网格或花括号。\n\n## 记录线索\n\n让文件种类不受主题配色影响。\n' : '')
  writeFileSync(join(folder, '阅读路线.md'), '# 路线\n')
  const note = join(workspace, files[0][0])
  const dark = process.env.XXPANG_TREE_DARK === '1'
  const scale = Number(process.env.XXPANG_TREE_SCALE || 1.5)
  writeFileSync(join(config, 'settings.yaml'), `appearance: ${dark ? 'dark' : 'light'}\nlightTheme: sage\ndarkTheme: slate\nuiScale: ${scale}\n`)
  const folderIcons = Object.fromEntries(samples.map(([name, icon]) => [join(workspace, name).replaceAll('/', '\\').toLowerCase(), icon]))
  writeFileSync(join(config, 'sessions.yaml'), JSON.stringify({ workspace, openFiles: [note], activeFile: note, sidebarVisible: true, folderIcons }))

  async function exercise(files) {
    const q = (selector) => document.querySelector(selector)
    const wait = async (probe, label) => {
      for (let i = 0; i < 145; i++) {
        const result = probe()
        if (result) return result
        await new Promise(r => setTimeout(r, 40))
      }
      throw new Error(label)
    }
    const assert = (x, label) => { if (!x) throw new Error(label) }
    const row = (name) => [...document.querySelectorAll('.tree .row')].find(el => el.querySelector('.name')?.textContent === name)
    const svg = (name) => row(name)?.querySelector('.tree-glyph')
    await wait(() => svg(files.at(-1)[0]) && svg('01 提示词'), 'all fixture rows')
    const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
    const colorLuma = (value) => {
      ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = value; ctx.fillRect(0, 0, 1, 1)
      const [r,g,b] = ctx.getImageData(0, 0, 1, 1).data
      const lin = v => {const s = v / 255; return s <= .04045 ? s / 12.92 : ((s + .055) / 1.055) ** 2.4}
      return .2126 * lin(r) + .7152 * lin(g) + .0722 * lin(b)
    }
    const contrast = (a,b) => (Math.max(a,b)+.05)/(Math.min(a,b)+.05)
    const shapes = files.map(([name, type]) => {
      const icon = svg(name), imprint = icon.querySelector('g')
      assert(icon.dataset.treeGlyph === type && imprint.dataset.imprint === type, name + ' type')
      assert(icon.getBoundingClientRect().width >= 20 && icon.getBoundingClientRect().width <= 23, name + ' size')
      assert(icon.getAttribute('aria-hidden') === 'true', name + ' decorative and non-interactive')
      const paper = colorLuma(getComputedStyle(icon.querySelector('.paper')).fill)
      const ink = colorLuma(getComputedStyle(imprint).stroke)
      assert(contrast(paper, ink) >= 3, name + ' pigment contrast')
      if (type === 'pdf') {
        const band = colorLuma(getComputedStyle(icon.querySelector('.ribbon')).fill)
        const lettering = colorLuma(getComputedStyle(icon.querySelector('.ribbon-type')).stroke)
        assert(contrast(band, lettering) >= 4.5, 'PDF lettering contrast')
      }
      return [...imprint.children].map(e => e.tagName + ':' + (e.getAttribute('d') || e.getAttribute('width'))).join('|')
    })
    assert(new Set(shapes).size === files.length, 'all types must differ in form, not only color')
    const folder = row('01 提示词'), before = folder.querySelector('[data-emblem=pen]')
    assert(before && !folder.querySelector('.folder-back') && folder.getAttribute('aria-expanded') === 'false', 'saved folder emblem and closed state')
    folder.click()
    await wait(() => svg('阅读路线.md') && svg('01 提示词').dataset.open === 'true', 'expanded folder and nested doc')
    assert(folder.querySelector('[data-emblem=pen]') && !folder.querySelector('.folder-front, .folder-back'), 'expanded folder retains the standalone symbol')
    row('阅读路线.md').click()
    await wait(() => q('.tab.selected .tab-title')?.textContent === '阅读路线.md', 'nested Markdown row opens')
    row(files[0][0]).click()
    await wait(() => q('.tab.selected .tab-title')?.textContent === files[0][0], 'Markdown row still opens')
    assert(document.querySelectorAll('.ribbon [data-plugin-id]').length === 7, 'existing plugin rail intact')
    window.dispatchEvent(new Event('focus'))
    return 'tree-glyphs-ok'
  }

  const script = '(' + exercise.toString() + ')(' + JSON.stringify(files) + ').catch(e=>({failure:String(e),stack:e.stack}))'
  const flags = process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY
    ? ['--ozone-platform=headless', '--screen-info={1400x1000}', '--disable-gpu'] : []
  if (process.getuid?.() === 0 || process.env.XXPANG_E2E_NO_SANDBOX === '1') flags.push('--no-sandbox')
  const result = spawnSync(electron, [process.cwd(), ...flags, workspace], {
    encoding: 'utf8', timeout: 60000, windowsHide: true,
    env: {
      ...process.env, XXPANG_CONFIG_DIR: config, XXPANG_CACHE_DIR: join(root, 'cache'), XXPANG_NOTES_DIR: join(root, 'notes'),
      XXPANG_SMOKE_SCREENSHOT: process.env.XXPANG_TREE_SCREENSHOT || join(root, 'tree.png'), XXPANG_SMOKE_EVAL: script
    }
  })
  const report = result.stdout + '\n' + result.stderr
  assert.ifError(result.error)
  assert.equal(result.status, 0, report)
  assert.match(report, /Smoke script result: "tree-glyphs-ok"/, report)
  console.log(`PASS: 12 file marks, contrast, custom folder open state, file navigation / ${dark ? 'dark' : 'light'} at ${scale * 100}%`)
} finally {
  rmSync(root, { recursive: true, force: true, maxRetries: 6, retryDelay: 100 })
}
