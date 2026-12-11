import { describe, expect, it } from 'vitest'
import { COLUMN_CAP, COLUMN_MIN, clampWidth, columnContentWidth, fitColumns } from './column-fit'

describe('fitColumns', () => {
  it('uses each column’s natural width when everything fits', () => {
    expect(fitColumns([100, 200, 80], 1000)).toEqual([100, 200, 80])
  })

  it('never goes below the minimum', () => {
    expect(fitColumns([10, 20], 1000)).toEqual([COLUMN_MIN, COLUMN_MIN])
  })

  it('caps long columns when the window is too narrow for them', () => {
    expect(fitColumns([100, 2000], 400)).toEqual([100, COLUMN_CAP])
  })

  it('gives spare room to the columns that would be cut off, up to what they need', () => {
    // The case in the screenshot: a long Subject column next to empty space.
    const widths = fitColumns([300, 180, 1400], 1600)
    expect(widths.slice(0, 2)).toEqual([300, 180])
    expect(widths[2]).toBe(1600 - 300 - 180)
  })

  it('shares spare room between several long columns in proportion to what each lacks', () => {
    const [a, b] = fitColumns([1000, 600], 1000)
    // Both start at the cap (360 + 360 = 720), 280 px are left to share.
    expect(a + b).toBe(1000)
    expect(a).toBeGreaterThan(b)
    expect(b).toBeGreaterThanOrEqual(COLUMN_CAP)
  })

  it('leaves the rest empty once every column has what it needs', () => {
    expect(fitColumns([500, 100], 3000)).toEqual([500, 100])
  })
})

describe('clampWidth', () => {
  it('keeps dragged widths between the minimum and a sane maximum', () => {
    expect(clampWidth(5)).toBe(COLUMN_MIN)
    expect(clampWidth(240.6)).toBe(241)
    expect(clampWidth(99999)).toBe(4096)
  })
})

describe('columnContentWidth', () => {
  it('allows a distant row and each line of a multiline cell to determine the width', () => {
    const rows = [...Array.from({ length: 600 }, () => ['short', 'x']), ['later', 'first\n' + '长'.repeat(60)]]
    expect(columnContentWidth(rows, 1, 30, (line) => line.length * 10)).toBe(622)
  })
})
