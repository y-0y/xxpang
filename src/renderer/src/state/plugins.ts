/**
 * Built-in plugins: what they are (for Settings › 插件) and the actions they
 * add. Each plugin is switched on and off by one setting.
 */
import type { TextFile } from '../../../shared/ipc'
import type { Settings } from '../../../shared/settings'
import type { IconName } from '../components/Icon.svelte'
import { cleanMarkdownAnchors, countMarkdownMarks, planBatchClean, type AnchorCleanOptions, type AnchorCleanResult } from '../lib/anchor-clean'
import { call, errorMessage } from '../lib/api'
import { basename, dirname, isMarkdownPath, resolveLinkPath } from '../lib/paths'
import { clearRecentPages, recentPages, toWebUrl } from '../lib/web'
import { app } from './app.svelte'
import { tabs } from './tabs.svelte'
import { ui, type MenuEntry, type PickerItem } from './ui.svelte'
import { workspace } from './workspace.svelte'
import { openDocumentTasks } from './document-tasks.svelte'
import { openReadingStatus } from './reading-status.svelte'

export type PluginId = 'webview' | 'pdf' | 'html' | 'data' | 'graph' | 'anchor' | 'reading-status' | 'document-tasks'

export interface PluginInfo {
  id: PluginId
  name: string
  icon: IconName
  version: string
  summary: string
  /** Setting that switches the plugin on. */
  setting: keyof Pick<Settings, 'pluginWebView' | 'pluginPdf' | 'pluginHtml' | 'pluginData' | 'pluginGraph' | 'pluginAnchor' | 'pluginReadingStatus' | 'pluginDocumentTasks'>
  /** Context-only tools belong near the document, not on the persistent rail. */
  contextual?: boolean
  features: string[]
  permissions: { label: string; detail: string }[]
}

export const PLUGINS: PluginInfo[] = [
  {
    id: 'webview',
    name: '网页视图',
    icon: 'globe',
    version: '1.0.0',
    summary: '在笔记旁边的标签页里打开网页，不用离开 xxpang 就能阅读。',
    setting: 'pluginWebView',
    features: [
      '侧栏顶部的插件按钮或命令面板 › 打开网页…：从最近打开过的 20 个网页里选一个，或输入网址、要搜索的词。',
      '选中一个链接或一些文字，右键选「在标签页中打开或搜索」；Markdown 链接会打开它的网址。',
      '点击文档里的网页链接，会在当前标签页旁边打开（编辑模式下按住 Ctrl 点击）；按住 Shift 点击则用浏览器打开。也可以在下方改成总用浏览器打开。',
      '网页上方的地址栏显示当前地址，点击即可输入新网址；可以后退、前进、刷新、用浏览器打开，也能收起成一个小把手。'
    ],
    permissions: [
      { label: '网络（任意地址）', detail: '加载你打开的网页。网页在独立、受限的沙箱里运行，无法访问你的文件。' },
      { label: '读取文档', detail: '读取你选中的链接或文字。' }
    ]
  },
  {
    id: 'pdf',
    name: 'PDF 阅读器',
    icon: 'pdf',
    version: '1.0.0',
    summary: '在笔记旁边的标签页里打开 PDF：翻页、缩放，文字可以选中和复制。',
    setting: 'pluginPdf',
    features: [
      '从侧栏或「打开文件」打开 PDF，或者把它拖进窗口；指向 PDF 某一页的链接（如 paper.pdf#page=3）会直接打开到那一页。',
      '滚动翻页，或用箭头按钮、输入页码跳转。',
      '用按钮、Ctrl+滚轮缩放：页面围绕指针立刻放大缩小，停下后再变清晰；点百分比在适应宽度和原始大小之间切换。',
      '选中文字可以复制到笔记里；Ctrl+F 查找文字并高亮，Enter / Shift+Enter 跳到下一处 / 上一处，Esc 关闭。',
      '再次打开时回到上次看到的页面和缩放比例（记住最近 200 个 PDF）。',
      '没有嵌入字体的中文、日文、韩文 PDF 也能显示文字，扫描页显示为图片；打不开的文件会说明原因。'
    ],
    permissions: [{ label: '读取文件', detail: '只读取你打开的 PDF，不会修改它。' }]
  },
  {
    id: 'html',
    name: 'HTML 查看器',
    icon: 'html',
    version: '1.0.0',
    summary: '在标签页里把 .html 文件显示成网页。点“编辑源码”以文本打开。',
    setting: 'pluginHtml',
    features: [
      '在标签页里按网页的样子阅读 .html / .htm 文件：报告、幻灯片页面或存成 HTML 的笔记。',
      '从侧栏、「打开文件」或侧栏顶部的插件按钮打开，也可以把文件拖进窗口；下次启动会重新打开。',
      '只读显示，保留它自己的样式；同一文件夹里的图片、样式和脚本也能正常加载。',
      '页面的脚本只在这个标签页的沙箱里运行：碰不到 xxpang 和你的其他文件，也不能联网或跳转到别的网站。',
      '「编辑源码」在 xxpang 里以文本打开这个文件，改完保存后点「刷新」即可看到效果。'
    ],
    permissions: [
      { label: '读取文件', detail: '只读取你打开的 HTML 文件，以及它所在文件夹里被它引用的图片、样式和脚本；不会修改任何文件。' }
    ]
  },
  {
    id: 'data',
    name: '数据查看器',
    icon: 'table',
    version: '1.0.0',
    summary: '把 .csv / .tsv 显示成表格，把 .json 显示成可折叠的树。只读；点“编辑源码”以文本打开。',
    setting: 'pluginData',
    features: [
      'CSV / TSV：表头固定，点列名排序（数字按大小、文字按自然顺序），输入文字筛选行；自动识别逗号、制表符、分号和竖线分隔。',
      '拖动表头边缘可调宽，双击按整列内容调整。点击单元格可在底部查看、选中和复制全文。',
      '引号里的逗号、换行和双引号按 CSV 标准读取；有没闭合的引号或不是 UTF-8 编码（如 Excel 导出的 GBK）时会提示。',
      'JSON：对象和数组可以折叠展开，搜索键和值并自动展开到匹配处；右键复制值或路径（如 $.users[0].name）。',
      '格式有错的 JSON 会指出第几行第几列，并可一键以文本打开去修改。',
      '只读显示，不会修改文件；「编辑源码」在 xxpang 里以文本打开，保存后回到这个标签页即显示新内容。'
    ],
    permissions: [{ label: '读取文件', detail: '只读取你打开的 CSV / JSON 文件，不会修改它。' }]
  },
  {
    id: 'graph',
    name: '关系图谱',
    icon: 'graph',
    version: '1.0.0',
    summary: '把工作区里的笔记画成一张图：每篇笔记是一个点，笔记之间的链接是连线。点击节点即可打开。',
    setting: 'pluginGraph',
    features: [
      '侧栏顶部的图谱按钮、命令面板 › 打开关系图谱，或 Ctrl+Alt+2 打开；链接越多的笔记，节点越大。',
      '识别 Markdown 链接 [文字](路径.md)、图片，以及 Obsidian 风格的 [[双链]]（支持 [[名称|别名]]、[[名称#标题]]、[[文件夹/名称]]），代码块里的链接不算。',
      '指向节点：高亮它和直接相连的笔记，其余变淡；点击打开，右键可在侧栏中显示或以它为中心查看本地图谱。',
      '拖动节点调整位置，拖动空白处平移，滚轮围绕指针缩放，双击空白处适应窗口；左上角搜索，Enter 打开最匹配的笔记。',
      '图谱选项：本地图谱（只看当前笔记附近 1–3 层）、显示附件、显示未创建的笔记（空心圆，点击可创建）、显示孤立笔记。',
      '切回图谱时自动按已保存的内容更新，位置保持不变；只重新读取改动过的笔记。'
    ],
    permissions: [{ label: '读取文件', detail: '读取工作区里的 Markdown 笔记来查找链接；只有你确认创建未创建的笔记时才会新建文件。' }]
  },
  {
    id: 'anchor',
    name: 'Markdown 锚点与注释清理',
    icon: 'anchor',
    version: '1.0.0',
    summary: '阅读与预览时自动隐藏 Markdown 中裸露的 <a id="…"> 锚点与 <!-- … --> 注释，同时保持目录点击跳转；支持一键批量清理并转换为原生标题跳转。',
    setting: 'pluginAnchor',
    features: [
      '阅读与编辑模式下自动隐藏孤立的 <a id="…"></a> 锚点与 <!-- … --> 注释备注，不再露出影响排版的标记代码，光标移上去时才展开显示源码。',
      '即使尚未清理源文件，点击目录里的 (#英文锚点) 链接也能自动识别标题附近的 <a id="…"></a> 并精准跳转到对应章节。',
      '「清理当前文档」：一键移除当前笔记中的 <a id> 锚点与 <!-- --> 注释，并将目录中的 (#旧锚点) 无损替换为原生 Markdown 标题锚点（可用 Ctrl+Z 撤销）。',
      '「批量清理文件夹」：一秒扫描并修复当前打开文件夹内所有 Markdown 文档；代码块（```）与行内代码（`…`）内的内容保持原样，绝不误删。'
    ],
    permissions: [
      { label: '修改文档', detail: '仅在你点击「清理当前文档」或「批量清理文件夹」时清理 Markdown 锚点与注释并更新目录链接；当前文档支持随时撤销。' }
    ]
  },
  {
    id: 'reading-status',
    name: '阅读状态',
    icon: 'reading-status',
    version: '1.0.0',
    summary: '给 PDF、Markdown 等本地文件标记未读、在读或已读。',
    setting: 'pluginReadingStatus',
    features: [
      '右键文件，在「阅读状态」一行直接点选未读、在读或已读；再点一次当前状态即清除。功能区按钮标记当前打开的文件。',
      '文件列表在文件名右侧用小图标显示状态：空心圆是未读，半圆是在读，对勾是已读。打开文件时保持原状态。',
      '状态保存在本机。通过 xxpang 改名或移动文件时，状态跟着文件走。'
    ],
    permissions: [{ label: '本机状态记录', detail: '阅读状态单独保存在应用配置目录，文件正文保持原样。' }]
  },
  {
    id: 'document-tasks',
    name: '本文待办',
    icon: 'task-list',
    version: '1.0.0',
    setting: 'pluginDocumentTasks',
    contextual: true,
    summary: '把散落在当前 Markdown 里的复选项按章节收在一起，点一下回到原文。',
    features: [
      '从大纲右上角、更多菜单或命令面板打开，不占用左侧功能区。可以查看待完成、已完成或全部。',
      '清单读取当前标签页，包括尚未保存的修改。阅读模式只定位；在编辑或源码模式可以勾选，也可以撤销。'
    ],
    permissions: [{ label: '当前文档', detail: '仅使用当前编辑缓冲区，不扫描文件夹、不联网。主动切换完成状态使用编辑器的正常保存和撤销机制。' }]
  }
]

export function pluginEnabled(id: PluginId): boolean {
  const plugin = PLUGINS.find((p) => p.id === id)
  return plugin ? app.settings[plugin.setting] : false
}

/** Opens what was typed or selected: a URL as-is, anything else as a search. */
export function openInWebTab(text: string): void {
  if (!text.trim()) return
  if (!pluginEnabled('webview')) {
    ui.toast('请先在 设置 › 插件 中启用「网页视图」。', 'info')
    return
  }
  tabs.openWeb(toWebUrl(text, app.settings.webSearchEngine))
}

export async function promptWebPage(initial = ''): Promise<void> {
  const text = await ui.ask({
    title: '打开网页',
    value: initial,
    placeholder: '输入网址或要搜索的词',
    confirmLabel: '打开'
  })
  if (text) openInWebTab(text)
}

const NEW_PAGE = '\u0000new'
const CLEAR_LIST = '\u0000clear'

/** 插件 › 打开网页…: recent pages, a new page, or clearing the list. */
export function openWebPicker(): void {
  if (!pluginEnabled('webview')) {
    ui.toast('请先在 设置 › 插件 中启用「网页视图」。', 'info')
    return
  }
  const recent = recentPages()
  const items: PickerItem[] = [
    { id: NEW_PAGE, label: '新网页…', detail: '输入网址或要搜索的词' },
    ...recent.map((page) => ({ id: page.url, label: page.title || page.url, detail: page.title ? page.url : undefined })),
    ...(recent.length ? [{ id: CLEAR_LIST, label: '清空这个列表', detail: '忘掉最近打开的网页' }] : [])
  ]
  ui.openPicker({
    placeholder: '打开网页',
    items,
    onPick: (item) => {
      if (item.id === NEW_PAGE) void promptWebPage()
      else if (item.id === CLEAR_LIST) {
        clearRecentPages()
        ui.toast('已清空最近打开的网页。', 'success')
      } else tabs.openWeb(item.id)
    }
  })
}

async function openPluginFiles(kind: 'pdf' | 'html' | 'data'): Promise<void> {
  const file = tabs.fileOf(tabs.active)
  const base = file ? dirname(file) : workspace.root
  try {
    const paths = await call('dialog:open-files', base ?? null, kind)
    for (const path of paths) await tabs.openPath(path)
  } catch (error) {
    ui.toast(errorMessage(error), 'error')
  }
}

export async function openPdfDialog(): Promise<void> {
  if (!pluginEnabled('pdf')) {
    ui.toast('请先在 设置 › 插件 中启用「PDF 阅读器」。', 'info')
    return
  }
  await openPluginFiles('pdf')
}

export function openPluginSettings(): void {
  ui.settingsPlugin = null
  ui.settingsSection = 'plugins'
  ui.settingsOpen = true
}

function inspectPlugin(id: PluginId): void {
  ui.settingsPlugin = id
  ui.settingsSection = 'plugins'
  ui.settingsOpen = true
}

/** What clicking a plugin's icon next to the sidebar toggle does. */
export const PLUGIN_ACTIONS: Record<PluginId, { label: string; run: () => void }> = {
  webview: { label: '打开网页…', run: () => openWebPicker() },
  pdf: { label: '打开 PDF…', run: () => void openPdfDialog() },
  html: { label: '打开 HTML 文件…', run: () => void openHtmlDialog() },
  data: { label: '打开 CSV / TSV / JSON 文件…', run: () => void openDataDialog() },
  graph: { label: '打开关系图谱', run: () => void tabs.openGraph() },
  anchor: { label: '清理 Markdown 锚点与注释…', run: () => openAnchorPicker() },
  'document-tasks': { label: '查看本文待办', run: openDocumentTasks },
  'reading-status': {
    label: '标记当前文件…',
    run: () => {
      const path = tabs.fileOf(tabs.active)
      if (path) openReadingStatus(path, document.activeElement)
      else ui.toast('请打开一个本地文件，或在侧栏里右键要标记的文件。', 'info')
    }
  }
}

/** Counts `<a id="…"></a>` tags and `<!-- … -->` comments in the active Markdown document. */
export function activeMarkCounts(): { anchors: number; comments: number; total: number } {
  const id = tabs.activeId
  if (!id || !tabs.active?.markdown) return { anchors: 0, comments: 0, total: 0 }
  const text = tabs.textOf(id)
  return text ? countMarkdownMarks(text) : { anchors: 0, comments: 0, total: 0 }
}

/** Removes `<a id="…"></a>` anchors and/or `<!-- … -->` comments in the active Markdown document. */
export function cleanActiveAnchors(options: AnchorCleanOptions = {}): void {
  if (!pluginEnabled('anchor')) {
    ui.toast('请先在 设置 › 插件 中启用「Markdown 锚点与注释清理」。', 'info')
    return
  }
  const id = tabs.activeId
  if (!id || !tabs.active?.markdown) {
    ui.toast('请先打开一篇 Markdown 文档。', 'info')
    return
  }
  const text = tabs.textOf(id)
  if (!text) return
  const result = cleanMarkdownAnchors(text, options)
  if (!result.changed) {
    ui.toast('当前文档没有需要清理的 <a id> 锚点或 <!-- --> 注释。', 'info')
    return
  }
  tabs.applyUserEdit(id, result.text, 'input.clean')
  const parts: string[] = []
  if (result.anchorsRemoved > 0) parts.push(`清理 ${result.anchorsRemoved} 处 <a id> 锚点`)
  if (result.linksUpdated > 0) parts.push(`修复 ${result.linksUpdated} 处目录跳转`)
  if (result.commentsRemoved > 0) parts.push(`移除 ${result.commentsRemoved} 处 <!-- --> 注释`)
  ui.toast(`已${parts.join('，')}（可用 Ctrl+Z 撤销）。`, 'success')
}

/**
 * Batch-cleans `<a id="…"></a>` anchors and `<!-- … -->` comments across every
 * Markdown file in the open folder. Links between the files follow renamed
 * anchors; nothing is written before the user confirms the preview.
 */
export async function cleanWorkspaceAnchors(options: AnchorCleanOptions = {}): Promise<void> {
  if (!pluginEnabled('anchor')) {
    ui.toast('请先在 设置 › 插件 中启用「Markdown 锚点与注释清理」。', 'info')
    return
  }
  const root = workspace.root
  if (!root) {
    ui.toast('请先打开一个文件夹，或直接点击「清理当前文档」。', 'info')
    return
  }
  let mdFiles: string[]
  try {
    mdFiles = (await workspace.allFiles()).files.filter(isMarkdownPath)
  } catch (error) {
    ui.toast(`批量清理失败：${errorMessage(error)}`, 'error')
    return
  }
  if (!mdFiles.length) {
    ui.toast('当前文件夹中没有 Markdown 文件。', 'info')
    return
  }

  // Read everything first: open tabs give their current (possibly unsaved) text.
  const sources = new Map<string, { text: string; tabId?: string; file?: TextFile }>()
  let failed = 0
  for (const path of mdFiles) {
    const tab = tabs.findByPath(path)
    if (tab) {
      sources.set(path, { text: tabs.textOf(tab.id) ?? '', tabId: tab.id })
      continue
    }
    try {
      const file = await call('fs:read', path)
      sources.set(path, { text: file.text, file })
    } catch {
      failed++
    }
  }

  const plan = planBatchClean(
    [...sources].map(([path, source]) => ({ path, text: source.text })),
    (from, link) => resolveLinkPath(dirname(from), link),
    options
  )
  if (!plan.length) {
    ui.toast(`已扫描 ${sources.size} 个 Markdown 文件，均无可清理的锚点或注释。`, 'success')
    return
  }
  const sum = (pick: (r: AnchorCleanResult) => number) => plan.reduce((n, p) => n + pick(p.result), 0)
  const details = [
    sum((r) => r.anchorsRemoved) && `清理 ${sum((r) => r.anchorsRemoved)} 处锚点`,
    sum((r) => r.linksUpdated) && `更新 ${sum((r) => r.linksUpdated)} 处链接`,
    sum((r) => r.commentsRemoved) && `移除 ${sum((r) => r.commentsRemoved)} 处注释`
  ].filter(Boolean)
  const ok = await ui.confirm({
    message: `要清理 ${plan.length} 个 Markdown 文件吗？`,
    detail: `${details.join('，')}。原内容会存入历史版本；已打开且有未保存修改的文件只改编辑器内容，不自动保存。`,
    confirmLabel: '开始清理'
  })
  if (!ok) return

  let fixed = 0
  let skipped = 0
  for (const { path, result } of plan) {
    const source = sources.get(path)!
    try {
      if (source.tabId) {
        const tab = tabs.meta(source.tabId)
        const wasDirty = tab?.dirty ?? true
        if (!tabs.applyUserEdit(source.tabId, result.text, 'input.clean')) {
          skipped++
          continue
        }
        if (!wasDirty) await tabs.save(source.tabId, { auto: true })
        fixed++
        continue
      }
      const file = source.file!
      const saved = await call('fs:write', { path: file.path, text: result.text, eol: file.eol, bom: file.bom, expectedMtimeMs: file.mtimeMs, overwrite: false })
      if (saved.status !== 'saved') {
        skipped++
        continue
      }
      void call('history:record', file.path, file.text, result.text).catch(() => undefined)
      fixed++
    } catch {
      failed++
    }
  }
  const problems = [skipped && `${skipped} 个文件在清理期间被外部修改，已跳过`, failed && `${failed} 个文件读写失败`].filter(Boolean)
  ui.toast(
    `已清理 ${fixed} 个 Markdown 文件（${details.join('，')}）${problems.length ? `；${problems.join('，')}` : ''}。`,
    problems.length ? 'info' : 'success'
  )
}

/** Ribbon / Command Palette picker for the Markdown anchor & comment cleaner plugin. */
export function openAnchorPicker(): void {
  if (!pluginEnabled('anchor')) {
    ui.toast('请先在 设置 › 插件 中启用「Markdown 锚点与注释清理」。', 'info')
    return
  }
  const activeMd = tabs.active?.markdown ? tabs.active : null
  const counts = activeMarkCounts()
  const items: PickerItem[] = []
  if (activeMd) {
    items.push({
      id: 'clean-active-all',
      label: `清理当前文档“${activeMd.title}”（锚点 + 注释）`,
      detail:
        counts.total > 0
          ? `发现 ${counts.anchors} 处 <a id> 锚点、${counts.comments} 处 <!-- --> 注释，点击一键清理并修复目录`
          : '当前文档未发现裸露的 <a id> 锚点或 <!-- --> 注释'
    })
    if (counts.anchors > 0 && counts.comments > 0) {
      items.push({
        id: 'clean-active-anchors',
        label: `仅清理当前文档的 <a id> 锚点并修复目录（${counts.anchors} 处）`,
        detail: '保留文档中的 <!-- … --> 注释备注'
      })
      items.push({
        id: 'clean-active-comments',
        label: `仅清理当前文档的 <!-- … --> 注释备注（${counts.comments} 处）`,
        detail: '保留文档中的 <a id> 标签'
      })
    }
  }
  if (workspace.root) {
    items.push({
      id: 'clean-folder',
      label: `批量清理文件夹“${basename(workspace.root)}”中的所有 Markdown`,
      detail: '自动扫描所有 .md 文件，移除 <a id> 锚点与 <!-- --> 注释并更新目录跳转链接'
    })
  }
  items.push({
    id: 'settings',
    label: '打开「Markdown 锚点与注释清理」插件设置…'
  })
  ui.openPicker({
    placeholder: 'Markdown 锚点与注释清理',
    items,
    onPick: (item) => {
      if (item.id === 'clean-active-all') cleanActiveAnchors()
      else if (item.id === 'clean-active-anchors') cleanActiveAnchors({ anchors: true, comments: false })
      else if (item.id === 'clean-active-comments') cleanActiveAnchors({ anchors: false, comments: true })
      else if (item.id === 'clean-folder') void cleanWorkspaceAnchors()
      else inspectPlugin('anchor')
    }
  })
}

export async function openHtmlDialog(): Promise<void> {
  if (!pluginEnabled('html')) {
    ui.toast('请先在 设置 › 插件 中启用「HTML 查看器」。', 'info')
    return
  }
  await openPluginFiles('html')
}

export async function openDataDialog(): Promise<void> {
  if (!pluginEnabled('data')) {
    ui.toast('请先在 设置 › 插件 中启用「数据查看器」。', 'info')
    return
  }
  await openPluginFiles('data')
}

/** Right-click menu of a plugin icon. */
export function pluginContextMenu(plugin: PluginInfo): MenuEntry[] {
  return [
    { label: PLUGIN_ACTIONS[plugin.id].label, run: PLUGIN_ACTIONS[plugin.id].run },
    'separator',
    { label: '插件设置…', run: () => inspectPlugin(plugin.id) },
    { label: `关闭「${plugin.name}」`, run: () => void app.updateSettings({ [plugin.setting]: false }) }
  ]
}
