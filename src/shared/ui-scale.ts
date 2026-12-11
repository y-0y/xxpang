/** The interface scale for a display: see src/main/ui-scale.ts. */
import { SETTINGS_LIMITS, type UiScale } from './settings'

/** Logical width -> scale, interpolated linearly between the points. */
const AUTO_POINTS: readonly [number, number][] = [
  [1920, 1],
  [2560, 1.25],
  [3840, 1.5]
]

/** The automatic scale for a display of this logical size, in 5% steps. */
export function autoUiScale(size: { width: number; height: number }): number {
  // The long side, so a portrait monitor is treated like the same monitor in landscape.
  const width = Math.max(size.width, size.height)
  const [first] = AUTO_POINTS
  const last = AUTO_POINTS[AUTO_POINTS.length - 1]
  let scale = first[1]
  if (width >= last[0]) scale = last[1]
  else {
    for (let i = 1; i < AUTO_POINTS.length; i++) {
      const [x0, y0] = AUTO_POINTS[i - 1]
      const [x1, y1] = AUTO_POINTS[i]
      if (width > x0 && width <= x1) scale = y0 + ((width - x0) / (x1 - x0)) * (y1 - y0)
    }
  }
  return Math.round(scale * 20) / 20
}

/** The zoom factor to apply for a preference on a display. */
export function effectiveUiScale(preference: UiScale, display: { width: number; height: number }): number {
  if (preference === 'auto') return autoUiScale(display)
  const [min, max] = SETTINGS_LIMITS.uiScale
  return Math.min(max, Math.max(min, preference))
}
