/**
 * Web view plugin helpers: turning typed text into a URL or a search, and
 * the list of recently opened pages (kept in this browser profile only).
 */
import type { SearchEngine } from '../../../shared/settings'

export const SEARCH_ENGINE_LABEL: Record<SearchEngine, string> = {
  duckduckgo: 'DuckDuckGo',
  google: 'Google',
  bing: 'Bing',
  baidu: '百度'
}

const SEARCH_URL: Record<SearchEngine, string> = {
  duckduckgo: 'https://duckduckgo.com/?q=',
  google: 'https://www.google.com/search?q=',
  bing: 'https://www.bing.com/search?q=',
  baidu: 'https://www.baidu.com/s?wd='
}

/** host.tld, host.tld/path, localhost:3000, 192.168.1.2 */
const BARE_HOST = /^(?:localhost|(?:[\w-]+\.)+[a-z¡-￿][\w¡-￿-]*|\d{1,3}(?:\.\d{1,3}){3})(?::\d{1,5})?(?:[/?#]\S*)?$/i

/**
 * A URL for what the user typed or selected: web addresses open (always over
 * https unless written with http://), anything else becomes a search.
 */
export function toWebUrl(input: string, engine: SearchEngine): string {
  const text = input.trim()
  const markdownLink = /^\[[^\]]*\]\((\S+?)(?:\s+"[^"]*")?\)$/.exec(text)
  const candidate = markdownLink ? markdownLink[1] : text.replace(/^<(.+)>$/, '$1')
  if (/^https?:\/\/\S+$/i.test(candidate)) {
    try {
      return new URL(candidate).href
    } catch {
      // Fall through to search.
    }
  }
  if (!/\s/.test(candidate) && BARE_HOST.test(candidate)) {
    try {
      return new URL(`https://${candidate}`).href
    } catch {
      // Fall through to search.
    }
  }
  return SEARCH_URL[engine] + encodeURIComponent(text)
}

export function isWebUrl(text: string): boolean {
  return /^https?:\/\//i.test(text.trim())
}

const RECENT_KEY = 'xxpang.web.recent'
export const MAX_RECENT_PAGES = 20

export interface RecentPage {
  url: string
  title: string
}

export function recentPages(): RecentPage[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]')
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((p): p is RecentPage => !!p && typeof p.url === 'string' && isWebUrl(p.url))
      .map((p) => ({ url: p.url, title: typeof p.title === 'string' ? p.title : '' }))
      .slice(0, MAX_RECENT_PAGES)
  } catch {
    return []
  }
}

export function rememberPage(url: string, title = ''): void {
  if (!isWebUrl(url)) return
  const list = [{ url, title }, ...recentPages().filter((p) => p.url !== url)].slice(0, MAX_RECENT_PAGES)
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(list))
  } catch {
    // Storage may be unavailable; the list is a convenience.
  }
}

export function clearRecentPages(): void {
  try {
    localStorage.removeItem(RECENT_KEY)
  } catch {
    // Nothing to clear.
  }
}

/** Where each PDF was left: page and zoom, for the last 200 PDFs. */
const PDF_KEY = 'xxpang.pdf.positions'
export const MAX_PDF_POSITIONS = 200

export interface PdfPosition {
  page: number
  /** pdf.js scale value: 'page-width', 'page-fit', 'auto' or a number as text. */
  scale: string
}

function readPositions(): [string, PdfPosition][] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(PDF_KEY) ?? '[]')
    return Array.isArray(parsed) ? (parsed as [string, PdfPosition][]) : []
  } catch {
    return []
  }
}

export function pdfPosition(path: string): PdfPosition | null {
  const key = path.toLowerCase()
  const hit = readPositions().find(([p]) => p === key)?.[1]
  return hit && Number.isInteger(hit.page) && typeof hit.scale === 'string' ? hit : null
}

export function rememberPdfPosition(path: string, position: PdfPosition): void {
  const key = path.toLowerCase()
  const list: [string, PdfPosition][] = [[key, position], ...readPositions().filter(([p]) => p !== key)]
  try {
    localStorage.setItem(PDF_KEY, JSON.stringify(list.slice(0, MAX_PDF_POSITIONS)))
  } catch {
    // A convenience only.
  }
}

export function clearPdfPositions(): void {
  try {
    localStorage.removeItem(PDF_KEY)
  } catch {
    // Nothing to clear.
  }
}
