import { beforeEach, describe, expect, it } from 'vitest'
import {
  clearRecentPages,
  MAX_PDF_POSITIONS,
  MAX_RECENT_PAGES,
  pdfPosition,
  recentPages,
  rememberPage,
  rememberPdfPosition,
  toWebUrl
} from './web'

// A tiny localStorage for the node test environment.
beforeEach(() => {
  const store = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key)
  }
})

describe('toWebUrl', () => {
  it('keeps full web addresses', () => {
    expect(toWebUrl('https://example.com/a?b=1', 'google')).toBe('https://example.com/a?b=1')
    expect(toWebUrl('http://localhost:8080/', 'google')).toBe('http://localhost:8080/')
  })

  it('opens bare addresses over https', () => {
    expect(toWebUrl('example.com', 'google')).toBe('https://example.com/')
    expect(toWebUrl('docs.python.org/3/library', 'google')).toBe('https://docs.python.org/3/library')
    expect(toWebUrl('localhost:3000', 'google')).toBe('https://localhost:3000/')
  })

  it('opens the URL of a Markdown link or <autolink>', () => {
    expect(toWebUrl('[文档](https://example.com/docs)', 'google')).toBe('https://example.com/docs')
    expect(toWebUrl('<https://example.com>', 'google')).toBe('https://example.com/')
  })

  it('searches everything else with the chosen engine', () => {
    expect(toWebUrl('知识库 检索', 'duckduckgo')).toBe(`https://duckduckgo.com/?q=${encodeURIComponent('知识库 检索')}`)
    expect(toWebUrl('rust borrow checker', 'bing')).toBe('https://www.bing.com/search?q=rust%20borrow%20checker')
    expect(toWebUrl('version 1.2', 'baidu')).toBe('https://www.baidu.com/s?wd=version%201.2')
    expect(toWebUrl('file:///C:/secret.txt', 'google')).toMatch(/^https:\/\/www\.google\.com\/search\?q=/)
    expect(toWebUrl('javascript:alert(1)', 'google')).toMatch(/^https:\/\/www\.google\.com\/search\?q=/)
  })
})

describe('recent pages', () => {
  it('keeps the newest 20 web pages, without duplicates', () => {
    for (let i = 0; i < 25; i++) rememberPage(`https://example.com/${i}`, `Page ${i}`)
    rememberPage('https://example.com/3', 'Again')
    rememberPage('file:///C:/x', 'ignored')
    const list = recentPages()
    expect(list).toHaveLength(MAX_RECENT_PAGES)
    expect(list[0]).toEqual({ url: 'https://example.com/3', title: 'Again' })
    expect(list.filter((p) => p.url === 'https://example.com/3')).toHaveLength(1)
    clearRecentPages()
    expect(recentPages()).toEqual([])
  })

  it('survives damaged storage', () => {
    localStorage.setItem('xxpang.web.recent', '{not json')
    expect(recentPages()).toEqual([])
  })
})

describe('PDF positions', () => {
  it('remembers page and zoom per file (case-insensitive) for the last 200 PDFs', () => {
    rememberPdfPosition('C:\\Docs\\Paper.pdf', { page: 7, scale: '1.5' })
    expect(pdfPosition('c:\\docs\\paper.pdf')).toEqual({ page: 7, scale: '1.5' })
    for (let i = 0; i < MAX_PDF_POSITIONS + 5; i++) rememberPdfPosition(`C:\\p${i}.pdf`, { page: 1, scale: 'page-width' })
    expect(pdfPosition('C:\\Docs\\Paper.pdf')).toBeNull()
    expect(pdfPosition(`C:\\p${MAX_PDF_POSITIONS + 4}.pdf`)).toEqual({ page: 1, scale: 'page-width' })
  })
})
