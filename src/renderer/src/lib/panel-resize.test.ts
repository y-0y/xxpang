import { describe, expect, it } from 'vitest'
import { dragWidth, keyWidth } from './panel-resize'

const limits = { min: 180, max: 520 }

describe('panel resize', () => {
  it('widens a left-docked panel (sidebar) when its right edge moves right', () => {
    expect(dragWidth(260, 40, 'right', limits)).toBe(300)
    expect(dragWidth(260, -40, 'right', limits)).toBe(220)
  })

  it('widens a right-docked panel (outline) when its left edge moves left', () => {
    expect(dragWidth(240, -60, 'left', limits)).toBe(300)
    expect(dragWidth(240, 30, 'left', limits)).toBe(210)
  })

  it('clamps to the limits and rounds to whole pixels', () => {
    expect(dragWidth(260, 1000, 'right', limits)).toBe(520)
    expect(dragWidth(240, 1000, 'left', limits)).toBe(180)
    expect(dragWidth(240, -0.6, 'left', limits)).toBe(241)
  })

  it('moves the edge with the arrow keys, 10px or 40px with Shift', () => {
    expect(keyWidth(260, 'ArrowRight', false, 'right', limits)).toBe(270)
    expect(keyWidth(260, 'ArrowLeft', true, 'right', limits)).toBe(220)
    expect(keyWidth(240, 'ArrowLeft', false, 'left', limits)).toBe(250)
    expect(keyWidth(240, 'ArrowRight', true, 'left', limits)).toBe(200)
    expect(keyWidth(185, 'ArrowRight', true, 'left', limits)).toBe(180)
    expect(keyWidth(240, 'Enter', false, 'left', limits)).toBeNull()
  })
})
