import { describe, expect, it } from 'vitest'
import { COLUMN_MAX, COLUMN_MIN, stepColumn } from './column-width'

describe('stepColumn', () => {
  it('narrows from what is visible when the setting is wider than the window', () => {
    // 1280 set, but only 920 px fit: one step must visibly narrow the text.
    expect(stepColumn(1280, 920, -1)).toEqual({ width: 840, changed: true })
  })

  it('narrows from the setting when the column is narrower than the window', () => {
    expect(stepColumn(900, 1400, -1)).toEqual({ width: 820, changed: true })
  })

  it('widens until the column fills the window, then reports it is full', () => {
    expect(stepColumn(840, 920, 1)).toEqual({ width: 920, changed: true })
    expect(stepColumn(920, 920, 1)).toEqual({ width: 920, changed: false })
    expect(stepColumn(1280, 920, 1)).toEqual({ width: 1280, changed: false })
  })

  it('stays within the range the settings slider offers', () => {
    expect(stepColumn(COLUMN_MIN, 1400, -1)).toEqual({ width: COLUMN_MIN, changed: false })
    expect(stepColumn(640, 1400, -1).width).toBe(COLUMN_MIN)
    expect(stepColumn(COLUMN_MAX, 3000, 1)).toEqual({ width: COLUMN_MAX, changed: false })
  })
})
