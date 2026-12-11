/**
 * Line diff for comparing two versions side by side (Myers' algorithm, as
 * in git), with the changed characters highlighted inside changed lines.
 */

export type DiffKind = 'equal' | 'delete' | 'insert'

/** Beyond this many edits, the changed middle is shown as replaced (keeps time and memory bounded). */
const MAX_EDITS = 4000

/** Edit script between two sequences: runs of equal / deleted / inserted items. */
export function diffSequences<T>(a: readonly T[], b: readonly T[]): { kind: DiffKind; aFrom: number; bFrom: number; count: number }[] {
  // Common prefix and suffix are cheap to strip and keep the core small.
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start++
  let endA = a.length
  let endB = b.length
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--
    endB--
  }
  const n = endA - start
  const m = endB - start
  // v[k + off] is the furthest x on diagonal k; each round keeps a copy of
  // the diagonals it can reach (typed arrays: a few bytes per entry, not a Map).
  const max = n && m && Math.abs(n - m) <= MAX_EDITS ? Math.min(n + m, MAX_EDITS) : -1
  const off = Math.max(0, max) + 1
  const v = new Int32Array(2 * off + 1).fill(-1)
  v[1 + off] = 0
  const trace: Int32Array[] = []
  let found = n === 0 && m === 0
  for (let d = 0; d <= max && !found; d++) {
    trace.push(v.slice(off - d - 1, off + d + 2))
    for (let k = -d; k <= d; k += 2) {
      const down = k === -d || (k !== d && v[k - 1 + off] < v[k + 1 + off])
      let x = down ? Math.max(0, v[k + 1 + off]) : v[k - 1 + off] + 1
      let y = x - k
      while (x < n && y < m && a[start + x] === b[start + y]) {
        x++
        y++
      }
      v[k + off] = x
      if (x >= n && y >= m) {
        found = true
        break
      }
    }
  }
  // Walk the trace back into single steps, then merge them into runs. Texts
  // too different to diff within MAX_EDITS: the whole middle is replaced.
  const steps: DiffKind[] = []
  let x = n
  let y = m
  for (let d = trace.length - 1; found && d >= 0 && (x > 0 || y > 0); d--) {
    const vd = trace[d]
    const at = (k: number) => vd[k + d + 1]
    const k = x - y
    const down = k === -d || (k !== d && at(k - 1) < at(k + 1))
    const prevK = down ? k + 1 : k - 1
    const prevX = Math.max(0, at(prevK))
    const prevY = prevX - prevK
    while (x > prevX && y > prevY) {
      steps.push('equal')
      x--
      y--
    }
    if (d > 0) {
      steps.push(down ? 'insert' : 'delete')
      if (down) y--
      else x--
    }
  }
  while (found && x > 0 && y > 0) {
    steps.push('equal')
    x--
    y--
  }
  steps.reverse()

  const runs: { kind: DiffKind; aFrom: number; bFrom: number; count: number }[] = []
  const push = (kind: DiffKind, aFrom: number, bFrom: number, count: number) => {
    const last = runs[runs.length - 1]
    if (last && last.kind === kind) last.count += count
    else if (count > 0) runs.push({ kind, aFrom, bFrom, count })
  }
  push('equal', 0, 0, start)
  if (!found) {
    push('delete', start, start, n)
    push('insert', endA, start, m)
  }
  let ai = start
  let bi = start
  for (const step of steps) {
    push(step, ai, bi, 1)
    if (step !== 'insert') ai++
    if (step !== 'delete') bi++
  }
  push('equal', endA, endB, a.length - endA)
  return runs
}

/** A piece of a line, marked when it differs from the other side. */
export interface Part {
  text: string
  changed: boolean
}

/** Character-level difference of two versions of one line. */
export function diffChars(a: string, b: string): { left: Part[]; right: Part[] } {
  // Very long lines: highlight the changed middle only (cheap and still useful).
  if (a.length * b.length > 4_000_000) {
    let s = 0
    while (s < a.length && s < b.length && a[s] === b[s]) s++
    let ea = a.length
    let eb = b.length
    while (ea > s && eb > s && a[ea - 1] === b[eb - 1]) {
      ea--
      eb--
    }
    const parts = (text: string, end: number): Part[] =>
      [
        { text: text.slice(0, s), changed: false },
        { text: text.slice(s, end), changed: true },
        { text: text.slice(end), changed: false }
      ].filter((p) => p.text)
    return { left: parts(a, ea), right: parts(b, eb) }
  }
  const left: Part[] = []
  const right: Part[] = []
  const add = (parts: Part[], text: string, changed: boolean) => {
    const last = parts[parts.length - 1]
    if (last && last.changed === changed) last.text += text
    else if (text) parts.push({ text, changed })
  }
  const ac = Array.from(a)
  const bc = Array.from(b)
  for (const run of diffSequences(ac, bc)) {
    if (run.kind !== 'insert') add(left, ac.slice(run.aFrom, run.aFrom + run.count).join(''), run.kind === 'delete')
    if (run.kind !== 'delete') add(right, bc.slice(run.bFrom, run.bFrom + run.count).join(''), run.kind === 'insert')
  }
  return { left, right }
}

/** One row of a side-by-side comparison. */
export interface DiffRow {
  kind: 'equal' | 'change' | 'delete' | 'insert'
  /** 1-based line numbers, when the side has a line in this row. */
  leftLine?: number
  rightLine?: number
  left?: Part[]
  right?: Part[]
}

/**
 * Side-by-side rows: unchanged lines, removed lines (left only), added lines
 * (right only), and changed lines paired up with their changed characters.
 */
export function sideBySide(before: string, after: string): DiffRow[] {
  const a = before.split(/\r?\n/)
  const b = after.split(/\r?\n/)
  const rows: DiffRow[] = []
  const runs = diffSequences(a, b)
  for (let i = 0; i < runs.length; i++) {
    const run = runs[i]
    if (run.kind === 'equal') {
      for (let j = 0; j < run.count; j++) {
        const text = a[run.aFrom + j]
        rows.push({ kind: 'equal', leftLine: run.aFrom + j + 1, rightLine: run.bFrom + j + 1, left: [{ text, changed: false }], right: [{ text, changed: false }] })
      }
      continue
    }
    // A deletion followed by an insertion is a change: pair the lines up.
    const next = runs[i + 1]
    if (run.kind === 'delete' && next?.kind === 'insert') {
      const pairs = Math.min(run.count, next.count)
      for (let j = 0; j < pairs; j++) {
        const { left, right } = diffChars(a[run.aFrom + j], b[next.bFrom + j])
        rows.push({ kind: 'change', leftLine: run.aFrom + j + 1, rightLine: next.bFrom + j + 1, left, right })
      }
      for (let j = pairs; j < run.count; j++) rows.push({ kind: 'delete', leftLine: run.aFrom + j + 1, left: [{ text: a[run.aFrom + j], changed: true }] })
      for (let j = pairs; j < next.count; j++) rows.push({ kind: 'insert', rightLine: next.bFrom + j + 1, right: [{ text: b[next.bFrom + j], changed: true }] })
      i++
      continue
    }
    for (let j = 0; j < run.count; j++) {
      if (run.kind === 'delete') rows.push({ kind: 'delete', leftLine: run.aFrom + j + 1, left: [{ text: a[run.aFrom + j], changed: true }] })
      else rows.push({ kind: 'insert', rightLine: run.bFrom + j + 1, right: [{ text: b[run.bFrom + j], changed: true }] })
    }
  }
  return rows
}

/** Counts for the header: lines added and removed (a changed line counts as both). */
export function diffStats(rows: DiffRow[]): { added: number; removed: number; changes: number } {
  let added = 0
  let removed = 0
  let changes = 0
  let inChange = false
  for (const row of rows) {
    if (row.kind === 'equal') {
      inChange = false
      continue
    }
    if (!inChange) changes++
    inChange = true
    if (row.kind !== 'insert') removed++
    if (row.kind !== 'delete') added++
  }
  return { added, removed, changes }
}
