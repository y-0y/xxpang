/**
 * Where notes live: one Markdown file per note in a folder of their own,
 * `Documents\xxpang Notes` by default. They are the user's writing, not app
 * settings, so they sit with the user's documents (seen in File Explorer,
 * kept when the app is uninstalled, backed up with Documents) and open in
 * any editor. Pins are kept by file name in `.pinned.json` in that folder;
 * the leading dot hides it from the file tree.
 */
import { app } from 'electron'
import { constants, promises as fs } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { notePreview, noteTitle, type NoteSummary } from '../shared/notes'
import { atomicWrite, FsError, samePathOnDisk } from './fs-service'

const PINS = '.pinned.json'
const pinWrites = new Map<string, Promise<void>>()
/** Enough of each note for the title, preview and search. */
const HEAD_BYTES = 16 * 1024

/** The configured folder (Settings › 文件 › 备忘录位置), else `Documents\xxpang Notes`. */
export function resolveNotesDir(configured: string, documents: string): string {
  return configured || join(documents, 'xxpang Notes')
}

export function notesDir(configured = ''): string {
  return process.env.XXPANG_NOTES_DIR || resolveNotesDir(configured, app.getPath('documents'))
}

async function readPins(dir: string): Promise<Set<string>> {
  try {
    const list: unknown = JSON.parse(await fs.readFile(join(dir, PINS), 'utf8'))
    return new Set(Array.isArray(list) ? list.filter((n): n is string => typeof n === 'string') : [])
  } catch {
    return new Set()
  }
}

async function readHead(path: string): Promise<string> {
  const handle = await fs.open(path, 'r')
  try {
    const buffer = Buffer.alloc(HEAD_BYTES)
    const { bytesRead } = await handle.read(buffer, 0, HEAD_BYTES, 0)
    return buffer.subarray(0, bytesRead).toString('utf8').replace(/^﻿/, '').replace(/�+$/, '')
  } finally {
    await handle.close()
  }
}

/** Every note in the folder (created on first use). */
export async function listNotes(dir: string): Promise<NoteSummary[]> {
  await fs.mkdir(dir, { recursive: true })
  const pins = await readPins(dir)
  const out: NoteSummary[] = []
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    if (!entry.isFile() || !/\.md$/i.test(entry.name) || entry.name.startsWith('.')) continue
    const path = join(dir, entry.name)
    try {
      const [stat, text] = await Promise.all([fs.stat(path), readHead(path)])
      out.push({
        path,
        title: noteTitle(text),
        preview: notePreview(text),
        text,
        mtimeMs: stat.mtimeMs,
        birthtimeMs: stat.birthtimeMs > 0 ? stat.birthtimeMs : stat.mtimeMs,
        pinned: pins.has(entry.name)
      })
    } catch {
      // Deleted while listing.
    }
  }
  return out
}

const pad = (n: number) => String(n).padStart(2, '0')

/** A new, empty note named after the moment it was made; never overwrites. */
export async function createNote(dir: string, now = new Date()): Promise<string> {
  await fs.mkdir(dir, { recursive: true })
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
  for (let n = 1; ; n++) {
    const path = join(dir, `备忘录 ${stamp}${n > 1 ? ` (${n})` : ''}.md`)
    try {
      await fs.writeFile(path, '', { flag: constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY })
      return path
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
  }
}

export async function setPinned(dir: string, path: string, pinned: boolean): Promise<void> {
  if (!samePathOnDisk(dirname(path), dir)) throw new FsError('EINVAL', 'Not a note.')
  const key = process.platform === 'win32' ? dir.toLowerCase() : dir
  const write = Promise.resolve(pinWrites.get(key)).catch(() => undefined).then(async () => {
    await fs.mkdir(dir, { recursive: true })
    const pins = await readPins(dir)
    if (pinned) pins.add(basename(path))
    else pins.delete(basename(path))
    await atomicWrite(join(dir, PINS), JSON.stringify([...pins].sort(), null, 2))
  })
  pinWrites.set(key, write)
  try {
    await write
  } finally {
    if (pinWrites.get(key) === write) pinWrites.delete(key)
  }
}
