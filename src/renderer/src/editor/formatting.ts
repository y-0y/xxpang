/**
 * Markdown formatting commands. Each returns a single transaction spec, so
 * one command is exactly one undo step, and each works across every cursor.
 */
import { type ChangeSpec, EditorSelection, type EditorState, type Line, type TransactionSpec } from '@codemirror/state'

const FORMAT = { scrollIntoView: true, userEvent: 'input.format' } as const

function runLength(state: EditorState, pos: number, direction: -1 | 1, char: string): number {
  let length = 0
  let at = direction === -1 ? pos - 1 : pos
  while (at >= 0 && at < state.doc.length && state.sliceDoc(at, at + 1) === char) {
    length++
    at += direction
  }
  return length
}

/** `*x*` toggled with `*` inside `**x**` is not an italic wrapper. */
function isBoldOnly(state: EditorState, from: number, to: number, marker: string): boolean {
  if (marker !== '*' && marker !== '_') return false
  return runLength(state, from, -1, marker) === 2 && runLength(state, to, 1, marker) === 2
}

export function toggleWrap(state: EditorState, marker: string): TransactionSpec {
  const m = marker.length
  const spec = state.changeByRange((range) => {
    const { from, to } = range
    const before = state.sliceDoc(from - m, from)
    const after = state.sliceDoc(to, to + m)
    if (before === marker && after === marker && !isBoldOnly(state, from, to, marker)) {
      return {
        changes: [
          { from: from - m, to: from },
          { from: to, to: to + m }
        ],
        range: EditorSelection.range(range.anchor - m, range.head - m)
      }
    }
    const text = state.sliceDoc(from, to)
    if (text.length >= 2 * m && text.startsWith(marker) && text.endsWith(marker)) {
      const inner = text.slice(m, text.length - m)
      return { changes: { from, to, insert: inner }, range: EditorSelection.range(from, from + inner.length) }
    }
    return {
      changes: [
        { from, insert: marker },
        { from: to, insert: marker }
      ],
      range: range.empty ? EditorSelection.cursor(from + m) : EditorSelection.range(range.anchor + m, range.head + m)
    }
  })
  return { ...spec, ...FORMAT }
}

function selectedLines(state: EditorState, skipBlankInMultiLine = false): Line[] {
  const lines: Line[] = []
  const seen = new Set<number>()
  for (const range of state.selection.ranges) {
    const first = state.doc.lineAt(range.from).number
    const last = state.doc.lineAt(range.to).number
    for (let n = first; n <= last; n++) {
      if (seen.has(n)) continue
      seen.add(n)
      const line = state.doc.line(n)
      if (skipBlankInMultiLine && first !== last && !line.text.trim()) continue
      lines.push(line)
    }
  }
  return lines
}

const HEADING = /^(\s{0,3})(#{1,6})(?:[ \t]+|$)/

/** Sets the heading level of every selected line; the same level toggles off. */
export function setHeading(state: EditorState, level: number): TransactionSpec {
  const changes: ChangeSpec[] = []
  for (const line of selectedLines(state)) {
    const match = HEADING.exec(line.text)
    const current = match ? match[2].length : 0
    const target = current === level ? 0 : level
    if (target === current) continue
    const indent = match ? match[1].length : 0
    const end = match ? match[0].length : 0
    changes.push({ from: line.from + indent, to: line.from + end, insert: target > 0 ? '#'.repeat(target) + ' ' : '' })
  }
  return { changes, ...FORMAT }
}

export type BlockKind = 'quote' | 'bullet' | 'ordered' | 'task'

const LIST_MARKER = /^(\s*)(?:[-*+] \[[ xX]\] |[-*+] |\d{1,9}[.)] )/
const PATTERNS: Record<BlockKind, RegExp> = {
  quote: /^(\s*)> ?/,
  task: /^(\s*)[-*+] \[[ xX]\] /,
  bullet: /^(\s*)[-*+] (?!\[[ xX]\] )/,
  ordered: /^(\s*)\d{1,9}[.)] /
}

/** Adds or removes a quote / list prefix on every selected line. */
export function toggleBlock(state: EditorState, kind: BlockKind): TransactionSpec {
  const lines = selectedLines(state, true)
  const pattern = PATTERNS[kind]
  const allHave = lines.length > 0 && lines.every((line) => pattern.test(line.text))
  const changes: ChangeSpec[] = []
  lines.forEach((line, index) => {
    if (allHave) {
      const match = pattern.exec(line.text)!
      changes.push({ from: line.from + match[1].length, to: line.from + match[0].length })
      return
    }
    if (kind === 'quote') {
      changes.push({ from: line.from, insert: '> ' })
      return
    }
    const existing = LIST_MARKER.exec(line.text)
    const indent = existing ? existing[1].length : (/^\s*/.exec(line.text)?.[0].length ?? 0)
    const end = existing ? existing[0].length : indent
    const marker = kind === 'bullet' ? '- ' : kind === 'task' ? '- [ ] ' : `${index + 1}. `
    changes.push({ from: line.from + indent, to: line.from + end, insert: marker })
  })
  return { changes, ...FORMAT }
}

export function insertLink(state: EditorState): TransactionSpec {
  const spec = state.changeByRange((range) => {
    const text = state.sliceDoc(range.from, range.to)
    if (/^https?:\/\/\S+$/.test(text)) {
      return { changes: { from: range.from, to: range.to, insert: `[](${text})` }, range: EditorSelection.cursor(range.from + 1) }
    }
    const insert = `[${text}]()`
    const cursor = text ? range.from + text.length + 3 : range.from + 1
    return { changes: { from: range.from, to: range.to, insert }, range: EditorSelection.cursor(cursor) }
  })
  return { ...spec, ...FORMAT }
}

export function insertCodeBlock(state: EditorState): TransactionSpec {
  const spec = state.changeByRange((range) => {
    const first = state.doc.lineAt(range.from)
    const last = state.doc.lineAt(range.to)
    if (range.empty && !first.text.trim()) {
      return { changes: { from: first.from, to: first.to, insert: '```\n\n```' }, range: EditorSelection.cursor(first.from + 3) }
    }
    const body = state.sliceDoc(first.from, last.to)
    return {
      changes: { from: first.from, to: last.to, insert: '```\n' + body + '\n```' },
      range: EditorSelection.cursor(first.from + 3)
    }
  })
  return { ...spec, ...FORMAT }
}

/**
 * Inserts a block (table, formula, rule) on lines of its own at the main
 * cursor, with blank lines around it as Markdown needs. `cursorAt` is the
 * offset inside `block` where the cursor ends up.
 */
export function insertBlock(state: EditorState, block: string, cursorAt = block.length): TransactionSpec {
  const range = state.selection.main
  const line = state.doc.lineAt(range.head)
  const blank = !line.text.trim()
  const at = blank ? line.from : line.to
  const before = blank ? (line.number > 1 && state.doc.line(line.number - 1).text.trim() ? '\n' : '') : '\n\n'
  const nextLine = line.number < state.doc.lines ? state.doc.line(line.number + 1) : null
  // The line's own line break follows the block: one more makes a blank line.
  const after = nextLine && nextLine.text.trim() ? '\n' : ''
  const insert = before + block + after
  return {
    changes: { from: at, to: blank ? line.to : at, insert },
    selection: EditorSelection.cursor(at + before.length + cursorAt),
    ...FORMAT
  }
}

/** `$$` formula block with the cursor on its empty middle line. */
export function insertMathBlock(state: EditorState): TransactionSpec {
  return insertBlock(state, '$$\n\n$$', 3)
}
