/**
 * CSV / TSV for the data viewer: an RFC 4180 parser (quoted fields may hold
 * delimiters, doubled quotes and line breaks), delimiter detection, and the
 * sorting and filtering the table offers. Read only: nothing is written back.
 */

export interface CsvTable {
  rows: string[][]
  /** Width of the widest row. Short rows store only fields present in the file. */
  columns: number
  delimiter: string
  /** Set when the file could not be read cleanly (e.g. an unclosed quote). */
  warning?: string
}

const CANDIDATES = [',', '\t', ';', '|']

/** Counts delimiters outside quotes in the first records, including multiline records. */
export function detectDelimiter(text: string): string {
  const records: number[][] = []
  let counts = CANDIDATES.map(() => 0)
  let quoted = false
  let start = 0
  for (let i = 0; i < text.length && records.length < 20; i++) {
    const ch = text[i]
    if (ch === '"') quoted = !quoted
    else if (!quoted) {
      if (ch === '\r' || ch === '\n') {
        if (text.slice(start, i).trim()) records.push(counts)
        counts = CANDIDATES.map(() => 0)
        if (ch === '\r' && text[i + 1] === '\n') i++
        start = i + 1
      } else {
        const at = CANDIDATES.indexOf(ch)
        if (at !== -1) counts[at]++
      }
    }
  }
  if (records.length < 20 && start < text.length) records.push(counts)
  let best = ','
  let bestScore = 0
  for (const [index, delimiter] of CANDIDATES.entries()) {
    const used = records.map((record) => record[index]).filter((n) => n > 0)
    if (!used.length) continue
    // Consistent counts across lines score higher than a lot on one line.
    const consistent = used.filter((n) => n === used[0]).length
    const score = consistent * 10 + used.length
    if (score > bestScore) {
      best = delimiter
      bestScore = score
    }
  }
  return best
}

export function parseCsv(input: string, delimiter = detectDelimiter(input)): CsvTable {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  let quoteStart = -1
  let recordStart = 0
  let i = 0
  const endRow = () => {
    if (i === recordStart) return // A blank line is not a record.
    row.push(field)
    field = ''
    rows.push(row)
    row = []
  }
  while (i < text.length) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i += 2
          continue
        }
        quoted = false
      } else field += ch
      i++
      continue
    }
    if (ch === '"' && field === '') {
      quoted = true
      quoteStart = i
    } else if (ch === delimiter) {
      row.push(field)
      field = ''
    } else if (ch === '\r' || ch === '\n') {
      endRow()
      if (ch === '\r' && text[i + 1] === '\n') i++
      recordStart = i + 1
    } else field += ch
    i++
  }
  endRow()

  const columns = rows.reduce((max, r) => Math.max(max, r.length), 0)
  const warning = quoted
    ? `第 ${text.slice(0, quoteStart).split('\n').length} 行有一个没有闭合的引号，之后的内容被读成了同一个单元格。`
    : undefined
  return { rows, columns, delimiter, warning }
}

const NUMBER = /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?%?$/i
const collator = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' })

/** Numbers compare by value, text naturally (file2 before file10). */
export function compareCells(a: string, b: string): number {
  const x = a.trim().replace(/,/g, '')
  const y = b.trim().replace(/,/g, '')
  if (NUMBER.test(x) && NUMBER.test(y)) return parseFloat(x) - parseFloat(y)
  return collator.compare(a, b)
}

/** A sorted copy; empty cells stay at the end in both directions. */
export function sortRows(rows: string[][], column: number, direction: 'asc' | 'desc'): string[][] {
  const sign = direction === 'asc' ? 1 : -1
  return [...rows].sort((r1, r2) => {
    const a = r1[column] ?? ''
    const b = r2[column] ?? ''
    if (!a.trim() || !b.trim()) return (a.trim() ? 0 : 1) - (b.trim() ? 0 : 1)
    return sign * compareCells(a, b)
  })
}

export function filterRows(rows: string[][], query: string): string[][] {
  const q = query.trim().toLowerCase()
  if (!q) return rows
  return rows.filter((r) => r.some((cell) => cell.toLowerCase().includes(q)))
}

/** Replacement characters mean the bytes were not UTF-8 (often GBK from Excel). */
export function looksMisdecoded(text: string): boolean {
  return text.includes('�')
}
