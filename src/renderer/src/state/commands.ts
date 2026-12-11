/**
 * The single command registry. Global shortcuts, the editor keymap and the
 * command palette all read from this list, so they can never disagree.
 */
import { runHistoryStep } from '../editor/history-step'
import { gotoLine, openSearchPanel, selectNextOccurrence, selectSelectionMatches } from '@codemirror/search'
import type { EditorView, KeyBinding } from '@codemirror/view'
import { insertBlock, insertCodeBlock, insertLink, insertMathBlock, setHeading, toggleBlock, toggleWrap } from '../editor/formatting'
import { NEW_TABLE } from '../editor/tables'
import { toggleTaskAt } from '../editor/widgets'
import { call, send } from '../lib/api'
import { eventKeySpec, formatKeySpec, normalizeKeySpec } from '../lib/keys'
import { zoomViewer } from '../lib/viewer-zoom'
import { stepColumn } from '../lib/column-width'
import { setShortcutResolver } from '../lib/shortcut-hints'
import { app } from './app.svelte'
import * as actions from './actions'
import * as mathTools from './math-tools'
import { searchInFiles } from './search'
import * as compare from './compare'
import { copyAsWord } from './word'
import * as plugins from './plugins'
import { tabs } from './tabs.svelte'
import { notes } from './notes.svelte'
import { ui, type PickerItem } from './ui.svelte'
import { workspace } from './workspace.svelte'

export interface Command {
  id: string
  title: string
  category: string
  keys?: string[]
  /** App-level command, run from anywhere. */
  run?: () => unknown
  /** Editor command, run against the active document's view. */
  editor?: (view: EditorView) => boolean
  /** The keys are bound by CodeMirror itself; listed here for display. */
  builtinKeys?: boolean
  /** Editor command that the window also runs when the editor does not have focus. */
  anywhere?: boolean
  when?: () => boolean
}

const hasTab = () => tabs.activeId !== null
const hasWorkspace = () => workspace.root !== null
const activeId = () => tabs.activeId
const isMarkdownTab = () => tabs.active?.markdown === true

function dispatch(view: EditorView, spec: Parameters<EditorView['dispatch']>[0]): boolean {
  view.dispatch(spec)
  return true
}

function toggleTask(view: EditorView): boolean {
  const line = view.state.doc.lineAt(view.state.selection.main.head)
  if (/^\s*(?:[-*+]|\d+[.)]) \[[ xX]\]/.test(line.text)) {
    const spec = toggleTaskAt(view.state, line.from)
    return spec ? dispatch(view, spec) : false
  }
  return dispatch(view, toggleBlock(view.state, 'task'))
}

/** Interface scale steps for the zoom commands. */
const UI_SCALE_STEPS = [0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2]

function stepUiScale(direction: 1 | -1): void {
  const current = app.uiScale.factor
  const next =
    direction > 0
      ? (UI_SCALE_STEPS.find((v) => v > current + 0.001) ?? UI_SCALE_STEPS[UI_SCALE_STEPS.length - 1])
      : ([...UI_SCALE_STEPS].reverse().find((v) => v < current - 0.001) ?? UI_SCALE_STEPS[0])
  void app.updateSettings({ uiScale: next })
  ui.toast(`界面缩放 ${Math.round(next * 100)}%`)
}

const headingCommands: Command[] = [1, 2, 3, 4, 5, 6].map((level) => ({
  id: `format.heading${level}`,
  title: `Heading ${level}`,
  category: 'Format',
  keys: [`Mod-${level}`],
  editor: (view) => dispatch(view, setHeading(view.state, level))
}))

/** Width the text column can take in the editor (the pads are at least 40 px each). */
function visibleColumn(): number {
  return Math.max(0, (tabs.view?.scrollDOM.clientWidth ?? window.innerWidth) - (app.settings.alignLeft ? 88 : 80))
}

const columnFills = () => app.settings.editorWidth >= visibleColumn()

/** 正文加宽 / 变窄 change what is seen, or say why they can't. */
function stepColumnWidth(direction: 1 | -1): void {
  if (app.settings.alignLeft) return ui.toast('靠左时正文占满窗口，切换到居中后才能调宽度。', 'info')
  const { width, changed } = stepColumn(app.settings.editorWidth, visibleColumn(), direction)
  if (changed) void app.updateSettings({ editorWidth: width })
  else ui.toast(direction > 0 ? '正文已占满窗口宽度。' : '正文已是最窄。', 'info')
}

export const COMMANDS: Command[] = [
  // File
  { id: 'file.new', title: 'New File', category: 'File', keys: ['Mod-n'], run: () => tabs.newUntitled() },
  { id: 'file.open', title: 'Open File…', category: 'File', keys: ['Mod-o'], run: actions.openFileDialog },
  {
    id: 'file.openInWindow',
    title: '在新窗口打开当前 Markdown',
    category: 'File',
    when: () => Boolean(tabs.active?.markdown && tabs.active.path),
    run: () => actions.openMarkdownWindow(tabs.active!.path!)
  },
  { id: 'file.openFolder', title: 'Open Folder…', category: 'File', keys: ['Mod-Shift-o'], run: actions.openFolderDialog },
  { id: 'file.save', title: 'Save', category: 'File', keys: ['Mod-s'], when: hasTab, run: () => tabs.save(activeId()!) },
  {
    id: 'file.saveAs',
    title: 'Save As…',
    category: 'File',
    keys: ['Mod-Shift-s'],
    when: hasTab,
    run: () => tabs.save(activeId()!, { saveAs: true })
  },
  {
    id: 'file.export',
    title: 'Export… (PDF / HTML / PNG)',
    category: 'File',
    keys: ['Mod-Shift-e'],
    when: isMarkdownTab,
    run: () => {
      if (ui.exportTabId) return
      tabs.commitCellEdit()
      ui.exportTabId = activeId()
    }
  },
  { id: 'file.saveAll', title: 'Save All', category: 'File', keys: ['Mod-Alt-s'], run: () => tabs.saveAll() },
  {
    id: 'file.reload',
    title: 'Reload from Disk',
    category: 'File',
    when: () => Boolean(tabs.active?.path),
    run: () => tabs.reloadFromDisk(activeId()!)
  },
  {
    id: 'file.reveal',
    title: 'Reveal Active File in File Manager',
    category: 'File',
    when: () => Boolean(tabs.active?.path),
    run: () => call('shell:reveal', tabs.active!.path!)
  },
  {
    id: 'file.copyPath',
    title: 'Copy Active File Path',
    category: 'File',
    when: () => Boolean(tabs.active?.path),
    run: () => actions.copyPath(tabs.active?.path)
  },

  // Tabs
  { id: 'tab.close', title: 'Close Tab', category: 'Tabs', keys: ['Mod-w'], when: hasTab, run: () => tabs.close(activeId()!) },
  { id: 'tab.reopen', title: 'Reopen Closed Tab', category: 'Tabs', keys: ['Mod-Shift-t'], run: () => tabs.reopenClosed() },
  { id: 'tab.next', title: 'Next Tab', category: 'Tabs', keys: ['Ctrl-Tab', 'Mod-Shift-]'], run: () => tabs.cycle(1) },
  { id: 'tab.previous', title: 'Previous Tab', category: 'Tabs', keys: ['Ctrl-Shift-Tab', 'Mod-Shift-['], run: () => tabs.cycle(-1) },

  // Workspace
  { id: 'workspace.quickOpen', title: 'Go to File…', category: 'Go', keys: ['Mod-p'], run: actions.quickOpen },
  {
    id: 'workspace.newFile',
    title: 'New File in Folder…',
    category: 'Folder',
    when: hasWorkspace,
    run: () => actions.createEntry(workspace.root!, 'file')
  },
  {
    id: 'workspace.star',
    title: 'Star / Unstar Active File',
    category: 'Folder',
    when: () => Boolean(tabs.active?.path),
    run: () => workspace.toggleStar(tabs.active!.path!)
  },
  { id: 'workspace.reveal', title: 'Reveal Active File in Sidebar', category: 'Folder', when: hasWorkspace, run: actions.revealActiveInSidebar },
  { id: 'workspace.refresh', title: 'Refresh File Tree', category: 'Folder', when: hasWorkspace, run: () => workspace.refresh() },
  {
    id: 'workspace.close',
    title: 'Close Folder',
    category: 'Folder',
    when: hasWorkspace,
    run: () => {
      workspace.close()
      tabs.syncWatchedFiles()
    }
  },

  // View
  { id: 'view.uiZoomIn', title: 'Enlarge Interface (界面放大)', category: 'View', run: () => stepUiScale(1) },
  { id: 'view.uiZoomOut', title: 'Shrink Interface (界面缩小)', category: 'View', run: () => stepUiScale(-1) },
  { id: 'view.uiZoomAuto', title: 'Interface Size: Automatic (界面缩放：自动)', category: 'View', run: () => void app.updateSettings({ uiScale: 'auto' }) },
  { id: 'view.palette', title: 'Show All Commands', category: 'View', keys: ['Mod-Shift-p', 'F1'], run: () => openCommandPalette() },
  { id: 'notes.toggle', title: 'Show Notes', category: 'Notes', run: () => notes.toggle() },
  { id: 'format.checklist', title: 'Checklist', category: 'Format', when: isMarkdownTab, run: () => actions.toggleChecklist() },
  { id: 'notes.new', title: 'New Note', category: 'Notes', keys: ['Mod-Alt-n'], run: () => notes.create() },
  {
    id: 'view.sidebar',
    title: 'Toggle Sidebar',
    category: 'View',
    keys: ['Mod-\\'],
    run: () => {
      app.sidebarVisible = !app.sidebarVisible
    }
  },
  {
    id: 'view.alignLeft',
    title: 'Toggle Left Align',
    category: 'View',
    keys: ['Mod-Alt-l'],
    run: () => {
      const toLeft = !app.settings.alignLeft
      void app.updateSettings({ alignLeft: toLeft })
      if (!toLeft && columnFills()) ui.toast('正文已占满窗口宽度，变窄正文后才能看出居中。', 'info')
    }
  },
  {
    id: 'view.graph',
    title: '打开关系图谱',
    category: 'View',
    keys: ['Mod-Alt-2'],
    when: () => app.settings.pluginGraph,
    run: () => void tabs.openGraph()
  },
  {
    id: 'view.outline',
    title: 'Toggle Outline',
    category: 'View',
    keys: ['Mod-Alt-1'],
    run: () => {
      app.outlineVisible = !app.outlineVisible
    }
  },
  {
    id: 'view.cycleMode',
    title: 'Switch Document Mode (Edit / Reading / Source)',
    category: 'View',
    keys: ['Mod-Shift-m'],
    when: isMarkdownTab,
    run: () => tabs.cycleMode(activeId()!, 1)
  },
  { id: 'view.modeEdit', title: 'Edit Mode', category: 'View', when: isMarkdownTab, run: () => tabs.setMode(activeId()!, 'edit') },
  {
    id: 'view.modeReading',
    title: 'Reading Mode',
    category: 'View',
    when: isMarkdownTab,
    run: () => tabs.setMode(activeId()!, 'reading')
  },
  {
    id: 'view.modeSource',
    title: 'Source Mode',
    category: 'View',
    when: isMarkdownTab,
    run: () => tabs.setMode(activeId()!, 'source')
  },
  {
    id: 'view.widerColumn',
    title: 'Wider Text Column',
    category: 'View',
    run: () => stepColumnWidth(1)
  },
  {
    id: 'view.narrowerColumn',
    title: 'Narrower Text Column',
    category: 'View',
    run: () => stepColumnWidth(-1)
  },
  { id: 'view.theme', title: 'Select Theme…', category: 'View', run: actions.selectTheme },
  { id: 'view.appearance', title: 'Toggle Light / Dark', category: 'View', run: actions.toggleAppearance },
  // HTML pages and PDFs zoom themselves; documents change the font size.
  { id: 'view.zoomIn', title: 'Zoom In / Increase Font Size', category: 'View', keys: ['Mod-=', 'Mod-Shift-='], run: () => zoomViewer(tabs.activeId, 'in') || actions.changeFontSize(1) },
  { id: 'view.zoomOut', title: 'Zoom Out / Decrease Font Size', category: 'View', keys: ['Mod--'], run: () => zoomViewer(tabs.activeId, 'out') || actions.changeFontSize(-1) },
  { id: 'view.zoomReset', title: 'Reset Zoom / Font Size', category: 'View', keys: ['Mod-Alt-0'], run: () => zoomViewer(tabs.activeId, 'reset') || actions.changeFontSize(null) },

  // App
  {
    id: 'app.settings',
    title: 'Settings…',
    category: 'Preferences',
    keys: ['Mod-,'],
    run: () => {
      ui.settingsOpen = true
    }
  },
  {
    id: 'app.background',
    title: 'Background & Glass…',
    category: 'Preferences',
    run: () => {
      ui.settingsSection = 'background'
      ui.settingsOpen = true
    }
  },
  {
    id: 'app.plugins',
    title: 'Plugins…',
    category: 'Preferences',
    run: () => {
      ui.settingsSection = 'plugins'
      ui.settingsOpen = true
    }
  },
  { id: 'plugin.openWeb', title: '打开网页…', category: '插件', when: () => app.settings.pluginWebView, run: plugins.openWebPicker },
  {
    id: 'plugin.openPdf',
    title: '打开 PDF…',
    category: '插件',
    when: () => app.settings.pluginPdf,
    run: () => void plugins.openPdfDialog()
  },
  {
    id: 'plugin.cleanAnchors',
    title: '清理当前文档 Markdown 锚点与注释并修复目录',
    category: '插件',
    when: () => app.settings.pluginAnchor && isMarkdownTab(),
    run: () => plugins.cleanActiveAnchors()
  },
  {
    id: 'plugin.cleanFolderAnchors',
    title: '批量清理文件夹内所有 Markdown 的锚点与注释',
    category: '插件',
    when: () => app.settings.pluginAnchor && hasWorkspace(),
    run: () => void plugins.cleanWorkspaceAnchors()
  },
  { id: 'app.settingsFile', title: 'Open Settings File (settings.yaml)', category: 'Preferences', run: actions.openSettingsFile },
  {
    id: 'app.devtools',
    title: 'Toggle Developer Tools',
    category: 'Developer',
    keys: ['F12', 'Mod-Shift-i'],
    run: () => send('app:toggle-devtools', undefined)
  },

  // Highlights work in reading mode too, so they run on the window, not the editor keymap.
  { id: 'format.highlight', title: 'Highlight (Yellow)', category: 'Format', keys: ['Mod-Shift-h'], when: isMarkdownTab, run: () => actions.applyMark('yellow') },
  { id: 'format.highlightGreen', title: 'Highlight (Green)', category: 'Format', when: isMarkdownTab, run: () => actions.applyMark('green') },
  { id: 'format.highlightBlue', title: 'Highlight (Blue)', category: 'Format', when: isMarkdownTab, run: () => actions.applyMark('blue') },
  { id: 'format.highlightRed', title: 'Highlight (Red)', category: 'Format', when: isMarkdownTab, run: () => actions.applyMark('red') },
  { id: 'format.underline', title: 'Underline', category: 'Format', keys: ['Mod-u'], when: isMarkdownTab, run: () => actions.applyMark('underline') },
  { id: 'format.highlightClear', title: 'Remove Highlight and Underline', category: 'Format', when: isMarkdownTab, run: () => actions.clearMarks() },

  // Format (editor scope)
  { id: 'format.bold', title: 'Bold', category: 'Format', keys: ['Mod-b'], editor: (v) => dispatch(v, toggleWrap(v.state, '**')) },
  { id: 'format.italic', title: 'Italic', category: 'Format', keys: ['Mod-i'], editor: (v) => dispatch(v, toggleWrap(v.state, '*')) },
  {
    id: 'format.strike',
    title: 'Strikethrough',
    category: 'Format',
    keys: ['Mod-Shift-x'],
    editor: (v) => dispatch(v, toggleWrap(v.state, '~~'))
  },
  { id: 'format.code', title: 'Inline Code', category: 'Format', keys: ['Mod-e'], editor: (v) => dispatch(v, toggleWrap(v.state, '`')) },
  { id: 'format.link', title: 'Insert Link', category: 'Format', keys: ['Mod-k'], editor: (v) => dispatch(v, insertLink(v.state)) },
  ...headingCommands,
  { id: 'format.paragraph', title: 'Paragraph', category: 'Format', keys: ['Mod-0'], editor: (v) => dispatch(v, setHeading(v.state, 0)) },
  { id: 'format.quote', title: 'Quote', category: 'Format', keys: ['Mod-Alt-q'], editor: (v) => dispatch(v, toggleBlock(v.state, 'quote')) },
  { id: 'format.bullet', title: 'Bulleted List', category: 'Format', keys: ['Mod-Alt-u'], editor: (v) => dispatch(v, toggleBlock(v.state, 'bullet')) },
  { id: 'format.ordered', title: 'Numbered List', category: 'Format', keys: ['Mod-Alt-o'], editor: (v) => dispatch(v, toggleBlock(v.state, 'ordered')) },
  { id: 'format.task', title: 'Task List / Toggle Task', category: 'Format', keys: ['Mod-Alt-Enter'], editor: toggleTask },
  { id: 'format.codeBlock', title: 'Code Block', category: 'Format', keys: ['Mod-Alt-c'], editor: (v) => dispatch(v, insertCodeBlock(v.state)) },

  // Edit (bound by CodeMirror; listed for the palette)
  { id: 'format.mathInline', title: 'Inline Formula', category: 'Format', editor: (v) => dispatch(v, toggleWrap(v.state, '$')) },
  { id: 'format.mathBlock', title: 'Insert Formula Block', category: 'Format', editor: (v) => dispatch(v, insertMathBlock(v.state)) },
  { id: 'format.table', title: 'Insert Table', category: 'Format', editor: (v) => dispatch(v, insertBlock(v.state, NEW_TABLE, 2)) },
  { id: 'format.rule', title: 'Insert Divider', category: 'Format', editor: (v) => dispatch(v, insertBlock(v.state, '---')) },
  { id: 'format.image', title: 'Insert Image…', category: 'Format', when: () => tabs.active?.markdown === true, run: () => void actions.insertImageDialog() },
  { id: 'edit.copyWord', title: '复制为 Word 格式（公式可编辑）', category: 'Edit', keys: ['Mod-Shift-c'], when: isMarkdownTab, run: () => void copyAsWord() },
  { id: 'file.history', title: '文件历史版本… (Local History)', category: 'File', when: hasTab, run: () => compare.showHistory() },
  { id: 'file.compare', title: '与其他文件比较… (Compare with File)', category: 'File', when: hasTab, run: () => compare.compareWithFile() },
  { id: 'workspace.search', title: '全文搜索 (Search in Files)', category: 'Workspace', keys: ['Mod-Shift-f'], run: () => searchInFiles() },
  { id: 'math.check', title: '检查公式问题 (Check Formulas)', category: 'Math', when: isMarkdownTab, run: () => mathTools.checkFormulas() },
  { id: 'math.toDollar', title: '公式写法转为 $…$ / $$…$$', category: 'Math', when: isMarkdownTab, run: () => mathTools.convertDelimiters('dollar') },
  { id: 'math.toLatex', title: '公式写法转为 \\(…\\) / \\[…\\]', category: 'Math', when: isMarkdownTab, run: () => mathTools.convertDelimiters('latex') },
  // Also from the window: reading mode can't take keyboard focus, and a menu click moves it away.
  { id: 'edit.undo', title: 'Undo', category: 'Edit', keys: ['Mod-z'], builtinKeys: true, anywhere: true, editor: (v) => runHistoryStep(v, 'undo') },
  { id: 'edit.redo', title: 'Redo', category: 'Edit', keys: ['Mod-Shift-z', 'Mod-y'], builtinKeys: true, anywhere: true, editor: (v) => runHistoryStep(v, 'redo') },
  { id: 'edit.find', title: 'Find and Replace', category: 'Edit', keys: ['Mod-f'], builtinKeys: true, editor: openSearchPanel },
  { id: 'edit.nextOccurrence', title: 'Add Next Occurrence to Selection', category: 'Edit', keys: ['Mod-d'], builtinKeys: true, editor: selectNextOccurrence },
  { id: 'edit.allOccurrences', title: 'Select All Occurrences', category: 'Edit', keys: ['Mod-Shift-l'], builtinKeys: true, editor: selectSelectionMatches },
  { id: 'edit.gotoLine', title: 'Go to Line…', category: 'Edit', keys: ['Mod-Alt-g'], builtinKeys: true, editor: gotoLine }
]

export function runCommand(command: Command): void {
  if (command.when && !command.when()) return
  if (command.editor) {
    const view = tabs.view
    // Plugin tabs hide the editor; its commands must not touch it.
    if (!view || !tabs.activeId || tabs.active?.viewer) return
    view.focus()
    command.editor(view)
    return
  }
  void command.run?.()
}

export function runCommandById(id: string): void {
  const command = COMMANDS.find((c) => c.id === id)
  if (command) runCommand(command)
}

/** CodeMirror bindings for editor-scope commands. */
export function editorKeymap(): KeyBinding[] {
  return COMMANDS.filter((c) => c.editor && c.keys && !c.builtinKeys).flatMap((command) =>
    command.keys!.map((key) => ({ key, preventDefault: true, run: (view: EditorView) => command.editor!(view) }))
  )
}

/**
 * Commands whose shortcut can be changed in Settings > 快捷键. They run on
 * the window (also in reading mode), so a new key works at once; editor
 * keymap commands would need the editor rebuilt.
 */
export const CUSTOMIZABLE_SHORTCUTS: { id: string; label: string }[] = [
  { id: 'format.highlight', label: '黄色高亮' },
  { id: 'format.highlightGreen', label: '绿色高亮' },
  { id: 'format.highlightBlue', label: '蓝色高亮' },
  { id: 'format.highlightRed', label: '红色高亮' },
  { id: 'format.underline', label: '下划线' },
  { id: 'format.highlightClear', label: '清除高亮与下划线' }
]

/** Keys the editor and the system use themselves (copy, paste, select all…). */
const RESERVED_KEYS = ['Mod-a', 'Mod-c', 'Mod-v', 'Mod-x', 'Mod-z', 'Mod-y', 'Mod-Shift-z', 'Alt-F4', 'Mod-w', 'Mod-n', 'Mod-q']

/** The keys a command answers to: the user's own (Settings > 快捷键) or its defaults. */
export function commandKeys(command: Command): string[] {
  const own = CUSTOMIZABLE_SHORTCUTS.some((c) => c.id === command.id) ? app.settings.shortcuts?.[command.id] : undefined
  if (own === undefined) return command.keys ?? []
  return own ? [own] : []
}

export function defaultKeys(id: string): string[] {
  return COMMANDS.find((c) => c.id === id)?.keys ?? []
}

/**
 * Why `spec` cannot be the shortcut of command `id` (or the window
 * shortcut, with id null): it is already taken. Null when it is free.
 */
export function shortcutConflict(id: string | null, spec: string): string | null {
  const key = normalizeKeySpec(spec, app.isMac)
  if (RESERVED_KEYS.some((k) => normalizeKeySpec(k, app.isMac) === key)) return '这是系统或编辑器的常用快捷键'
  for (const command of COMMANDS) {
    if (command.id === id) continue
    if (commandKeys(command).some((k) => normalizeKeySpec(k, app.isMac) === key)) return `已被「${commandTitle(command)}」使用`
  }
  const window = app.settings.toggleWindowShortcut
  if (id !== null && window && normalizeKeySpec(window, app.isMac) === key) return '已被「显示/隐藏窗口」使用'
  return null
}

function commandTitle(command: Command): string {
  return CUSTOMIZABLE_SHORTCUTS.find((c) => c.id === command.id)?.label ?? command.title
}

export function shortcutLabel(command: Command): string | undefined {
  const key = commandKeys(command)[0]
  return key ? formatKeySpec(key, app.isMac) : undefined
}

export function openCommandPalette(): void {
  const items: PickerItem[] = COMMANDS.filter((c) => !c.when || c.when())
    .filter((c) => !c.editor || hasTab())
    .map((c) => ({ id: c.id, label: `${c.category}: ${c.title}`, hint: shortcutLabel(c) }))
  ui.openPicker({
    placeholder: 'Type a command',
    items,
    emptyText: 'No matching commands',
    onPick: (item) => runCommandById(item.id)
  })
}

/** App-scope shortcuts; editor shortcuts are handled by CodeMirror first. */
function isTextField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return target.matches('input, textarea, select') || (target.isContentEditable && !target.closest('.cm-editor'))
}

let bindingCache: { mac: boolean; own: Record<string, string>; map: Map<string, Command> } | null = null

/** Window-level shortcuts by normalized key, rebuilt when the user's own keys change. */
function windowBindings(): Map<string, Command> {
  const own = app.settings.shortcuts
  if (bindingCache?.mac === app.isMac && bindingCache.own === own) return bindingCache.map
  const map = new Map<string, Command>()
  for (const command of COMMANDS) {
    if (!command.run && !command.anywhere) continue
    for (const key of commandKeys(command)) map.set(normalizeKeySpec(key, app.isMac), command)
  }
  bindingCache = { mac: app.isMac, own, map }
  return map
}

setShortcutResolver({
  label: (id) => {
    const command = COMMANDS.find((c) => c.id === id)
    return command && shortcutLabel(command)
  },
  commandFor: (event) => windowBindings().get(eventKeySpec(event, app.isMac))?.id
})

export function installGlobalShortcuts(): () => void {
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing || ui.settingsOpen) return
    const command = windowBindings().get(eventKeySpec(event, app.isMac))
    if (!command) return
    // Text fields keep their own undo.
    if (command.editor && isTextField(event.target)) return
    event.preventDefault()
    runCommand(command)
  }
  window.addEventListener('keydown', onKeyDown)
  return () => window.removeEventListener('keydown', onKeyDown)
}
