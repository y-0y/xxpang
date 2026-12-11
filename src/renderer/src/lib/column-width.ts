/** The text column's width range and step, the same as Settings › 文本宽度. */
export const COLUMN_MIN = 600
export const COLUMN_MAX = 2000
const STEP = 80

/**
 * One step of 正文加宽 / 正文变窄. A width setting wider than the window
 * shows as the window's width, so steps start from what is visible:
 * otherwise narrowing 1280 → 1200 in a 920 px editor changes nothing on
 * screen. `changed` is false when the step would not change what is seen.
 */
export function stepColumn(setting: number, visible: number, direction: 1 | -1): { width: number; changed: boolean } {
  const shown = Math.min(setting, visible)
  if (direction < 0) {
    const width = Math.max(COLUMN_MIN, shown - STEP)
    return { width, changed: width < shown }
  }
  if (setting >= visible || setting >= COLUMN_MAX) return { width: setting, changed: false }
  return { width: Math.min(COLUMN_MAX, visible, setting + STEP), changed: true }
}
