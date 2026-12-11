/**
 * Width of a side panel resized by its inner edge: `right` for a panel docked
 * on the left (sidebar), `left` for one docked on the right (outline).
 */
export type ResizeEdge = 'left' | 'right'

export interface WidthLimits {
  min: number
  max: number
}

const clamp = (width: number, { min, max }: WidthLimits) => Math.round(Math.min(max, Math.max(min, width)))

/** Width after dragging the edge `dx` pixels to the right. */
export function dragWidth(start: number, dx: number, edge: ResizeEdge, limits: WidthLimits): number {
  return clamp(edge === 'right' ? start + dx : start - dx, limits)
}

/** Width after an arrow key moves the edge (10px, 40px with Shift); null for other keys. */
export function keyWidth(width: number, key: string, shift: boolean, edge: ResizeEdge, limits: WidthLimits): number | null {
  if (key !== 'ArrowLeft' && key !== 'ArrowRight') return null
  const step = shift ? 40 : 10
  return dragWidth(width, key === 'ArrowRight' ? step : -step, edge, limits)
}

/** Pointer drag on a resize handle; `apply` receives each new width. */
export function startPanelResize(event: PointerEvent, start: number, edge: ResizeEdge, limits: WidthLimits, apply: (width: number) => void): void {
  const target = event.currentTarget as HTMLElement
  target.setPointerCapture(event.pointerId)
  const startX = event.clientX
  const move = (e: PointerEvent) => apply(dragWidth(start, e.clientX - startX, edge, limits))
  const up = () => {
    target.removeEventListener('pointermove', move)
    target.removeEventListener('pointerup', up)
    target.removeEventListener('pointercancel', up)
  }
  target.addEventListener('pointermove', move)
  target.addEventListener('pointerup', up)
  target.addEventListener('pointercancel', up)
}
