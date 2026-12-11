/** Path helpers for the renderer, which has no access to node:path. */

export function isWindowsPath(path: string): boolean {
  return /^[a-zA-Z]:[\\/]/.test(path) || path.startsWith('\\\\')
}

function separatorOf(path: string): '\\' | '/' {
  return isWindowsPath(path) || (path.includes('\\') && !path.includes('/')) ? '\\' : '/'
}

export function basename(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, '')
  const index = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'))
  return index === -1 ? trimmed : trimmed.slice(index + 1)
}

export function dirname(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, '')
  const index = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'))
  if (index === -1) return ''
  const dir = trimmed.slice(0, index)
  // Keep drive and POSIX roots intact: "C:\" and "/".
  if (/^[a-zA-Z]:$/.test(dir)) return dir + trimmed[index]
  return dir || trimmed[index]
}

export function joinPath(dir: string, name: string): string {
  const sep = separatorOf(dir)
  return dir.endsWith('/') || dir.endsWith('\\') ? dir + name : dir + sep + name
}

export function extname(path: string): string {
  const name = basename(path)
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot).toLowerCase() : ''
}

function comparable(path: string): string {
  let normalized = path.replace(/\\/g, '/')
  if (normalized.length > 1) normalized = normalized.replace(/\/+$/, '')
  if (/^[a-zA-Z]:$/.test(normalized)) normalized += '/'
  return isWindowsPath(path) ? normalized.toLowerCase() : normalized
}

/** Path equality that is case-insensitive for Windows paths. */
export function samePath(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false
  return comparable(a) === comparable(b)
}

/** True when `path` equals `parent` or lies below it. */
export function isInside(path: string, parent: string): boolean {
  const p = comparable(path)
  const root = comparable(parent)
  if (p === root) return true
  return p.startsWith(root.endsWith('/') ? root : root + '/')
}

/** Rebases `path` from `oldParent` onto `newParent` when it lies inside it. */
export function rebase(path: string, oldParent: string, newParent: string): string | null {
  if (!isInside(path, oldParent)) return null
  const rest = path.slice(oldParent.replace(/[\\/]+$/, '').length)
  return newParent.replace(/[\\/]+$/, '') + rest
}

export function relativeTo(root: string, path: string): string {
  if (!isInside(path, root)) return path
  return path.slice(root.replace(/[\\/]+$/, '').length).replace(/^[\\/]+/, '')
}

/**
 * Resolves a relative link target such as `../notes/a.md#intro` against a
 * folder. Returns null for URLs with a scheme other than file paths.
 */
export function resolveLinkPath(baseDir: string, target: string): string | null {
  let clean = target.trim().replace(/^<|>$/g, '')
  const hash = clean.indexOf('#')
  if (hash !== -1) clean = clean.slice(0, hash)
  if (!clean) return null
  try {
    clean = decodeURIComponent(clean)
  } catch {
    // Keep the raw target if it is not valid URI encoding.
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(clean) && !/^[a-zA-Z]:[\\/]/.test(clean)) return null
  const absolute = isWindowsPath(clean) || clean.startsWith('/')
  const sep = separatorOf(absolute ? clean : baseDir)
  const start = absolute ? clean : baseDir.replace(/[\\/]+$/, '') + '/' + clean
  const parts = start.split(/[\\/]+/)
  const out: string[] = []
  for (const part of parts) {
    if (part === '.' || (part === '' && out.length > 0)) continue
    if (part === '..') {
      if (out.length > 1) out.pop()
      continue
    }
    out.push(part)
  }
  const joined = out.join(sep)
  // UNC paths (\\server\share) keep both leading separators.
  if (start.startsWith('\\\\')) return '\\' + joined
  return start.startsWith('/') && !joined.startsWith('/') ? '/' + joined : joined
}

/**
 * Relative path from folder `fromDir` to `to`, with `/` separators, or null
 * when they share no root (another drive).
 */
export function relativePath(fromDir: string, to: string): string | null {
  const split = (path: string) => path.replace(/\\/g, '/').split('/').filter(Boolean)
  const from = split(fromDir)
  const target = split(to)
  const fold = isWindowsPath(fromDir) || isWindowsPath(to)
  const same = (a: string, b: string) => (fold ? a.toLowerCase() === b.toLowerCase() : a === b)
  let common = 0
  while (common < from.length && common < target.length && same(from[common], target[common])) common++
  if (common === 0) return null
  const up = from.slice(common).map(() => '..')
  return [...up, ...target.slice(common)].join('/') || '.'
}

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp', '.avif', '.ico'])

export function isImagePath(path: string): boolean {
  return IMAGE_EXTENSIONS.has(extname(path))
}

/**
 * Markdown link to `target` as written in a document in `fromDir`
 * (absolute when there is no such folder or no common root). Images become
 * `![…](…)`; destinations with spaces or brackets use the `<…>` form.
 */
export function markdownLink(fromDir: string | null, target: string): string {
  let href = (fromDir && relativePath(fromDir, target)) || target.replace(/\\/g, '/')
  href = href.replace(/[%#]/g, (char) => encodeURIComponent(char))
  if (/[\s()<>]/.test(href)) href = `<${href}>`
  const name = basename(target)
  const ext = extname(target)
  const stem = ext ? name.slice(0, -ext.length) : name
  if (IMAGE_EXTENSIONS.has(ext)) return `![${stem}](${href})`
  return `[${MARKDOWN_EXTENSIONS.has(ext) ? stem : name}](${href})`
}

const MARKDOWN_EXTENSIONS = new Set(['.md', '.markdown', '.mdx', '.mdown', '.mkd'])

/** Untitled documents (no path) are Markdown. */
export function isMarkdownPath(path: string | null): boolean {
  return path === null || MARKDOWN_EXTENSIONS.has(extname(path))
}
