import { describe, expect, it } from 'vitest'
import { isObliqueAngle, parseCssRotationDeg } from './pdf-selection'

describe('pdf-selection watermark angle detection', () => {
  it('parses CSS degree, radian and turn values', () => {
    expect(parseCssRotationDeg('-35deg')).toBe(-35)
    expect(parseCssRotationDeg('rotate(45deg)')).toBe(45)
    expect(parseCssRotationDeg('0deg')).toBe(0)
    expect(parseCssRotationDeg('0.25turn')).toBe(90)
    expect(parseCssRotationDeg('')).toBeNull()
  })

  it('flags diagonal watermarks while keeping horizontal and vertical text selectable', () => {
    expect(isObliqueAngle(0)).toBe(false)
    expect(isObliqueAngle(90)).toBe(false)
    expect(isObliqueAngle(-90)).toBe(false)
    expect(isObliqueAngle(180)).toBe(false)
    expect(isObliqueAngle(270)).toBe(false)
    expect(isObliqueAngle(2)).toBe(false)
    expect(isObliqueAngle(88)).toBe(false)

    expect(isObliqueAngle(-35)).toBe(true)
    expect(isObliqueAngle(-45)).toBe(true)
    expect(isObliqueAngle(30)).toBe(true)
    expect(isObliqueAngle(135)).toBe(true)
  })
})
