import { describe, expect, it } from 'vitest'
import { pageScroll, stripEdges } from './tab-strip'

describe('stripEdges', () => {
  it('reports no overflow when every tab fits', () => {
    expect(stripEdges(0, 500, 500)).toEqual({ overflow: false, atStart: true, atEnd: true })
  })

  it('knows which side still hides tabs, ignoring sub-pixel rounding', () => {
    expect(stripEdges(0, 500, 1200)).toEqual({ overflow: true, atStart: true, atEnd: false })
    expect(stripEdges(300, 500, 1200)).toEqual({ overflow: true, atStart: false, atEnd: false })
    expect(stripEdges(699.5, 500, 1200)).toEqual({ overflow: true, atStart: false, atEnd: true })
    expect(stripEdges(0, 500, 500.6)).toEqual({ overflow: false, atStart: true, atEnd: true })
  })
})

describe('pageScroll', () => {
  it('moves most of a strip width, so one tab stays in sight for context', () => {
    expect(pageScroll(0, 500, 1200, 1)).toBe(400)
    expect(pageScroll(400, 500, 1200, -1)).toBe(0)
  })

  it('stops at both ends', () => {
    expect(pageScroll(600, 500, 1200, 1)).toBe(700)
    expect(pageScroll(100, 500, 1200, -1)).toBe(0)
  })
})
