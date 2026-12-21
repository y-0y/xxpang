/**
 * The single contract between the main process, the preload bridge and the
 * renderer. Every channel is declared here once; the preload refuses channels
 * that are not listed.
 */
import type { DraftContent, DraftInfo } from './drafts'
import type { NoteSummary } from './notes'
import type { ReadingStatus, ReadingStatusMap } from './reading-status'
import type { DocumentMode, Settings } from './settings'

export interface IpcError {
  code: string
  message: string
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: IpcError }

export type Eol = '\n' | '\r\n'

export interface AppInfo {
  platform: string
  isDev: boolean
  smoke: boolean
  /** Smoke runs that measure theme switches keep the cross-fade (XXPANG_SMOKE_ANIMATE). */
  smokeAnimate?: boolean
}

export interface UiScaleState {
  /** The zoom factor in effect (1 = 100%). */
  factor: number
  /** True when it follows the monitor ("auto"). */
  auto: boolean
}

export interface DirEntry {
  name: string
  path: string
  kind: 'file' | 'dir'
  /** Last modified, for sorting the tree. */
  mtimeMs: number
  /** Created; 0 when the file system does not record it. */
  birthtimeMs: number
}

/** What the sidebar shows when hovering an entry. */
export interface EntryInfo {
  kind: 'file' | 'dir'
  size: number
  mtimeMs: number
  /** 0 when the file system does not record a creation time. */
  birthtimeMs: number
}

export interface TextFile {
  path: string
  /** File contents without a BOM; line endings as found on disk. */
  text: string
  eol: Eol
  bom: boolean
  mtimeMs: number
}

export interface WriteRequest {
  path: string
  /** Text with `\n` line endings; converted to `eol` on disk. */
  text: string
  eol: Eol
  bom: boolean
  /** Modification time the caller last saw, or null for a new file. */
  expectedMtimeMs: number | null
  /** Write even if the file changed on disk since `expectedMtimeMs`. */
  overwrite: boolean
}

export type WriteResult =
  | { status: 'saved'; mtimeMs: number }
  | { status: 'conflict'; diskMtimeMs: number }

/** A node of the link graph: a note, a linked file, or a linked note that does not exist yet. */
export interface GraphNode {
  path: string
  name: string
  kind: 'note' | 'file' | 'missing'
}

export interface GraphData {
  root: string
  nodes: GraphNode[]
  /** Undirected links as pairs of node indexes. */
  links: [number, number][]
  /** The workspace has more files than were scanned. */
  truncated: boolean
}

/** A line of another note that links to the current one. */
export interface Backlink {
  path: string
  /** 1-based. */
  line: number
  /** The line's text, trimmed. */
  text: string
}

export interface FileList {
  files: string[]
  truncated: boolean
}

/** One full-text search match (see shared/text-search). */
export interface SearchHit {
  path: string
  line: number
  column: number
  length: number
  offset: number
  preview: string
  previewFrom: number
  previewTo: number
}

/** A saved snapshot of a document (local version history). */
export interface HistoryEntry {
  id: string
  /** When it was taken (ms since 1970). */
  time: number
  /** Length in characters. */
  size: number
}

export interface SearchResult {
  hits: SearchHit[]
  /** True when the match limit cut the search short. */
  truncated: boolean
  /** Number of files searched. */
  files: number
}

export interface WindowBounds {
  x: number
  y: number
  width: number
  height: number
  maximized: boolean
}

/** Plain paths use the normal opener; source tabs bypass the file viewer. */
export type SessionFile = string | { path: string; asText: true }

/** Session state owned by the renderer. Window geometry is owned by main. */
export interface SessionUpdate {
  workspace: string | null
  /** The last folder successfully opened, used by the welcome page. */
  lastWorkspace: string | null
  openFiles: SessionFile[]
  activeFile: SessionFile | null
  expandedDirs: string[]
  sidebarVisible: boolean
  sidebarWidth: number
  outlineVisible: boolean
  outlineWidth: number
  /** Folders in sidebar order. */
  recentWorkspaces: string[]
  starredFiles: string[]
  /** Icon design of each folder (shared/folder-icons.ts), keyed by folder path. */
  folderIcons: Record<string, string>
  /** Editor background of the last theme, used to avoid a startup flash. */
  background: string | null
}

export interface Session extends SessionUpdate {
  window: WindowBounds | null
}

export interface SettingsLoad {
  settings: Settings
  /** Set when settings.yaml exists but could not be parsed. */
  error?: string
}

export interface FsEvent {
  kind: 'add' | 'change' | 'unlink' | 'addDir' | 'unlinkDir'
  path: string
}

export interface OpenPaths {
  dirs: string[]
  files: string[]
}

export const TAB_DRAG_TYPE = 'application/x-xxpang-markdown-tab'

/** A Markdown tab's unsaved buffer and the disk version it was based on. */
export interface MarkdownTabTransfer {
  recovered?: Pick<DraftContent, 'sourcePath' | 'title'>
  path: string | null
  title: string
  mode: DocumentMode
  eol: Eol
  editor: unknown
  savedText: string
  mtimeMs: number | null
  bom: boolean
  missing: boolean
  conflict: boolean
}

export interface TabDrop {
  token: string
  before: string | null
  detach: boolean
}

/** Colors of the native Windows/Linux caption buttons. */
export interface TitleBarColors {
  /** #rrggbb or #rrggbbaa. */
  color: string
  symbolColor: string
}

export type ExportFormat = 'pdf' | 'html' | 'png' | 'docx'

export interface ExportRequest {
  format: ExportFormat
  /** Complete HTML document (see renderer lib/export-html.ts); empty for .docx. */
  html: string
  /** The finished .docx file (built in the renderer, see lib/docx.ts). */
  docx?: Uint8Array
  suggestedPath: string
  pdf?: {
    pageSize: string
    landscape: boolean
    /** 0.1 to 2. */
    scale: number
    margins: 'none' | 'narrow' | 'normal' | 'wide'
    background: boolean
  }
  png?: { width: number; highResolution: boolean }
}

export type OpenFileKind = 'pdf' | 'html' | 'data'

export interface InvokeMap {
  'app:info': { args: []; result: AppInfo }
  /** Whether the show / hide window shortcut is registered (another program may hold it). */
  'drafts:put': { args: [tab: string, content: DraftContent]; result: void }
  'drafts:clear': { args: [tab: string]; result: void }
  'drafts:clear-window': { args: []; result: void }
  'drafts:list': { args: []; result: DraftInfo[] }
  'drafts:read': { args: [id: string]; result: DraftContent }
  'drafts:discard': { args: [id: string]; result: void }
  'drafts:adopt': { args: [id: string, tab: string]; result: void }
  'app:window-shortcut': { args: []; result: { spec: string; ok: boolean; error?: string } }
  'app:take-launch-paths': { args: []; result: OpenPaths }
  'window:open-markdown': { args: [path: string]; result: void }
  'tab:transfer': { args: [token: string, snapshot: MarkdownTabTransfer | null]; result: boolean }
  'fs:read': { args: [path: string]; result: TextFile }
  /** For read-only viewers: also decodes GBK and UTF-16 (editing stays UTF-8). */
  'fs:read-for-viewing': { args: [path: string]; result: { text: string; encoding: string } }
  'fs:write': { args: [request: WriteRequest]; result: WriteResult }
  'fs:list-dir': { args: [path: string]; result: DirEntry[] }
  'fs:stat': { args: [path: string]; result: EntryInfo }
  'fs:list-files': { args: [root: string]; result: FileList }
  /** Local version history: record a save (`before`: the text it replaced, or null). */
  'history:record': { args: [path: string, before: string | null, after: string]; result: void }
  'history:list': { args: [path: string]; result: HistoryEntry[] }
  'history:read': { args: [path: string, id: string]; result: string }
  /** Full-text search in a folder; `exclude` lists files the renderer searches itself (unsaved edits). */
  'fs:search': { args: [root: string, query: string, exclude: string[], requestId?: string]; result: SearchResult }
  'fs:cancel-search': { args: [requestId: string]; result: void }
  'fs:create-file': { args: [dir: string, name: string]; result: string }
  'fs:create-folder': { args: [dir: string, name: string]; result: string }
  'fs:rename': { args: [path: string, newName: string]; result: string }
  'fs:trash': { args: [path: string]; result: void }
  /** Notes: the folder they live in, and its notes (both create the folder). */
  'notes:dir': { args: []; result: string }
  'notes:list': { args: []; result: NoteSummary[] }
  'notes:create': { args: []; result: string }
  'notes:restore': { args: [path: string, text: string, bom: boolean]; result: void }
  'notes:pin': { args: [path: string, pinned: boolean]; result: void }
  'reading-status:list': { args: []; result: ReadingStatusMap }
  'reading-status:set': { args: [path: string, status: ReadingStatus | null]; result: void }
  'fs:classify': { args: [paths: string[]]; result: OpenPaths }
  /** Copies files into a folder, never overwriting; returns the new paths. */
  'fs:import': { args: [paths: string[], dir: string]; result: string[] }
  /** Moves or copies an entry into a folder; returns its new path. */
  /** Saves image bytes in a folder (created if needed), numbering on a clash; returns the path. */
  'fs:save-image': { args: [dir: string, name: string, data: Uint8Array]; result: string }
  'fs:move': { args: [path: string, dir: string, options: { copy: boolean; keepBoth: boolean; originalName?: string }]; result: string }
  'dialog:open-folder': { args: []; result: string | null }
  'dialog:open-files': { args: [defaultDir: string | null, kind?: OpenFileKind]; result: string[] }
  'dialog:open-images': { args: [defaultDir: string | null]; result: string[] }
  'dialog:save-file': { args: [defaultPath: string]; result: string | null }
  'shell:open-external': { args: [url: string]; result: void }
  'export:run': { args: [request: ExportRequest]; result: string | null }
  'background:import': { args: []; result: string | null }
  'background:list': { args: []; result: string[] }
  'background:delete': { args: [name: string]; result: void }
  /** PlantUML source -> SVG via local Java. */
  'diagram:plantuml': { args: [source: string, dark: boolean]; result: string }
  /** An SVG diagram drawn as PNG at 2× (Mermaid labels cannot go through a canvas), for .docx export. */
  'diagram:png': { args: [svg: string, width: number, height: number]; result: Uint8Array }
  /** A local image's bytes and MIME type (image files only), for .docx export. */
  'image:read': { args: [path: string]; result: { data: Uint8Array; type: string } }
  'image:download': { args: [url: string]; result: void }
  /** A PDF's bytes, for the PDF reader plugin. */
  'pdf:read': { args: [path: string]; result: Uint8Array }
  'graph:build': { args: [root: string]; result: GraphData }
  /** Lines of other notes in the workspace that link to a note. */
  'graph:backlinks': { args: [root: string, path: string]; result: Backlink[] }
  /** HTML viewer: registers a page; returns the sandboxed URL to load and its title. */
  'html:open': { args: [path: string]; result: { url: string; title: string | null; mtimeMs: number; size: number } }
  'shell:reveal': { args: [path: string]; result: void }
  /** Opens an image file in the system's image viewer (image files only). */
  'shell:open-image': { args: [path: string]; result: void }
  /** Copies a region of the window (CSS pixels) to the clipboard as an image. */
  /** The interface zoom in effect, and whether it follows the monitor. */
  'window:ui-scale': { args: []; result: UiScaleState }
  'clipboard:write-text': { args: [text: string]; result: void }
  /** Formatted text (e.g. for Word) plus a plain-text version for other programs. */
  'clipboard:write-html': { args: [html: string, text: string]; result: void }
  'clipboard:capture-image': {
    args: [rect: { x: number; y: number; width: number; height: number; devicePixelRatio?: number }]
    result: void
  }
  'settings:load': { args: []; result: SettingsLoad }
  'settings:update': { args: [patch: Partial<Settings>]; result: Settings }
  'settings:path': { args: []; result: string }
  'session:load': { args: []; result: Session }
  'watch:workspace': { args: [root: string | null]; result: void }
  'watch:files': { args: [paths: string[]]; result: void }
}

/** A shortcut pressed inside a web page, forwarded to the app. */
export interface ForwardedKey {
  key: string
  ctrl: boolean
  meta: boolean
  shift: boolean
  alt: boolean
}

export interface SendMap {
  'tab:drag-start': { token: string; tabId: string }
  'tab:drag-end': string
  'tab:drop': TabDrop
  'tab:received': { token: string; ok: boolean }
  'tab:window-empty': undefined
  'session:save': SessionUpdate
  'window:title-bar': TitleBarColors
  'window:caption': 'minimize' | 'maximize' | 'close'
  'app:confirm-close': undefined
  'app:ready': undefined
  'app:toggle-devtools': undefined
}

export interface EventMap {
  'tab:drag-active': boolean
  'tab:prepare-transfer': { token: string; tabId: string }
  'tab:receive': { token: string; before: string | null; snapshot: MarkdownTabTransfer }
  'fs:events': FsEvent[]
  'history:move-warning': undefined
  'settings:changed': SettingsLoad
  'reading-status:changed': ReadingStatusMap
  'app:open-paths': OpenPaths
  'app:close-requested': undefined
  'app:run-command': string
  'webview:key': ForwardedKey
  'window:ui-scale': UiScaleState
}

export type InvokeChannel = keyof InvokeMap
export type SendChannel = keyof SendMap
export type EventChannel = keyof EventMap

export const INVOKE_CHANNELS = [
  'app:info',
  'drafts:put', 'drafts:clear', 'drafts:clear-window', 'drafts:list', 'drafts:read', 'drafts:discard', 'drafts:adopt',
  'app:window-shortcut',
  'app:take-launch-paths',
  'window:open-markdown',
  'tab:transfer',
  'fs:read',
  'fs:read-for-viewing',
  'fs:write',
  'fs:list-dir',
  'fs:stat',
  'fs:list-files',
  'fs:search',
  'fs:cancel-search',
  'history:record',
  'history:list',
  'history:read',
  'fs:create-file',
  'fs:create-folder',
  'fs:rename',
  'fs:trash',
  'notes:dir',
  'notes:list',
  'notes:create',
  'notes:restore',
  'notes:pin',
  'reading-status:list',
  'reading-status:set',
  'fs:classify',
  'fs:import',
  'fs:move',
  'fs:save-image',
  'dialog:open-folder',
  'dialog:open-files',
  'dialog:open-images',
  'dialog:save-file',
  'shell:open-external',
  'export:run',
  'background:import',
  'background:list',
  'background:delete',
  'diagram:plantuml',
  'image:read',
  'image:download',
  'diagram:png',
  'pdf:read',
  'graph:build',
  'graph:backlinks',
  'html:open',
  'shell:reveal',
  'shell:open-image',
  'window:ui-scale',
  'clipboard:write-text',
  'clipboard:write-html',
  'clipboard:capture-image',
  'settings:load',
  'settings:update',
  'settings:path',
  'session:load',
  'watch:workspace',
  'watch:files'
] as const satisfies readonly InvokeChannel[]

export const SEND_CHANNELS = [
  'tab:drag-start',
  'tab:drag-end',
  'tab:drop',
  'tab:received',
  'tab:window-empty',
  'session:save',
  'window:title-bar',
  'window:caption',
  'app:confirm-close',
  'app:ready',
  'app:toggle-devtools'
] as const satisfies readonly SendChannel[]

export const EVENT_CHANNELS = [
  'tab:drag-active',
  'tab:prepare-transfer',
  'tab:receive',
  'fs:events',
  'history:move-warning',
  'settings:changed',
  'reading-status:changed',
  'app:open-paths',
  'app:close-requested',
  'app:run-command',
  'webview:key',
  'window:ui-scale'
] as const satisfies readonly EventChannel[]

// Compile-time proof that every declared channel is whitelisted.
type Missing<All, Listed> = Exclude<All, Listed>
const channelsAreComplete: [
  Missing<InvokeChannel, (typeof INVOKE_CHANNELS)[number]>,
  Missing<SendChannel, (typeof SEND_CHANNELS)[number]>,
  Missing<EventChannel, (typeof EVENT_CHANNELS)[number]>
] extends [never, never, never]
  ? true
  : false = true
void channelsAreComplete

/** The object the preload exposes as `window.api`. */
export interface BridgeApi {
  invoke<C extends InvokeChannel>(
    channel: C,
    ...args: InvokeMap[C]['args']
  ): Promise<Result<InvokeMap[C]['result']>>
  send<C extends SendChannel>(channel: C, payload: SendMap[C]): void
  on<C extends EventChannel>(channel: C, listener: (payload: EventMap[C]) => void): () => void
  /** Absolute path of a file dropped onto the window, or '' if it has none. */
  pathForFile(file: File): string
}
