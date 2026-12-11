/**
 * Pictures and diagrams for the .docx export (needs the browser: decoding,
 * measuring, and converting formats Word handles poorly to PNG).
 */
import { call } from './api'
import type { DocxAssets, DocxImage } from './docx'
import { naturalSize, renderDiagram, type DiagramKind } from './diagrams'
import { resolveLinkPath } from './paths'
import type { ThemeSpec } from '../theme/themes'

/** Types Word embeds as they are. */
const NATIVE: Record<string, DocxImage['ext']> = { 'image/png': 'png', 'image/jpeg': 'jpeg', 'image/gif': 'gif', 'image/bmp': 'bmp' }

/** Decodes a picture to learn its size; other formats are redrawn as PNG (at `scale` for vector images). */
async function toDocxImage(data: Uint8Array, type: string, scale = 1): Promise<DocxImage> {
  const url = URL.createObjectURL(new Blob([data as BlobPart], { type }))
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const width = img.naturalWidth || 300
    const height = img.naturalHeight || 150
    const ext = NATIVE[type]
    if (ext) return { data, ext, width, height }
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(width * scale)
    canvas.height = Math.round(height * scale)
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'))
    if (!blob) throw new Error('Could not convert the picture.')
    return { data: new Uint8Array(await blob.arrayBuffer()), ext: 'png', width, height }
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** A local path from a Markdown image source (relative to the note), a file:// URL, or null. */
function localPath(src: string, baseDir: string | null): string | null {
  if (/^file:/i.test(src)) {
    const path = decodeURIComponent(new URL(src).pathname)
    return /^\/[A-Za-z]:/.test(path) ? path.slice(1).replace(/\//g, '\\') : path
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(src)) return null
  return baseDir ? resolveLinkPath(baseDir, src) : null
}

export function docxAssets(baseDir: string | null, diagramStyle: { theme: ThemeSpec; fontFamily: string }): DocxAssets {
  return {
    async image(src) {
      const data = /^data:([^;,]+);base64,(.*)$/i.exec(src)
      if (data) return toDocxImage(Uint8Array.from(atob(data[2]), (c) => c.charCodeAt(0)), data[1])
      const path = localPath(src, baseDir)
      if (!path) return null // Web pictures are not downloaded; the alt text stays.
      const file = await call('image:read', path)
      return toDocxImage(file.data, file.type, file.type === 'image/svg+xml' ? 2 : 1)
    },
    async diagram(kind, code) {
      const diagramKind = (kind === 'puml' ? 'plantuml' : kind) as DiagramKind
      const result = await renderDiagram(diagramKind, code, diagramStyle)
      if (!result.ok) return null
      // Mermaid labels are HTML inside the SVG, which a canvas refuses to
      // export; the main process draws it in a window instead (at 2×).
      const size = naturalSize(diagramKind, result.svg) ?? { width: 600, height: 400 }
      const data = await call('diagram:png', result.svg, size.width, size.height)
      return { data, ext: 'png', width: Math.round(size.width), height: Math.round(size.height) }
    }
  }
}
