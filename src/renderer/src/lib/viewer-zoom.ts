/**
 * Zoom for plugin tabs (HTML pages, PDFs). The View › zoom commands
 * (Ctrl+= / Ctrl+- / Ctrl+Alt+0) zoom the tab in front when it registered a
 * handler here, and change the editor's font size otherwise.
 */
export type ZoomStep = 'in' | 'out' | 'reset'

const handlers = new Map<string, (step: ZoomStep) => void>()

/** Registers a tab's zoom; returns the function that unregisters it. */
export function registerViewerZoom(tabId: string, handler: (step: ZoomStep) => void): () => void {
  handlers.set(tabId, handler)
  return () => {
    if (handlers.get(tabId) === handler) handlers.delete(tabId)
  }
}

/** Zooms the given tab if it can; false when it has no zoom of its own. */
export function zoomViewer(tabId: string | null, step: ZoomStep): boolean {
  const handler = tabId ? handlers.get(tabId) : undefined
  if (!handler) return false
  handler(step)
  return true
}

/** Page zoom levels, like a browser's. */
export const ZOOM_LEVELS = [0.3, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3]
export const ZOOM_MIN = ZOOM_LEVELS[0]
export const ZOOM_MAX = ZOOM_LEVELS[ZOOM_LEVELS.length - 1]

/** The next level up or down from `current` (which may sit between levels). */
export function nextZoomLevel(current: number, step: 'in' | 'out'): number {
  if (step === 'in') return ZOOM_LEVELS.find((z) => z > current + 1e-3) ?? ZOOM_MAX
  return [...ZOOM_LEVELS].reverse().find((z) => z < current - 1e-3) ?? ZOOM_MIN
}

/** Ctrl+wheel: smooth zoom; one mouse notch (100) is about one level. */
export function wheelZoom(current: number, deltaY: number): number {
  const next = current * Math.exp(-deltaY * 0.0018)
  // Snap to 100% when passing close to it, so the original size is easy to hit.
  const snapped = Math.abs(next - 1) < 0.04 ? 1 : next
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, snapped))
}
