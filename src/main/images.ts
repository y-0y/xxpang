/**
 * Images shown inside notes (live preview). The window may load them only
 * through the `xxpang-img:` scheme, which serves image files and nothing
 * else, and pasted or dropped images are saved next to the note. No
 * Electron dependency, so it is tested directly under Node.
 */
import { promises as fs } from 'node:fs'
import { extname, isAbsolute, join, resolve } from 'node:path'
import { errorCode, FsError, numberedName, validateName } from './fs-service'

export const IMAGE_SCHEME = 'xxpang-img'

export const IMAGE_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
}

/** Largest image saved from a paste or drop. */
export const MAX_IMAGE_BYTES = 50 * 1024 * 1024

export function isImagePath(path: string): boolean {
  return extname(path).toLowerCase() in IMAGE_TYPES
}

/** A local image's bytes and type (for embedding in a .docx); image files only. */
export async function readImage(path: string): Promise<{ data: Uint8Array; type: string }> {
  if (!isAbsolute(path) || !isImagePath(path)) throw new FsError('EINVAL', 'Not an image file.')
  const stat = await fs.stat(path)
  if (stat.size > MAX_IMAGE_BYTES) throw new FsError('EFBIG', 'Image is too large.')
  return { data: new Uint8Array(await fs.readFile(path)), type: IMAGE_TYPES[extname(path).toLowerCase()] }
}

/**
 * The file an `xxpang-img://local/<encoded absolute path>` URL names, or
 * null when it is not an absolute path to an image file.
 */
export function imagePathFromUrl(url: string): string | null {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return null
  }
  if (parsed.protocol !== `${IMAGE_SCHEME}:` || parsed.hostname !== 'local') return null
  let path: string
  try {
    path = decodeURIComponent(parsed.pathname.replace(/^\//, ''))
  } catch {
    return null
  }
  if (!isAbsolute(path) || path.includes('\0') || !isImagePath(path)) return null
  return resolve(path)
}

/**
 * Saves image bytes as `dir/name`, creating `dir` if needed and numbering
 * the name on a clash (never overwrites). Returns the new path.
 */
export async function saveImage(dir: string, name: string, data: Uint8Array): Promise<string> {
  const valid = validateName(name)
  if (!isImagePath(valid)) throw new FsError('EINVAL', `"${valid}" is not an image file name.`)
  if (data.byteLength > MAX_IMAGE_BYTES) throw new FsError('EFBIG', 'The image is larger than 50 MB.')
  await fs.mkdir(dir, { recursive: true })
  for (let n = 1; n < 1000; n++) {
    const target = join(dir, n === 1 ? valid : numberedName(valid, n))
    try {
      await fs.writeFile(target, data, { flag: 'wx' })
      return target
    } catch (error) {
      if (errorCode(error) !== 'EEXIST') throw error
    }
  }
  throw new FsError('EEXIST', `Too many images named "${valid}".`)
}
