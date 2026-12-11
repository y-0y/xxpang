/**
 * JSON for the data viewer: parsing with a line/column on errors, and a tree
 * flattened into rows (so a long document scrolls as a virtual list). Paths
 * such as `$.users[0].name` identify nodes, for expanding and copying.
 */

export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue }

export type ParseResult = { ok: true; value: JsonValue } | { ok: false; message: string; line: number; column: number }

export function parseJson(input: string): ParseResult {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input
  try {
    return { ok: true, value: JSON.parse(text) as JsonValue }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    // V8: "... at position 42" or "... (line 3 column 5)".
    const lineCol = /line (\d+) column (\d+)/.exec(message)
    if (lineCol) return { ok: false, message, line: Number(lineCol[1]), column: Number(lineCol[2]) }
    const position = /position (\d+)/.exec(message)
    const offset = position ? Number(position[1]) : errorOffset(text)
    const before = text.slice(0, offset).split('\n')
    return { ok: false, message, line: before.length, column: before[before.length - 1].length + 1 }
  }
}

/**
 * Where JSON.parse gave up. Newer Chromium messages carry no offset ("Unexpected
 * token '}', … is not valid JSON"), so a small scanner walks the grammar and
 * stops at the first character that cannot continue it.
 */
function errorOffset(t: string): number {
  let i = 0
  const fail = (): never => {
    throw new RangeError(String(i))
  }
  const space = () => {
    while (i < t.length && (t[i] === ' ' || t[i] === '\t' || t[i] === '\n' || t[i] === '\r')) i++
  }
  const string = () => {
    i++
    while (i < t.length) {
      const c = t[i]
      if (c === '"') return void i++
      if (c === '\\') i += 2
      else if (c < ' ') fail()
      else i++
    }
    fail()
  }
  const value = (): void => {
    space()
    const c = t[i]
    if (c === '{' || c === '[') {
      const close = c === '{' ? '}' : ']'
      i++
      space()
      if (t[i] === close) return void i++
      for (;;) {
        if (c === '{') {
          space()
          if (t[i] !== '"') fail()
          string()
          space()
          if (t[i] !== ':') fail()
          i++
        }
        value()
        space()
        if (t[i] === ',') i++
        else if (t[i] === close) return void i++
        else fail()
      }
    }
    if (c === '"') return string()
    const number = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/.exec(t.slice(i, i + 400))
    if (number) return void (i += number[0].length)
    for (const literal of ['true', 'false', 'null']) if (t.startsWith(literal, i)) return void (i += literal.length)
    fail()
  }
  try {
    value()
    space()
    return i < t.length ? i : t.length
  } catch (error) {
    // Our own stop signal carries the offset; a stack overflow (very deep nesting) gives up.
    return error instanceof RangeError && /^\d+$/.test(error.message) ? Number(error.message) : t.length
  }
}

export type PathPart = string | number

const IDENTIFIER = /^[\p{L}_$][\p{L}\p{N}_$]*$/u

function childPath(path: string, key: PathPart): string {
  if (typeof key === 'number') return `${path}[${key}]`
  return IDENTIFIER.test(key) ? `${path}.${key}` : `${path}[${JSON.stringify(key)}]`
}

/** `$`, then `.key`, `["odd key"]` or `[3]`. */
export function pathLabel(parts: PathPart[]): string {
  let out = ''
  for (const [i, part] of parts.entries()) {
    if (i === 0) out = String(part)
    else out = childPath(out, part)
  }
  return out
}

export interface TreeRow {
  path: string
  depth: number
  /** Object key or array index; null for the root. */
  key: string | number | null
  kind: 'object' | 'array' | 'string' | 'number' | 'boolean' | 'null' | 'more'
  /** The node's value (containers too, for copying). */
  value?: JsonValue
  /** Number of children of an object or array. */
  size?: number
  expanded?: boolean
  /** For `more` rows: children not shown yet, and the container they belong to. */
  remaining?: number
  parent?: string
}

/** Children shown per container before a 显示更多 row. */
export const CHILD_PAGE = 200

const kindOf = (value: JsonValue): TreeRow['kind'] =>
  value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value === 'object' ? 'object' : (typeof value as 'string' | 'number' | 'boolean')

function entries(value: JsonValue): [PathPart, JsonValue][] {
  if (Array.isArray(value)) return value.map((v, i) => [i, v])
  if (value && typeof value === 'object') return Object.entries(value)
  return []
}

/** The rows on screen: expanded containers show their children (paged). */
export function flattenTree(root: JsonValue, expanded: Set<string>, shown = new Map<string, number>(), visible?: Map<string, Set<number>>): TreeRow[] {
  const rows: TreeRow[] = []
  const pending: (TreeRow | { value: JsonValue; path: string; depth: number; key: PathPart | null })[] = [
    { value: root, path: '$', depth: 0, key: null }
  ]
  while (pending.length) {
    const node = pending.pop()!
    if ('kind' in node) {
      rows.push(node)
      continue
    }
    const { value, path, depth, key } = node
    const kind = kindOf(value)
    const container = kind === 'object' || kind === 'array'
    const children = container ? entries(value) : []
    const open = container && expanded.has(path)
    rows.push({ path, depth, key, kind, value, size: container ? children.length : undefined, expanded: container ? open : undefined })
    if (!open) continue
    const limit = Math.min(shown.get(path) ?? CHILD_PAGE, children.length)
    const indices = [...(visible?.get(path) ?? [])].filter((i) => i >= limit).sort((a, b) => b - a)
    const remaining = children.length - limit - indices.length
    if (remaining > 0) pending.push({ path: `${path}…more`, depth: depth + 1, key: null, kind: 'more', remaining, parent: path })
    for (let i = limit - 1; i >= 0; i--) indices.push(i)
    for (const i of indices) {
      const [key, value] = children[i]
      pending.push({ value, path: childPath(path, key), depth: depth + 1, key })
    }
  }
  return rows
}

/** The root and its direct children open, as most JSON viewers start. */
export function initialExpanded(root: JsonValue): Set<string> {
  const open = new Set<string>(['$'])
  for (const [key, child] of entries(root)) {
    if (child && typeof child === 'object' && entries(child).length) open.add(pathLabel(['$', key]))
  }
  return open
}

/** Nodes whose key or (scalar) value contains the query, and the containers to open to show them. */
export function matchingPaths(root: JsonValue, query: string, limit = 2000) {
  const q = query.trim().toLowerCase()
  const hits = new Set<string>()
  const open = new Set<string>()
  const visible = new Map<string, Set<number>>()
  if (!q) return { hits, open, visible }
  type Node = { value: JsonValue; path: string; key: PathPart | null; index: number; parent?: Node }
  const pending: Node[] = [{ value: root, path: '$', key: null, index: 0 }]
  while (pending.length && hits.size < limit) {
    const node = pending.pop()!
    const { value, path, key } = node
    const scalar = value === null || typeof value !== 'object'
    const keyHit = typeof key === 'string' && key.toLowerCase().includes(q)
    const valueHit = scalar && String(value).toLowerCase().includes(q)
    if (keyHit || valueHit) {
      hits.add(path)
      for (let child = node; child.parent; child = child.parent) {
        const parentPath = child.parent.path
        open.add(parentPath)
        let indices = visible.get(parentPath)
        if (!indices) visible.set(parentPath, indices = new Set())
        if (indices.has(child.index)) break
        indices.add(child.index)
      }
    }
    const children = entries(value)
    for (let i = children.length - 1; i >= 0; i--) {
      const [key, value] = children[i]
      pending.push({ value, path: childPath(path, key), key, index: i, parent: node })
    }
  }
  return { hits, open, visible }
}

/** Every container path under `path` (for 展开全部), up to `limit`. */
export function containerPaths(value: JsonValue, path: string, limit = 5000): string[] {
  const out: string[] = []
  const pending = [{ node: value, label: path }]
  while (pending.length && out.length < limit) {
    const { node, label } = pending.pop()!
    if (!node || typeof node !== 'object') continue
    out.push(label)
    const children = entries(node)
    for (let i = children.length - 1; i >= 0; i--) {
      const [key, child] = children[i]
      if (child && typeof child === 'object') pending.push({ node: child, label: childPath(label, key) })
    }
  }
  return out
}

/** Format copied values. Deep trees use compact JSON when native formatting hits the stack limit. */
export function stringifyJson(value: JsonValue): string {
  try {
    return JSON.stringify(value, null, 2)
  } catch (error) {
    if (!(error instanceof RangeError)) throw error
  }

  const output: string[] = []
  const pending: (string | { value: JsonValue })[] = [{ value }]
  while (pending.length) {
    const next = pending.pop()!
    if (typeof next === 'string') {
      output.push(next)
      continue
    }
    const { value } = next
    if (!value || typeof value !== 'object') {
      output.push(JSON.stringify(value))
      continue
    }
    const array = Array.isArray(value)
    output.push(array ? '[' : '{')
    pending.push(array ? ']' : '}')
    const children = entries(value)
    for (let i = children.length - 1; i >= 0; i--) {
      const [key, child] = children[i]
      pending.push({ value: child })
      if (!array) pending.push(JSON.stringify(key) + ':')
      if (i > 0) pending.push(',')
    }
  }
  return output.join('')
}
