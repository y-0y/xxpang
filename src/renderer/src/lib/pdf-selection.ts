/**
 * Helpers for PDF text-layer selection hygiene.
 *
 * Many watermarked PDFs emit repeating diagonal watermarks (e.g. rotated -35°
 * or -45°) as regular text runs inside pdf.js's `.textLayer`. Because those
 * runs sit far from the body text in DOM order and span large diagonal boxes,
 * dragging across normal paragraphs hits a watermark span and makes Chromium's
 * selection jump wildly across the page ("乱圈").
 */

/** Parses an angle in degrees from an inline CSS `--rotate` or `rotate(...)` value. */
export function parseCssRotationDeg(raw: string | null | undefined): number | null {
  if (!raw) return null
  const trimmed = raw.trim()
  const deg = /(-?\d+(?:\.\d+)?)deg\b/i.exec(trimmed)
  if (deg) return Number(deg[1])
  const rad = /(-?\d+(?:\.\d+)?)rad\b/i.exec(trimmed)
  if (rad) return (Number(rad[1]) * 180) / Math.PI
  const turn = /(-?\d+(?:\.\d+)?)turn\b/i.exec(trimmed)
  if (turn) return Number(turn[1]) * 360
  return null
}

/**
 * True when an angle is oblique (neither horizontal 0°/180° nor vertical ±90°),
 * which in PDFs is almost exclusively used for diagonal background watermarks.
 */
export function isObliqueAngle(deg: number | null): boolean {
  if (deg === null || !Number.isFinite(deg)) return false
  const mod = ((Math.abs(deg) % 90) + 90) % 90
  return mod > 5 && mod < 85
}

/** Marks oblique watermark spans in a rendered pdf.js text layer as non-selectable. */
export function neutralizeDiagonalWatermarks(textLayerDiv: HTMLElement | null | undefined): number {
  if (!textLayerDiv) return 0
  let count = 0
  for (const span of textLayerDiv.querySelectorAll<HTMLElement>('span')) {
    const rotate = span.style.getPropertyValue('--rotate') || span.style.transform
    if (isObliqueAngle(parseCssRotationDeg(rotate))) {
      span.classList.add('pdf-watermark')
      count++
    }
  }
  return count
}
