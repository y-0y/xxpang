import { describe, expect, it } from 'vitest'
import { captureRect, withDpi } from './capture'

describe('captureRect', () => {
  it('rounds outward to whole pixels and clamps at the window origin', () => {
    expect(captureRect({ x: 10.6, y: -3, width: 40.2, height: 20 })).toEqual({ x: 10, y: 0, width: 41, height: 20 })
  })

  it('rejects empty, huge or malformed rectangles', () => {
    expect(() => captureRect({ x: 0, y: 0, width: 0, height: 10 })).toThrow()
    expect(() => captureRect({ x: 0, y: 0, width: 20000, height: 10 })).toThrow()
    expect(() => captureRect({ x: 'a', y: 0, width: 5, height: 5 })).toThrow()
    expect(() => captureRect(null)).toThrow()
  })
})

describe('withDpi', () => {
  // 1×1 PNG.
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

  it('adds a pHYs chunk right after IHDR with the requested resolution', () => {
    const out = withDpi(PNG, 288)
    expect(out.toString('latin1', 37, 41)).toBe('pHYs')
    expect(out.readUInt32BE(41)).toBe(Math.round(288 / 0.0254))
    expect(out.length).toBe(PNG.length + 21)
  })

  it('replaces an existing pHYs chunk instead of adding a second one', () => {
    const twice = withDpi(withDpi(PNG, 96), 288)
    expect(twice.length).toBe(PNG.length + 21)
    expect(twice.readUInt32BE(41)).toBe(Math.round(288 / 0.0254))
  })

  it('leaves anything that is not a PNG alone', () => {
    const junk = Buffer.from('not a png at all, really not')
    expect(withDpi(junk, 288)).toBe(junk)
  })
})
