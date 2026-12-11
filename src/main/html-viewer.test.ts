import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { HTML_POLICY, HtmlViewer, htmlTitle, isWithin, LINK_SHIM, SIZE_GUARD, withLinkShim } from './html-viewer'

describe('htmlTitle', () => {
  it('reads and unescapes the page title', () => {
    expect(htmlTitle('<html><head><title> 实验 &amp; 报告 </title></head>')).toBe('实验 & 报告')
    expect(htmlTitle('<title></title>')).toBeNull()
    expect(htmlTitle('<p>no title</p>')).toBeNull()
  })
})

describe('withLinkShim', () => {
  it('adds the link handler right after <head>, not <header>', () => {
    const page = withLinkShim('<!doctype html><html><head lang="x"><title>t</title></head><body><header>h</header></body>')
    expect(page.indexOf(LINK_SHIM)).toBe(page.indexOf('<head lang="x">') + '<head lang="x">'.length)
    expect(withLinkShim('<!doctype html><header>x</header>')).toBe(`<!doctype html>${LINK_SHIM}<header>x</header>`)
    expect(withLinkShim('<p>bare</p>')).toBe(`${LINK_SHIM}<p>bare</p>`)
  })
})

describe('isWithin', () => {
  it('accepts the folder and its children only', () => {
    const root = join('C:', 'notes', 'site')
    expect(isWithin(root, root)).toBe(true)
    expect(isWithin(root, join(root, 'img', 'a.png'))).toBe(true)
    expect(isWithin(root, join('C:', 'notes', 'other.png'))).toBe(false)
    expect(isWithin(root, join('C:', 'notes', 'site-evil', 'a.png'))).toBe(false)
  })
})

describe('HtmlViewer', () => {
  let dir: string
  let viewer: HtmlViewer

  beforeEach(async () => {
    dir = await fs.mkdtemp(join(tmpdir(), 'xxpang-html-'))
    await fs.mkdir(join(dir, 'site', 'img'), { recursive: true })
    await fs.writeFile(join(dir, 'site', 'report.html'), '<title>报告</title><img src="img/a.png">')
    await fs.writeFile(join(dir, 'site', 'img', 'a.png'), 'PNG')
    await fs.writeFile(join(dir, 'site', 'style.css'), 'body{}')
    await fs.writeFile(join(dir, 'secret.txt'), 'outside')
    viewer = new HtmlViewer()
  })

  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true })
  })

  it('opens a page on its own origin and reports its title', async () => {
    const page = await viewer.open(join(dir, 'site', 'report.html'))
    expect(page.url).toMatch(/^xxpang-html:\/\/[0-9a-f]{24}\/report\.html$/)
    expect(page.title).toBe('报告')
    const other = await viewer.open(join(dir, 'site', 'report.html'))
    expect(new URL(other.url).host).not.toBe(new URL(page.url).host)
  })

  it('serves the page and files beside it, always with the no-network policy', async () => {
    const { url } = await viewer.open(join(dir, 'site', 'report.html'))
    const origin = `xxpang-html://${new URL(url).host}`
    const html = await viewer.serve(url)
    expect(html.status).toBe(200)
    expect(html.headers.get('content-type')).toContain('text/html')
    expect(html.headers.get('content-security-policy')).toBe(HTML_POLICY)
    expect(HTML_POLICY).toContain("connect-src 'none'")
    const image = await viewer.serve(`${origin}/img/a.png`)
    expect(image.status).toBe(200)
    expect(image.headers.get('content-type')).toBe('image/png')
    expect((await viewer.serve(`${origin}/style.css`)).headers.get('content-type')).toContain('text/css')
  })

  it('never serves anything outside the page folder', async () => {
    const { url } = await viewer.open(join(dir, 'site', 'report.html'))
    const origin = `xxpang-html://${new URL(url).host}`
    for (const path of ['/../secret.txt', '/%2e%2e/secret.txt', '/..%2Fsecret.txt', '/img/../../secret.txt']) {
      const response = await viewer.serve(origin + path)
      expect(response.status, path).not.toBe(200)
    }
    expect((await viewer.serve('xxpang-html://unknowntoken/report.html')).status).toBe(404)
    expect((await viewer.serve(`${origin}/missing.png`)).status).toBe(404)
  })

  it('only opens .html files', async () => {
    await expect(viewer.open(join(dir, 'secret.txt'))).rejects.toMatchObject({ code: 'EINVAL' })
  })
})

describe('LINK_SHIM', () => {
  it('starts with the cold-start size guard, before anything else', () => {
    expect(LINK_SHIM.startsWith('<script>(()=>{' + SIZE_GUARD)).toBe(true)
  })

  it('size guard: reloads once, only without a viewport, never twice', () => {
    const run = (innerWidth: number, search: string) => {
      const listeners: Record<string, () => void> = {}
      const replaced: string[] = []
      const env = {
        innerWidth,
        innerHeight: innerWidth,
        location: { search, href: 'xxpang-html://t/a.html' + search, replace: (u: string) => replaced.push(u) },
        document: { documentElement: { style: { visibility: '' } } },
        addEventListener: (type: string, fn: () => void) => (listeners[type] = fn),
        setTimeout: () => 0,
        URL
      }
      // `with` gives the guard live globals, as in a page (innerWidth changes when the size arrives).
      new Function('env', `with (env) { ${SIZE_GUARD} }`)(env)
      return { env, listeners, replaced }
    }
    // Sized page: nothing happens.
    expect(run(976, '?v=1').replaced).toEqual([])
    // Cold start: hidden, then reloaded with the flag once the size arrives.
    const cold = run(0, '?v=1')
    expect(cold.env.document.documentElement.style.visibility).toBe('hidden')
    cold.env.innerWidth = 976
    cold.listeners.resize()
    cold.listeners.resize()
    expect(cold.replaced).toEqual(['xxpang-html://t/a.html?v=1&xxpang-sized=1'])
    // Already reloaded once: never again.
    expect(run(0, '?v=1&xxpang-sized=1').replaced).toEqual([])
  })
})
