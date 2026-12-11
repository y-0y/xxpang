/**
 * Table cell widths. Chinese text may break between any two characters, so
 * the browser treats a column of short labels (编号, T1) as one character wide
 * and squeezes it until the label stacks vertically. Short cells are therefore
 * kept on one line; longer ones wrap as usual. Shared by the editor's tables
 * and HTML/PDF export so both lay out alike.
 */

/** Display width of text in em: CJK and full-width characters count as one, others about half. */
export function textEm(text: string): number {
  let em = 0
  for (const ch of text.replace(/[`*_~]/g, '')) em += /[⺀-鿿가-힯豈-﫿＀-￯]/.test(ch) ? 1 : 0.56
  return em
}

/** About four CJK characters or eight Latin ones. */
const SHORT_CELL_EM = 4.5

export function isShortCell(text: string): boolean {
  return textEm(text.trim()) <= SHORT_CELL_EM
}

/** A column whose every cell is at most this wide reads as a column of labels (I（Insightful）, 调整对象). */
const LABEL_COLUMN_EM = 10
/** Unwrapped label columns may take this much together, so the long column keeps room to wrap. */
const LABEL_COLUMNS_TOTAL_EM = 20

/**
 * Which cells stay on one line, by row (header first). When some column holds
 * long text, the narrow columns beside it are labels and are kept whole, so
 * "M（Misleading）" does not break at its bracket while "I（Insightful）" fits.
 * Otherwise only single short cells are kept whole.
 */
export function nowrapCells(rows: readonly (readonly string[])[]): boolean[][] {
  const widths: number[] = []
  for (const row of rows) row.forEach((text, c) => (widths[c] = Math.max(widths[c] ?? 0, textEm(text.trim()))))
  const labels = widths.map((em) => em <= LABEL_COLUMN_EM)
  const hasLong = labels.some((label) => !label)
  const total = widths.reduce((sum, em, c) => (labels[c] ? sum + em : sum), 0)
  const keepColumns = hasLong && total <= LABEL_COLUMNS_TOTAL_EM
  return rows.map((row) => row.map((text, c) => (keepColumns && labels[c]) || isShortCell(text)))
}
