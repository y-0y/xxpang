import { extractAnchorIds, extractHeadings, FENCE, headingSlug, HTML_ANCHOR_LINE, HTML_ANCHOR_TAG, HTML_COMMENT_LINE } from './outline'

export interface AnchorCleanOptions {
  /** Remove `<a id="…"></a>` / `<a name="…"></a>` tags and update TOC links (default: true). */
  anchors?: boolean
  /** Remove `<!-- … -->` comment remarks outside code blocks (default: true). */
  comments?: boolean
  /** Old→new id map of another file, by the link path as written (`other.md`); used by batch cleaning. */
  linkedMap?: (linkPath: string) => ReadonlyMap<string, string> | undefined
  /** Lower-case anchor ids that other files link to; kept unless a heading replaces them. */
  externalRefs?: ReadonlySet<string>
}

export interface AnchorCleanResult {
  text: string
  changed: boolean
  anchorsRemoved: number
  commentsRemoved: number
  linksUpdated: number
  mappings: { from: string; to: string }[]
}

const ANCHOR_WITH_SPACE = new RegExp(`([ \\t]*)(${HTML_ANCHOR_TAG.source})([ \\t]*)`, 'gi')
const COMMENT_WITH_SPACE = /([ \t]*)(<!--[\s\S]*?-->)([ \t]*)/g
/** A line that starts its own block, so it cannot continue the paragraph above. */
const BLOCK_START = /^[ \t>]*(?:[-*+][ \t]|\d+[.)][ \t]|#{1,6}(?:[ \t]|$)|`{3}|~{3}|\||<)/
/** `](path#frag)`, `](<path#frag>)`, `[ref]: path#frag` and `href="path#frag"`; groups: prefix, path, fragment. */
const LINK_TARGETS = [
  /(\]\([ \t]*<?)([^)\s<>#]*)#([^)\s<>"']+)/g,
  /^( {0,3}\[[^\]]+\]:[ \t]*<?)([^\s<>#]*)#([^\s<>"']+)/g,
  /(\bhref\s*=\s*["'])([^"'#]*)#([^"']+)/gi
]

function decodeFragment(raw: string): string {
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}

const idKey = (raw: string): string => decodeFragment(raw).trim().toLowerCase()
const isUrl = (path: string): boolean => /^[a-z][a-z0-9+.-]*:/i.test(path) && !/^[a-z]:[\\/]/i.test(path)

/** Masks inline backtick spans (`…`) so tags/comments inside inline code are never touched. */
function maskInlineCode(line: string): { masked: string; restore: (s: string) => string } {
  if (!line.includes('`')) return { masked: line, restore: (s) => s }
  const codes: string[] = []
  const masked = line.replace(/(`+)([\s\S]*?[^`])\1(?!`)/g, (full) => {
    codes.push(full)
    return `\u0000CODE${codes.length - 1}\u0000`
  })
  return {
    masked,
    restore: (s: string) => s.replace(/\u0000CODE(\d+)\u0000/g, (_all, n: string) => codes[Number(n)])
  }
}

/** Calls `visit` for every link target with a `#fragment`; a returned string replaces the fragment. */
function rewriteFragments(line: string, visit: (path: string, fragment: string) => string | null): string {
  let out = line
  for (const pattern of LINK_TARGETS) {
    out = out.replace(pattern, (full, prefix: string, path: string, fragment: string) => {
      if (isUrl(path)) return full
      const next = visit(path, fragment)
      return next === null ? full : `${prefix}${path}#${next}`
    })
  }
  return out
}

/** Lines outside code fences, with inline code masked. */
function* proseLines(text: string): Generator<string> {
  let fence: string | null = null
  for (const line of text.split('\n')) {
    const match = FENCE.exec(line)
    if (fence) {
      if (match && match[1][0] === fence[0] && match[1].length >= fence.length) fence = null
      continue
    }
    if (match) {
      fence = match[1]
      continue
    }
    yield maskInlineCode(line).masked
  }
}

/** Fragment links in a document: `path` is '' for links within it. */
function linkTargets(text: string): { path: string; id: string }[] {
  const out: { path: string; id: string }[] = []
  for (const line of proseLines(text)) {
    rewriteFragments(line, (path, fragment) => {
      out.push({ path, id: idKey(fragment) })
      return null
    })
  }
  return out
}

/** Heading anchors: old id → native slug, plus every id a heading carries. */
function headingAnchors(text: string): { map: Map<string, string>; attached: Set<string>; mappings: { from: string; to: string }[] } {
  const seen = new Map<string, number>()
  const map = new Map<string, string>()
  const attached = new Set<string>()
  const mappings: { from: string; to: string }[] = []
  for (const heading of extractHeadings(text)) {
    const base = headingSlug(heading.text)
    const count = seen.get(base) ?? 0
    seen.set(base, count + 1)
    const slug = count === 0 ? base : `${base}-${count}`
    if (!slug || !heading.anchors) continue
    for (const id of heading.anchors) {
      attached.add(id)
      if (id !== slug && !map.has(id)) {
        map.set(id, slug)
        mappings.push({ from: id, to: slug })
      }
    }
  }
  return { map, attached, mappings }
}

/**
 * Removes inline tags matched by `pattern` (groups: lead space, tag, …, trail
 * space). Tight text stays tight, spaced text keeps one space, and leading
 * indentation survives.
 */
function stripInline(line: string, pattern: RegExp, remove: (groups: string[]) => boolean): { line: string; removed: number } {
  let removed = 0
  const out = line.replace(pattern, (...args: unknown[]) => {
    const full = args[0] as string
    const groups = args.slice(1, -2) as string[]
    const offset = args.at(-2) as number
    if (!remove(groups)) return full
    removed++
    const lead = groups[0]
    if (offset === 0) return lead
    if (offset + full.length === line.length) return ''
    return lead || groups.at(-1) ? ' ' : ''
  })
  return { line: out, removed }
}

const blank = (line: string | undefined): boolean => line === undefined || line.trim() === ''

/**
 * Removes `<a id="…"></a>` anchors (rewriting `#old-id` links to native
 * heading slugs) and/or `<!-- … -->` comments outside code blocks. An anchor
 * is kept when a link still points at it and no heading can stand in.
 */
export function cleanMarkdownAnchors(markdown: string, options: AnchorCleanOptions = {}): AnchorCleanResult {
  const cleanAnchors = options.anchors !== false
  const cleanComments = options.comments !== false
  const crlf = markdown.includes('\r\n')
  const normalized = markdown.replace(/\r\n?/g, '\n')

  const { map, attached, mappings } = cleanAnchors ? headingAnchors(normalized) : { map: new Map(), attached: new Set(), mappings: [] }
  const localRefs = new Set(cleanAnchors ? linkTargets(normalized).filter((t) => !t.path).map((t) => t.id) : [])
  const removable = (id: string): boolean => {
    const key = id.trim().toLowerCase()
    return attached.has(key) || (!localRefs.has(key) && !options.externalRefs?.has(key))
  }

  const lines = normalized.split('\n')
  const out: string[] = []
  let fence: string | null = null
  let anchorsRemoved = 0
  let commentsRemoved = 0
  let linksUpdated = 0

  /** Drops a whole line: no doubled blank lines, no paragraphs merged. */
  const dropLine = (i: number): number => {
    const next = lines[i + 1]
    if (blank(out.at(-1)) && out.length > 0 && blank(next) && next !== undefined) return i + 1
    if (out.length === 0 && blank(next) && next !== undefined) return i + 1
    if (!blank(out.at(-1)) && !blank(next) && !BLOCK_START.test(next!)) out.push('')
    return i
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const fenceMatch = FENCE.exec(line)
    if (fence) {
      out.push(line)
      if (fenceMatch && fenceMatch[1][0] === fence[0] && fenceMatch[1].length >= fence.length) fence = null
      continue
    }
    if (fenceMatch) {
      fence = fenceMatch[1]
      out.push(line)
      continue
    }

    // Multi-line comment `<!-- …` … `-->`.
    if (/^[ \t]*<!--/.test(line) && !line.includes('-->')) {
      let end = i + 1
      while (end < lines.length && !lines[end].includes('-->')) end++
      if (end >= lines.length || !cleanComments) {
        // Unclosed comments hide the rest of the page; leave them as written.
        const stop = end >= lines.length ? lines.length - 1 : end
        out.push(...lines.slice(i, stop + 1))
        i = stop
        continue
      }
      commentsRemoved++
      const tail = lines[end].slice(lines[end].indexOf('-->') + 3).trim()
      if (tail) {
        out.push(tail)
        i = end
      } else {
        i = dropLine(end)
      }
      continue
    }

    // Standalone `<a id="…"></a>` line.
    if (cleanAnchors && HTML_ANCHOR_LINE.test(line)) {
      const ids = extractAnchorIds(line)
      if (ids.every(removable)) {
        anchorsRemoved += ids.length
        i = dropLine(i)
        continue
      }
    }

    // Standalone `<!-- … -->` line.
    if (cleanComments && HTML_COMMENT_LINE.test(line)) {
      commentsRemoved += line.match(/<!--[\s\S]*?-->/g)?.length ?? 1
      i = dropLine(i)
      continue
    }

    const { masked, restore } = maskInlineCode(line)
    let updated = masked
    if (cleanAnchors) {
      const result = stripInline(updated, ANCHOR_WITH_SPACE, (groups) => removable(groups[2]))
      updated = result.line
      anchorsRemoved += result.removed
    }
    if (cleanComments && updated.includes('<!--')) {
      const result = stripInline(updated, COMMENT_WITH_SPACE, () => true)
      updated = result.line
      commentsRemoved += result.removed
    }
    if (cleanAnchors) {
      updated = rewriteFragments(updated, (path, fragment) => {
        const target = path ? options.linkedMap?.(path) : map
        const replacement = target?.get(idKey(fragment))
        if (!replacement || replacement === fragment) return null
        linksUpdated++
        return replacement
      })
    }
    out.push(restore(updated))
  }

  const joined = out.join(crlf ? '\r\n' : '\n')
  const changed = joined !== markdown
  return { text: changed ? joined : markdown, changed, anchorsRemoved, commentsRemoved, linksUpdated, mappings }
}

/** What cleaning would remove, so the count always matches the result. */
export function countMarkdownMarks(markdown: string): { anchors: number; comments: number; total: number } {
  const { anchorsRemoved: anchors, commentsRemoved: comments } = cleanMarkdownAnchors(markdown)
  return { anchors, comments, total: anchors + comments }
}

export function countMarkdownAnchors(markdown: string): number {
  return countMarkdownMarks(markdown).anchors
}

export interface BatchFile {
  path: string
  text: string
}

/**
 * Plans a folder-wide clean: links between the files follow their renamed
 * anchors, and anchors other files still need are kept. Returns only the
 * files that change. `resolve` turns a link path into the target's path.
 */
export function planBatchClean(
  files: BatchFile[],
  resolve: (fromFile: string, linkPath: string) => string | null,
  options: Pick<AnchorCleanOptions, 'anchors' | 'comments'> = {}
): { path: string; result: AnchorCleanResult }[] {
  const key = (path: string) => path.replace(/\\/g, '/').toLowerCase()
  const maps = new Map<string, Map<string, string>>()
  const refs = new Map<string, Set<string>>()
  for (const file of files) {
    const text = file.text.replace(/\r\n?/g, '\n')
    maps.set(key(file.path), headingAnchors(text).map)
    for (const target of linkTargets(text)) {
      if (!target.path) continue
      const resolved = resolve(file.path, decodeFragment(target.path))
      if (!resolved) continue
      const set = refs.get(key(resolved)) ?? new Set<string>()
      set.add(target.id)
      refs.set(key(resolved), set)
    }
  }
  const plan: { path: string; result: AnchorCleanResult }[] = []
  for (const file of files) {
    const result = cleanMarkdownAnchors(file.text, {
      ...options,
      externalRefs: refs.get(key(file.path)),
      linkedMap: (linkPath) => {
        const resolved = resolve(file.path, decodeFragment(linkPath))
        return resolved ? maps.get(key(resolved)) : undefined
      }
    })
    if (result.changed) plan.push({ path: file.path, result })
  }
  return plan
}
