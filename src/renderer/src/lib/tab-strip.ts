/** Where a horizontally scrolling tab strip stands. */
export interface StripEdges {
  /** Some tabs are out of sight. */
  overflow: boolean
  atStart: boolean
  atEnd: boolean
}

/** Rounding of fractional layout widths. */
const SLACK = 1

export function stripEdges(scrollLeft: number, clientWidth: number, scrollWidth: number): StripEdges {
  const max = scrollWidth - clientWidth
  return { overflow: max > SLACK, atStart: scrollLeft <= SLACK, atEnd: scrollLeft >= max - SLACK }
}

/** Target of an arrow click: 80% of the strip, so a tab from before stays in sight. */
export function pageScroll(scrollLeft: number, clientWidth: number, scrollWidth: number, dir: 1 | -1): number {
  const max = Math.max(0, scrollWidth - clientWidth)
  return Math.min(max, Math.max(0, Math.round(scrollLeft + dir * clientWidth * 0.8)))
}

/** Native horizontal/zoom gestures stay native. Consume a vertical mouse wheel only
 * if the tab strip can actually move in that direction. DOM_DELTA_LINE/PAGE
 * are separate units (not pixel distances). */
export function wheelTarget(left: number, width: number, total: number,
  wheel: Pick<WheelEvent, 'deltaX' | 'deltaY' | 'deltaMode' | 'ctrlKey' | 'metaKey' | 'shiftKey'>): number | null {
  if (wheel.ctrlKey || wheel.metaKey || wheel.shiftKey || Math.abs(wheel.deltaY) <= Math.abs(wheel.deltaX)) return null
  const max = Math.max(0, total - width)
  if (max <= SLACK || (wheel.deltaY < 0 ? left <= 0 : left >= max)) return null
  const unit = wheel.deltaMode === 1 ? 16 : wheel.deltaMode === 2 ? width : 1
  return Math.min(max, Math.max(0, left + wheel.deltaY * unit))
}

/** Tabs are ordered left-to-right. Find the wholly visible interval without
 * measuring every tab on every scroll frame. A partially clipped tab is hidden. */
export function hiddenTabCount(count: number, left: number, right: number,
  bounds: (i: number) => { left: number; right: number }): number {
  function lowerBound(test: (i: number) => boolean): number {
    let lo = 0, hi = count
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2)
      if (test(mid)) hi = mid
      else lo = mid + 1
    }
    return lo
  }
  const start = lowerBound(i => bounds(i).left >= left - SLACK)
  const end = lowerBound(i => bounds(i).right > right + SLACK)
  return count - Math.max(0, end - start)
}
