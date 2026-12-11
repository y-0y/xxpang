/** Narrowest a table column gets, and the widest it starts at when room is short. */
export const COLUMN_MIN = 56
export const COLUMN_CAP = 360
const COLUMN_MAX = 4096

/** Fits the longest visible line, including rows outside the viewport. */
export function columnContentWidth(
  rows: readonly string[][],
  column: number,
  headingWidth: number,
  measure: (line: string) => number
): number {
  let widest = headingWidth + 16
  const padding = 22
  for (const row of rows) {
    for (const line of (row[column] ?? '').split(/\r\n|\r|\n/)) {
      widest = Math.max(widest, measure(line))
      if (widest + padding >= COLUMN_MAX) return COLUMN_MAX
    }
  }
  return widest + padding
}

/**
 * Starting widths for a table's columns, from each column's natural width
 * (its longest content). Long columns start at the cap; spare room in the
 * window then goes to the columns that would otherwise be cut off, in
 * proportion to what each still lacks, but never past what it needs.
 */
export function fitColumns(natural: number[], available: number): number[] {
  const need = natural.map((w) => Math.max(COLUMN_MIN, Math.ceil(w)))
  const widths = need.map((w) => Math.min(w, COLUMN_CAP))
  let spare = available - widths.reduce((a, b) => a + b, 0)
  const lacking = () => widths.map((w, i) => need[i] - w)
  if (spare <= 0) return widths
  const missing = lacking().reduce((a, b) => a + b, 0)
  if (missing <= 0) return widths
  if (missing <= spare) return need
  // Not enough for everyone: share in proportion; rounding leftovers go to the first lacking columns.
  const short = lacking()
  for (let i = 0; i < widths.length; i++) widths[i] += Math.floor((short[i] / missing) * spare)
  spare = available - widths.reduce((a, b) => a + b, 0)
  for (let i = 0; i < widths.length && spare > 0; i++) {
    if (widths[i] < need[i]) {
      widths[i]++
      spare--
    }
  }
  return widths
}

/** A width the user dragged to, rounded and kept in bounds. */
export const clampWidth = (width: number): number => Math.round(Math.max(COLUMN_MIN, Math.min(COLUMN_MAX, width)))
