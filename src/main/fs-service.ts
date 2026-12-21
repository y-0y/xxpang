/**
 * File-system operations used by the renderer. This module has no Electron
 * dependency so it can be tested directly under Node.
 *
 * Rules carried over from Moeka's design:
 * - saves stage and flush the new content before updating the destination;
 * - a save checks the modification time it was based on and reports a
 *   conflict instead of silently overwriting external edits;
 * - line endings and BOMs survive a round trip.
 */
import { isUtf8 } from 'node:buffer'
import { randomBytes } from 'node:crypto'
import { constants, promises as fs } from 'node:fs'
import { basename, dirname, isAbsolute, join, parse, resolve, sep } from 'node:path'
import { sortEntries } from '../shared/file-sort'
import { entryNameError } from '../shared/entry-name'
import type { DirEntry, EntryInfo, Eol, FileList, TextFile, WriteRequest, WriteResult } from '../shared/ipc'

export class FsError extends Error {
  constructor(
    readonly code: string,
    message: string
  ) {
    super(message)
    this.name = 'FsError'
  }
}

export const MAX_TEXT_BYTES = 64 * 1024 * 1024
export const MAX_LISTED_FILES = 20_000
const BINARY_SNIFF_BYTES = 8000
const MARKDOWN_EXTENSIONS = new Set(['.md', '.markdown', '.mdx', '.mdown', '.mkd'])


export function errorCode(error: unknown): string | undefined {
  return error && typeof error === 'object' && 'code' in error
    ? String((error as { code: unknown }).code)
    : undefined
}

export function requireAbsolute(path: unknown): string {
  if (typeof path !== 'string' || !path || !isAbsolute(path)) {
    throw new FsError('EINVAL', `Expected an absolute path, got: ${String(path)}`)
  }
  return resolve(path)
}

/** Validates a single path component typed by the user. */
export function validateName(name: unknown, platform: NodeJS.Platform = process.platform): string {
  const trimmed = typeof name === 'string' ? name.trim() : ''
  const error = entryNameError(trimmed, platform === 'win32')
  if (error) throw new FsError('EINVAL', error)
  return trimmed
}

export function detectEol(text: string): Eol {
  const sample = text.length > 65536 ? text.slice(0, 65536) : text
  let crlf = 0
  let lf = 0
  for (let i = sample.indexOf('\n'); i !== -1; i = sample.indexOf('\n', i + 1)) {
    if (i > 0 && sample.charCodeAt(i - 1) === 13) crlf++
    else lf++
  }
  return crlf > lf ? '\r\n' : '\n'
}

export function decodeText(buffer: Buffer): { text: string; eol: Eol; bom: boolean } {
  const bom = buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf
  const start = bom ? 3 : 0
  const sample = buffer.subarray(start, Math.min(buffer.length, start + BINARY_SNIFF_BYTES))
  if (sample.includes(0)) {
    throw new FsError('EBINARY', '这是二进制文件，不能作为文本打开。')
  }
  if (!isUtf8(buffer)) {
    throw new FsError('EENCODING', '文本编辑器只支持 UTF-8。请先将文件转换为 UTF-8，再打开编辑。')
  }
  const text = buffer.toString('utf8', start)
  return { text, eol: detectEol(text), bom }
}

/**
 * Text for a read-only viewer (CSV / JSON): UTF-8, UTF-16 with a BOM (Excel's
 * "Unicode text"), else GB18030, a superset of the GBK that Chinese Excel
 * writes. Editing keeps `decodeText` (UTF-8), so a save never changes a
 * file's encoding behind the user's back.
 */
export function decodeForViewing(buffer: Buffer): { text: string; encoding: 'UTF-8' | 'UTF-16' | 'GBK' } {
  if (buffer.length >= 2 && ((buffer[0] === 0xff && buffer[1] === 0xfe) || (buffer[0] === 0xfe && buffer[1] === 0xff))) {
    const label = buffer[0] === 0xff ? 'utf-16le' : 'utf-16be'
    return { text: new TextDecoder(label).decode(buffer), encoding: 'UTF-16' }
  }
  const bom = buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf
  const body = buffer.subarray(bom ? 3 : 0)
  if (body.subarray(0, BINARY_SNIFF_BYTES).includes(0)) {
    throw new FsError('EBINARY', '这是二进制文件，不能作为文本打开。')
  }
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(buffer), encoding: 'UTF-8' }
  } catch {
    return { text: new TextDecoder('gb18030').decode(body), encoding: 'GBK' }
  }
}

export async function readFileForViewing(path: string): Promise<{ text: string; encoding: string }> {
  const stat = await fs.stat(path)
  if (stat.isDirectory()) throw new FsError('EISDIR', `${path} is a folder.`)
  if (stat.size > MAX_TEXT_BYTES) {
    throw new FsError('ETOOBIG', `${basename(path)} is larger than 64 MB and cannot be opened.`)
  }
  return decodeForViewing(await fs.readFile(path))
}

export function encodeText(text: string, eol: Eol, bom: boolean): Buffer {
  const normalized = text.replace(/\r\n?/g, '\n')
  const body = eol === '\r\n' ? normalized.replace(/\n/g, '\r\n') : normalized
  const encoded = Buffer.from(body, 'utf8')
  return bom ? Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), encoded]) : encoded
}

export async function readTextFile(path: string): Promise<TextFile> {
  const stat = await fs.stat(path)
  if (stat.isDirectory()) throw new FsError('EISDIR', `${path} is a folder.`)
  if (stat.size > MAX_TEXT_BYTES) {
    throw new FsError('ETOOBIG', `${basename(path)} is larger than 64 MB and cannot be opened.`)
  }
  const { text, eol, bom } = decodeText(await fs.readFile(path))
  return { path, text, eol, bom, mtimeMs: stat.mtimeMs }
}

const RETRYABLE_RENAME = new Set(['EPERM', 'EACCES', 'EBUSY'])

async function renameWithRetry(from: string, to: string, validate: () => Promise<void>): Promise<void> {
  // Windows antivirus and indexers briefly lock freshly written files.
  for (let attempt = 0; ; attempt++) {
    await validate()
    try {
      await fs.rename(from, to)
      return
    } catch (error) {
      if (attempt >= 5 || !RETRYABLE_RENAME.has(errorCode(error) ?? '')) throw error
      await new Promise((done) => setTimeout(done, 25 * 2 ** attempt))
    }
  }
}

/** We publish a new directory entry, never open the original for writing.
 * Replacing a link would silently change what it points to (or split aliases).
 * Leave links alone, including dangling symlinks; Save As remains available. */
async function saveTarget(path: string) {
  const entry = await fs.lstat(path).catch((error: unknown) => {
    if (errorCode(error) === 'ENOENT') return null
    throw error
  })
  if (!entry) return null
  if (entry.isSymbolicLink() || (entry.isFile() && entry.nlink > 1)) {
    throw new FsError('EMLINK', '为避免改变链接关系，不能覆盖此链接文件。请另存为新的普通文件。')
  }
  if (!entry.isFile()) throw new FsError('EINVAL', '只能保存到普通文件。')
  return entry
}

/** Write and flush a private sibling before renaming it over the destination.
 * A staging or rename error never leaves partially written bytes in the original.
 * Replacement preserves ordinary permission bits, not inode or creation time. */
export async function atomicWrite(path: string, data: Buffer | string): Promise<void> {
  await publishFile(path, data, await saveTarget(path))
}

class SaveTargetChanged extends FsError {
  constructor(readonly mtimeMs: number | null) {
    super('EAGAIN', '文件在保存期间已更改，未覆盖。请检查文件后重试。')
  }
}

/** Recreate the exact UTF-8 text read before a trash operation, without replacing a newer file. */
export async function restoreNote(dir: string, path: string, text: string, bom: boolean): Promise<void> {
  if (!samePathOnDisk(dirname(resolve(path)), dir) || !/\.md$/i.test(path) || typeof text !== 'string') {
    throw new FsError('EINVAL', '备忘录路径或内容无效。')
  }
  try {
    await fs.writeFile(path, (bom ? '\uFEFF' : '') + text, { flag: 'wx' })
  } catch (error) {
    if (errorCode(error) === 'EEXIST') throw new FsError('EEXIST', '原位置已有同名文件，请从系统回收站还原。')
    throw error
  }
}

async function publishFile(path: string, data: Buffer | string, original: Awaited<ReturnType<typeof saveTarget>>): Promise<void> {
  if (original) await fs.access(path, constants.W_OK)
  const temp = join(dirname(path), `.xxpang-${randomBytes(12).toString('hex')}.tmp`)
  // Outside the cleanup block: if exclusive creation fails we don't own this name.
  const file = await fs.open(temp, 'wx', 0o600)
  let staged = true
  try {
    try {
      await file.writeFile(data)
      if (process.platform !== 'win32') {
        await file.chmod(original ? original.mode & 0o777 : 0o666 & ~process.umask())
      }
      await file.sync()
    } finally {
      await file.close()
    }
    await renameWithRetry(temp, path, async () => {
      const current = await saveTarget(path)
      if (current?.dev !== original?.dev || current?.ino !== original?.ino || current?.size !== original?.size ||
          current?.mtimeMs !== original?.mtimeMs || current?.ctimeMs !== original?.ctimeMs) {
        throw new SaveTargetChanged(current?.mtimeMs ?? null)
      }
    })
    staged = false
    // After publication sync the parent where supported. An unsupported
    // directory sync must not misreport an already committed save as failed.
    if (process.platform !== 'win32') {
      const parent = await fs.open(dirname(path), 'r').catch(() => undefined)
      if (parent) {
        try { await parent.sync().catch(() => undefined) }
        finally { await parent.close().catch(() => undefined) }
      }
    }
  } finally {
    if (staged) await fs.rm(temp, { force: true }).catch(() => undefined)
  }
}

function sameMtime(a: number, b: number): boolean {
  // mtimes round-trip through doubles; treat sub-millisecond noise as equal.
  return Math.abs(a - b) < 1
}

const pendingTextWrites = new Map<string, Promise<WriteResult>>()

export async function writeTextFile(request: WriteRequest): Promise<WriteResult> {
  const path = requireAbsolute(request.path)
  if (typeof request.text !== 'string') throw new FsError('EINVAL', 'Missing text to save.')
  const key = process.platform === 'win32' ? path.toLowerCase() : path
  // A second window must check the mtime after the first window finishes writing.
  const write = Promise.resolve(pendingTextWrites.get(key)).catch(() => undefined).then(() => writeCheckedText(path, request))
  pendingTextWrites.set(key, write)
  try {
    return await write
  } finally {
    if (pendingTextWrites.get(key) === write) pendingTextWrites.delete(key)
  }
}

async function writeCheckedText(path: string, request: WriteRequest): Promise<WriteResult> {
  const eol: Eol = request.eol === '\r\n' ? '\r\n' : '\n'

  // Use one baseline for conflict detection and publication. Never silently
  // adopt a different version between checking the editor's stamp and staging.
  const original = await saveTarget(path)
  if (original && request.expectedMtimeMs !== null && !request.overwrite && !sameMtime(original.mtimeMs, request.expectedMtimeMs)) {
    return { status: 'conflict', diskMtimeMs: original.mtimeMs }
  }
  try {
    await publishFile(path, encodeText(request.text, eol, request.bom === true), original)
  } catch (error) {
    if (error instanceof SaveTargetChanged && error.mtimeMs !== null && !request.overwrite) {
      return { status: 'conflict', diskMtimeMs: error.mtimeMs }
    }
    throw error
  }
  const stat = await fs.stat(path)
  return { status: 'saved', mtimeMs: stat.mtimeMs }
}

export function isIgnoredName(name: string): boolean {
  return name.startsWith('.') || name === 'node_modules'
}

/** Kind, size and times of one entry, read when the sidebar hovers it. */
export async function statEntry(path: string): Promise<EntryInfo> {
  const stat = await fs.stat(path)
  return {
    kind: stat.isDirectory() ? 'dir' : 'file',
    size: stat.isDirectory() ? 0 : stat.size,
    mtimeMs: stat.mtimeMs,
    birthtimeMs: stat.birthtimeMs > 0 ? stat.birthtimeMs : 0
  }
}

export async function listDir(dir: string): Promise<DirEntry[]> {
  const dirents = await fs.readdir(dir, { withFileTypes: true })
  const entries = await Promise.all(
    dirents.map(async (dirent): Promise<DirEntry | null> => {
      if (isIgnoredName(dirent.name)) return null
      if (!dirent.isSymbolicLink() && !dirent.isDirectory() && !dirent.isFile()) return null // Sockets, devices, etc.
      const path = join(dir, dirent.name)
      try {
        const stat = await fs.stat(path)
        return { name: dirent.name, path, kind: stat.isDirectory() ? 'dir' : 'file', mtimeMs: stat.mtimeMs, birthtimeMs: stat.birthtimeMs > 0 ? stat.birthtimeMs : 0 }
      } catch {
        return null // Dangling link, or removed meanwhile.
      }
    })
  )
  return sortEntries(entries.filter((entry) => entry !== null))
}

/** Walks a workspace for quick open. Symlinked folders are not followed. */
export async function listFiles(root: string, limit = MAX_LISTED_FILES, signal?: AbortSignal): Promise<FileList> {
  const files: string[] = []
  const stack = [root]
  while (stack.length > 0) {
    signal?.throwIfAborted()
    const dir = stack.pop()!
    let dirents
    try {
      dirents = await fs.readdir(dir, { withFileTypes: true })
    } catch {
      continue // Unreadable folder: skip it rather than failing the whole list.
    }
    for (const dirent of dirents) {
      if (isIgnoredName(dirent.name)) continue
      const path = join(dir, dirent.name)
      if (dirent.isDirectory()) {
        stack.push(path)
      } else if (dirent.isFile()) {
        if (files.length >= limit) return { files, truncated: true }
        files.push(path)
      }
    }
  }
  return { files, truncated: false }
}

export function isMarkdownName(name: string): boolean {
  const dot = name.lastIndexOf('.')
  return dot > 0 && MARKDOWN_EXTENSIONS.has(name.slice(dot).toLowerCase())
}

async function exists(path: string): Promise<boolean> {
  try {
    await fs.lstat(path)
    return true
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return false
    throw error
  }
}

/** Creates an empty file; names without an extension get `.md`. */
export async function createFile(dir: string, name: string): Promise<string> {
  let valid = validateName(name)
  if (!valid.includes('.')) valid += '.md'
  const path = join(dir, valid)
  try {
    await fs.writeFile(path, '', { flag: 'wx' })
  } catch (error) {
    if (errorCode(error) === 'EEXIST') throw new FsError('EEXIST', `“${valid}”已存在，请换一个名称。`)
    throw error
  }
  return path
}

export async function createFolder(dir: string, name: string): Promise<string> {
  const valid = validateName(name)
  const path = join(dir, valid)
  try {
    await fs.mkdir(path)
  } catch (error) {
    if (errorCode(error) === 'EEXIST') throw new FsError('EEXIST', `“${valid}”已存在，请换一个名称。`)
    throw error
  }
  return path
}

const pendingEntryMoves = new Map<string, Promise<string>>()

/** One destination's name check and rename must run together across windows. */
async function withMoveDestination(dir: string, move: () => Promise<string>): Promise<string> {
  const key = process.platform === 'win32' ? dir.toLowerCase() : dir
  const current = Promise.resolve(pendingEntryMoves.get(key)).catch(() => undefined).then(move)
  pendingEntryMoves.set(key, current)
  try {
    return await current
  } finally {
    if (pendingEntryMoves.get(key) === current) pendingEntryMoves.delete(key)
  }
}

export async function renameEntry(path: string, newName: string): Promise<string> {
  const valid = validateName(newName)
  const dir = dirname(path)
  const target = join(dir, valid)
  if (target === path) return path
  return withMoveDestination(dir, async () => {
    if (await exists(target)) {
      // Two names differing only in case can still be distinct on the same volume.
      const caseOnly = target.toLowerCase() === path.toLowerCase()
      const names = caseOnly ? await fs.readdir(dir) : []
      if (!caseOnly || (names.includes(valid) && names.includes(basename(path)))) {
        throw new FsError('EEXIST', `“${valid}”已存在，请换一个名称。`)
      }
    }
    await fs.rename(path, target)
    return target
  })
}

/** Refuses obviously dangerous trash targets such as drive roots. */
export function assertSafeToTrash(path: string, protectedPaths: string[]): void {
  const resolved = resolve(path)
  if (resolved === parse(resolved).root) {
    throw new FsError('EPERM', 'Refusing to move a drive or filesystem root to the trash.')
  }
  const lower = resolved.toLowerCase()
  if (protectedPaths.some((p) => resolve(p).toLowerCase() === lower)) {
    throw new FsError('EPERM', `Refusing to move ${resolved} to the trash.`)
  }
}

/** `report.md` → `report (2).md`; folders, dotfiles and extensionless names get the suffix at the end. */
export function numberedName(name: string, n: number, isDir = false): string {
  const dot = name.lastIndexOf('.')
  if (isDir || dot <= 0) return `${name} (${n})`
  return `${name.slice(0, dot)} (${n})${name.slice(dot)}`
}

/**
 * Copies files into `dir` (the workspace import feature). Existing files are
 * never overwritten: a clash gets a numbered name. Folders and missing
 * sources are skipped. Returns the new paths, in input order.
 */
export async function importFiles(sources: string[], dir: string): Promise<string[]> {
  const target = resolve(dir)
  if (!(await fs.stat(target)).isDirectory()) throw new FsError('ENOTDIR', `${target} is not a folder.`)
  const copies: string[] = []
  for (const raw of sources) {
    const source = resolve(raw)
    try {
      if (!(await fs.stat(source)).isFile()) continue
    } catch (error) {
      if (errorCode(error) === 'ENOENT') continue
      throw error
    }
    const name = basename(source)
    for (let n = 1; ; n++) {
      const dest = join(target, n === 1 ? name : numberedName(name, n))
      try {
        await fs.copyFile(source, dest, constants.COPYFILE_EXCL)
        copies.push(dest)
        break
      } catch (error) {
        if (errorCode(error) !== 'EEXIST' || n >= 999) throw error
      }
    }
  }
  return copies
}

export interface MoveOptions {
  /** Copy instead of move. */
  copy?: boolean
  /** On a name clash, use a numbered name instead of failing with EEXIST. */
  keepBoth?: boolean
  originalName?: string
}

/** True when both paths name the same entry (case-insensitive on Windows). */
export function samePathOnDisk(a: string, b: string): boolean {
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b
}

function isInsideOnDisk(path: string, parent: string): boolean {
  const p = process.platform === 'win32' ? path.toLowerCase() : path
  const root = process.platform === 'win32' ? parent.toLowerCase() : parent
  return p === root || p.startsWith(root.endsWith(sep) ? root : root + sep)
}

/**
 * Moves (or copies) a file or folder into `destDir`, keeping its name.
 * Never overwrites: a clash fails with EEXIST unless `keepBoth` asks for a
 * numbered name. A folder cannot go into itself or its own subfolders.
 * Moving an entry to the folder it is already in is a no-op.
 */
export async function moveEntry(source: string, destDir: string, options: MoveOptions = {}): Promise<string> {
  const from = resolve(source)
  const dir = resolve(destDir)
  const stat = await fs.stat(from)
  if (!(await fs.stat(dir)).isDirectory()) throw new FsError('ENOTDIR', `${dir} is not a folder.`)
  if (stat.isDirectory() && isInsideOnDisk(dir, from)) {
    throw new FsError('EINVAL', 'A folder cannot be moved into itself.')
  }
  if (!options.copy && samePathOnDisk(dirname(from), dir)) return from
  const name = options.originalName === undefined ? basename(from) : validateName(options.originalName)
  return withMoveDestination(dir, async () => {
    let target = join(dir, name)
    for (let n = 2; await exists(target); n++) {
      if (!options.keepBoth) throw new FsError('EEXIST', `"${name}" already exists in ${basename(dir)}.`)
      if (n > 999) throw new FsError('EEXIST', `Too many copies of "${name}".`)
      target = join(dir, numberedName(name, n, stat.isDirectory()))
    }
    if (options.copy) {
      await fs.cp(from, target, { recursive: true, errorOnExist: true, force: false })
      return target
    }
    try {
      await fs.rename(from, target)
    } catch (error) {
      if (errorCode(error) !== 'EXDEV') throw error
      await fs.cp(from, target, { recursive: true, errorOnExist: true, force: false })
      await fs.rm(from, { recursive: true, force: true })
    }
    return target
  })
}

export async function classifyPaths(paths: string[]): Promise<{ dirs: string[]; files: string[] }> {
  const dirs: string[] = []
  const files: string[] = []
  for (const raw of paths) {
    if (typeof raw !== 'string' || !isAbsolute(raw)) continue
    try {
      const stat = await fs.stat(raw)
      if (stat.isDirectory()) dirs.push(resolve(raw))
      else if (stat.isFile()) files.push(resolve(raw))
    } catch {
      // Missing launch paths are ignored.
    }
  }
  return { dirs, files }
}
