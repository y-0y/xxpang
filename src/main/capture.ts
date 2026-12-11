import type { BrowserWindow, Rectangle } from 'electron'
import { FsError } from './fs-service'

/** A finite, positive rectangle in whole CSS pixels. */
export function captureRect(value: unknown): Rectangle {
  const v = (value ?? {}) as Record<string, unknown>
  const n = (key: string) => {
    const x = Number(v[key])
    if (!Number.isFinite(x)) throw new FsError('EINVAL', 'Invalid capture rectangle.')
    return x
  }
  const x = Math.max(0, Math.floor(n('x')))
  const y = Math.max(0, Math.floor(n('y')))
  const width = Math.ceil(n('width'))
  const height = Math.ceil(n('height'))
  if (width <= 0 || height <= 0 || width > 10000 || height > 10000) throw new FsError('EINVAL', 'Invalid capture rectangle.')
  return { x, y, width, height }
}

/** Pixels per CSS pixel in copied formula images: sharp in Word and slides, even from a 100% screen. */
export const IMAGE_SCALE = 3

/**
 * A region of the page (CSS pixels) as PNG, re-rendered at IMAGE_SCALE
 * through Chromium's screenshot command, not enlarged from screen pixels.
 * `devicePixelRatio` is the page's (screen scaling × interface zoom).
 * The PNG says IMAGE_SCALE × 96 DPI, so Word and others paste it at the
 * size it has on screen, just sharper. Falls back to a plain screen
 * capture when the debugger is unavailable (e.g. while DevTools is open).
 */
export async function captureSharp(window: BrowserWindow, css: Rectangle, devicePixelRatio: number): Promise<Buffer> {
  const contents = window.webContents
  const dbg = contents.debugger
  const attachedHere = !dbg.isAttached()
  const ratio = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1
  try {
    if (attachedHere) dbg.attach('1.3')
    // The screenshot already renders at the device pixel ratio; scale on top of it.
    const { data } = (await dbg.sendCommand('Page.captureScreenshot', {
      format: 'png',
      fromSurface: true,
      clip: { x: css.x, y: css.y, width: css.width, height: css.height, scale: IMAGE_SCALE / ratio }
    })) as { data: string }
    return withDpi(Buffer.from(data, 'base64'), 96 * IMAGE_SCALE)
  } catch {
    const zoom = contents.getZoomFactor()
    const image = await contents.capturePage(captureRect({ x: css.x * zoom, y: css.y * zoom, width: css.width * zoom, height: css.height * zoom }))
    if (image.isEmpty()) throw new FsError('EINVAL', 'Nothing to capture.')
    return withDpi(image.toPNG(), 96 * ratio)
  } finally {
    if (attachedHere && dbg.isAttached()) dbg.detach()
  }
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

/** The PNG with its resolution set (a pHYs chunk after IHDR, replacing any existing one). */
export function withDpi(png: Buffer, dpi: number): Buffer {
  const SIGNATURE = 8
  if (png.length < SIGNATURE + 25 || png.toString('latin1', 12, 16) !== 'IHDR') return png
  const chunks: Buffer[] = [png.subarray(0, SIGNATURE)]
  let pos = SIGNATURE
  while (pos + 12 <= png.length) {
    const length = png.readUInt32BE(pos)
    const type = png.toString('latin1', pos + 4, pos + 8)
    const end = pos + 12 + length
    if (end > png.length) return png
    if (type !== 'pHYs') chunks.push(png.subarray(pos, end))
    if (type === 'IHDR') {
      const perMeter = Math.round(dpi / 0.0254)
      const body = Buffer.alloc(13)
      body.write('pHYs', 0, 'latin1')
      body.writeUInt32BE(perMeter, 4)
      body.writeUInt32BE(perMeter, 8)
      body[12] = 1 // unit: metre
      const chunk = Buffer.alloc(21)
      chunk.writeUInt32BE(9, 0)
      body.copy(chunk, 4)
      chunk.writeUInt32BE(crc32(body), 17)
      chunks.push(chunk)
    }
    pos = end
  }
  return Buffer.concat(chunks)
}
