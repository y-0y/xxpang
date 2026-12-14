import { describe, expect, it } from 'vitest'
import { hiddenTabCount, pageScroll, stripEdges, wheelTarget } from './tab-strip'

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

describe('wheelTarget', () => {
  const wheel = { deltaX: 0, deltaY: 2, deltaMode: 0, ctrlKey: false, metaKey: false, shiftKey: false }
  it('normalises pixel, line and page wheels', () => {
    expect(wheelTarget(100, 200, 1000, wheel)).toBe(102)
    expect(wheelTarget(100, 200, 1000, { ...wheel, deltaMode: 1 })).toBe(132)
    expect(wheelTarget(100, 200, 1000, { ...wheel, deltaMode: 2 })).toBe(500)
  })
  it('respects native horizontal scroll, keyboard modifiers and strip boundaries', () => {
    for (const fields of [{ deltaX: 10 }, { shiftKey: true }, { ctrlKey: true }, { metaKey: true }])
      expect(wheelTarget(100, 200, 500, { ...wheel, ...fields })).toBeNull()
    expect(wheelTarget(0, 100, 100, wheel)).toBeNull()
    expect(wheelTarget(300, 200, 500, wheel)).toBeNull()
    expect(wheelTarget(0, 200, 500, { ...wheel, deltaY: -1 })).toBeNull()
    expect(wheelTarget(299, 200, 500, wheel)).toBe(300)
  })
})

describe('hiddenTabCount', () => {
  it('matches clipped/oversized tabs and fractional boundaries without scanning the strip', () => {
    const rect = (i: number) => ({ left: i * 95, right: (i + 1) * 95 - 3 })
    for (const n of [0, 1, 17, 1000]) for (const width of [35, 95, 356]) for (const left of [0, 2.5, 94.5, 377]) {
      const items = Array.from({ length: n }, (_, i) => rect(i))
      const expected = items.filter(r => r.left < left - 1 || r.right > left + width + 1).length
      let reads = 0
      expect(hiddenTabCount(n, left, left + width, i => { reads++; return items[i] })).toBe(expected)
      expect(reads).toBeLessThanOrEqual(2 * Math.ceil(Math.log2(n + 1)))
    }
  })
})
