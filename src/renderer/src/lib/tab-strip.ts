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
