/**
 * Imported background images. Files are copied into <config>/backgrounds and
 * named by content hash, so the original can move or disappear and the same
 * picture is never stored twice. Only names matching BACKGROUND_NAME are ever
 * served or deleted.
 */
import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import { extname, join } from 'node:path'
import { BACKGROUND_NAME } from '../shared/settings'
import { atomicWrite, errorCode, FsError } from './fs-service'

export const MAX_BACKGROUND_BYTES = 40 * 1024 * 1024
export const BACKGROUND_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif']

export function backgroundPath(dir: string, name: string): string {
  if (!BACKGROUND_NAME.test(name)) throw new FsError('EINVAL', 'Invalid background name.')
  return join(dir, name)
}

export async function importBackground(source: string, dir: string): Promise<string> {
  const extension = extname(source).slice(1).toLowerCase()
  if (!BACKGROUND_EXTENSIONS.includes(extension)) {
    throw new FsError('EINVAL', 'Unsupported image type. Use PNG, JPEG, WebP, GIF, BMP or AVIF.')
  }
  const stat = await fs.stat(source)
  if (stat.size > MAX_BACKGROUND_BYTES) throw new FsError('ETOOBIG', 'The image is larger than 40 MB.')
  const data = await fs.readFile(source)
  const name = `bg-${createHash('sha256').update(data).digest('hex').slice(0, 12)}.${extension === 'jpeg' ? 'jpg' : extension}`
  await fs.mkdir(dir, { recursive: true })
  const target = backgroundPath(dir, name)
  try {
    await fs.access(target)
  } catch {
    await atomicWrite(target, data)
  }
  return name
}

/** Imported images, newest first. */
export async function listBackgrounds(dir: string): Promise<string[]> {
  let names: string[]
  try {
    names = await fs.readdir(dir)
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return []
    throw error
  }
  const valid = names.filter((name) => BACKGROUND_NAME.test(name))
  const stats = await Promise.all(valid.map(async (name) => ({ name, mtime: (await fs.stat(join(dir, name))).mtimeMs })))
  return stats.sort((a, b) => b.mtime - a.mtime).map((entry) => entry.name)
}

export async function deleteBackground(dir: string, name: string): Promise<void> {
  await fs.rm(backgroundPath(dir, name), { force: true })
}
