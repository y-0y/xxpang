/**
 * HTML viewer plugin, main-process side. Each opened page gets its own
 * `xxpang-html://<token>/…` origin that serves the file and, read-only, the
 * files beside it (relative images, styles, scripts). Nothing outside that
 * folder can be read, and every response carries a policy that forbids
 * network access, so a page's scripts run only inside its sandboxed tab.
 */
import { randomBytes } from 'node:crypto'
import { promises as fs } from 'node:fs'
import { basename, dirname, extname, isAbsolute, join, relative, sep } from 'node:path'
import { FsError } from './fs-service'

export const HTML_SCHEME = 'xxpang-html'
const MAX_FILE_BYTES = 64 * 1024 * 1024
const MAX_SESSIONS = 200

/** Local resources only; no connections, frames, forms or plugins. */
export const HTML_POLICY = [
  "default-src 'none'",
  `script-src 'unsafe-inline' 'unsafe-eval' ${HTML_SCHEME}:`,
  `style-src 'unsafe-inline' ${HTML_SCHEME}: data:`,
  `img-src ${HTML_SCHEME}: data: blob:`,
  `font-src ${HTML_SCHEME}: data:`,
  `media-src ${HTML_SCHEME}: data: blob:`,
  "connect-src 'none'",
  "frame-src 'none'",
  "object-src 'none'",
  "form-action 'none'",
  "base-uri 'none'"
].join('; ')

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.txt': 'text/plain; charset=utf-8'
}

/**
 * Added to every page served.
 * - Clicks on web links are handed to the app (web view tab or browser)
 *   instead of navigating the sandboxed frame, which may not load anything
 *   from the network.
 * - Ctrl+wheel and Ctrl+= / - / 0 ask the app to zoom (the app never sees
 *   events inside the sandboxed frame). Pages that handle Ctrl+wheel
 *   themselves (defaultPrevented) keep it.
 *
 * The page itself is never zoomed: the app scales the frame, like browser
 * zoom, so the page just gets a smaller or larger viewport and a resize
 * event. (Zooming the page's root with CSS `zoom` broke every page that
 * places things from getBoundingClientRect: diagrams, connectors, popovers.)
 * After a zoom the app says where the pointer was; once the frame has
 * resized, the page scrolls so the content under the pointer stays put.
 */
/**
 * Cold-start guard. The sandboxed page runs in its own process, and on the
 * first open Chromium can run the page's scripts before that process knows
 * the frame's size: innerWidth/innerHeight are 0 and nothing has a layout
 * (measured: still 0 at the load event, real size ~240 ms later). Pages that
 * measure themselves while loading (diagrams, connector lines) then lay out
 * from zeros and stay broken. So if this script, which runs before any of
 * the page's own, finds no viewport, it hides the page, waits for the size
 * and reloads once; the `xxpang-sized` flag prevents a second reload.
 */
export const SIZE_GUARD =
  'if(!innerWidth&&!innerHeight&&!/[?&]xxpang-sized=1/.test(location.search)){' +
  'document.documentElement.style.visibility="hidden";let done=false;' +
  'const go=()=>{if(done)return;done=true;const u=new URL(location.href);u.searchParams.set("xxpang-sized","1");location.replace(u.href)};' +
  'addEventListener("resize",()=>{if(innerWidth||innerHeight)go()});setTimeout(go,1500)}'

export const LINK_SHIM =
  '<script>(()=>{' + SIZE_GUARD + 'document.addEventListener("click",(e)=>{const a=e.target&&e.target.closest&&e.target.closest("a[href]");' +
  'if(!a)return;let u;try{u=new URL(a.getAttribute("href"),location.href)}catch{return}' +
  'if(/^(https?|mailto):$/.test(u.protocol)){e.preventDefault();parent.postMessage({xxpangOpenLink:u.href},"*")}},true);' +
  'const ask=(m)=>parent.postMessage({xxpangZoom:m},"*");' +
  'addEventListener("wheel",(e)=>{if(!(e.ctrlKey||e.metaKey)||e.defaultPrevented)return;e.preventDefault();' +
  'ask({wheel:e.deltaMode===1?e.deltaY*33:e.deltaY,x:e.clientX,y:e.clientY})},{passive:false});' +
  'addEventListener("keydown",(e)=>{if(!(e.ctrlKey||e.metaKey)||e.altKey||e.defaultPrevented)return;' +
  'const s=e.key==="="||e.key==="+"?"in":e.key==="-"?"out":e.key==="0"?"reset":null;if(!s)return;e.preventDefault();ask({step:s})});' +
  'let pin=null;const keep=()=>{if(!pin)return;const p=pin;pin=null;const s=document.scrollingElement||document.documentElement,k=p.from/p.to;' +
  's.scrollLeft=p.sx+p.x-p.x*k;s.scrollTop=p.sy+p.y-p.y*k};' +
  'addEventListener("resize",keep);' +
  'addEventListener("message",(e)=>{const d=e.source===parent&&e.data&&e.data.xxpangZoomed;if(!d||typeof d.from!=="number"||typeof d.to!=="number"||!(d.to>0))return;' +
  'const s=document.scrollingElement||document.documentElement;' +
  'pin={from:d.from,to:d.to,x:typeof d.x==="number"?d.x:innerWidth/2,y:typeof d.y==="number"?d.y:innerHeight/2,sx:s.scrollLeft,sy:s.scrollTop};' +
  'setTimeout(keep,400)})})()</script>'

/** The page with LINK_SHIM inserted as early as possible. */
export function withLinkShim(html: string): string {
  // `<head>` itself, not `<header>`.
  const head = /<head(?:\s[^>]*)?>/i.exec(html)
  if (head) return html.slice(0, head.index + head[0].length) + LINK_SHIM + html.slice(head.index + head[0].length)
  const doctype = /^\s*<!doctype[^>]*>/i.exec(html)
  return doctype ? doctype[0] + LINK_SHIM + html.slice(doctype[0].length) : LINK_SHIM + html
}

export function isHtmlPath(path: string): boolean {
  return /\.html?$/i.test(path)
}

/** The page's <title>, for the tab, read from the first 64 KB. */
export function htmlTitle(text: string): string | null {
  const match = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(text.slice(0, 65536))
  const title = match?.[1]
    .replace(/<[^>]*>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
  return title || null
}

/** True when `child` is `root` or inside it (both real, absolute paths). */
export function isWithin(root: string, child: string): boolean {
  const rel = relative(root, child)
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel) && rel.split(sep)[0] !== '..')
}

export class HtmlViewer {
  /** token -> real folder of the opened page. */
  private readonly roots = new Map<string, string>()

  /** Registers an HTML file; returns the URL its tab loads, and its title. */
  async open(path: string) {
    if (!isHtmlPath(path)) throw new FsError('EINVAL', 'Not an HTML file.')
    const real = await fs.realpath(path)
    const stat = await fs.stat(real)
    if (!stat.isFile()) throw new FsError('EISDIR', 'Not a file.')
    if (stat.size > MAX_FILE_BYTES) throw new FsError('E2BIG', 'HTML 文件太大（超过 64 MB）。')
    // The frame reads the actual page. Reading tens of MB again just to find
    // <title> stalls opening large local reports for no benefit.
    const file = await fs.open(real, 'r')
    let head: string
    try {
      const prefix = Buffer.alloc(Math.min(stat.size, 65536))
      const { bytesRead } = await file.read(prefix, 0, prefix.length, 0)
      head = prefix.toString('utf8', 0, bytesRead)
    } finally { await file.close() }
    const token = randomBytes(12).toString('hex')
    this.roots.set(token, dirname(real))
    while (this.roots.size > MAX_SESSIONS) this.roots.delete(this.roots.keys().next().value!)
    return { url: `${HTML_SCHEME}://${token}/${encodeURIComponent(basename(real))}`, title: htmlTitle(head), mtimeMs: stat.mtimeMs, size: stat.size }
  }

  /** Serves one request, or a 403/404. Only files inside the page's folder. */
  async serve(url: string): Promise<Response> {
    const headers = (type: string) => ({
      'content-type': type,
      'content-security-policy': HTML_POLICY,
      'x-content-type-options': 'nosniff',
      'cache-control': 'no-store'
    })
    let parsed: URL
    try {
      parsed = new URL(url)
    } catch {
      return new Response('Bad request', { status: 400 })
    }
    const root = this.roots.get(parsed.host)
    if (!root) return new Response('Not found', { status: 404 })
    let rel: string
    try {
      rel = decodeURIComponent(parsed.pathname).replace(/^\/+/, '')
    } catch {
      return new Response('Bad request', { status: 400 })
    }
    if (!rel || rel.includes('\0')) return new Response('Not found', { status: 404 })
    const candidate = join(root, rel)
    try {
      // Resolve links too: a symlink must not lead out of the folder.
      const real = await fs.realpath(candidate)
      const realRoot = await fs.realpath(root)
      if (!isWithin(realRoot, real)) return new Response('Forbidden', { status: 403 })
      const stat = await fs.stat(real)
      if (!stat.isFile() || stat.size > MAX_FILE_BYTES) return new Response('Not found', { status: 404 })
      const body = await fs.readFile(real)
      const type = TYPES[extname(real).toLowerCase()] ?? 'application/octet-stream'
      if (type.startsWith('text/html')) {
        return new Response(withLinkShim(body.toString('utf8')), { status: 200, headers: headers(type) })
      }
      return new Response(body, { status: 200, headers: headers(type) })
    } catch {
      return new Response('Not found', { status: 404, headers: headers('text/plain; charset=utf-8') })
    }
  }
}

/** The app's single viewer registry (protocol handler and IPC share it). */
export const htmlViewer = new HtmlViewer()
