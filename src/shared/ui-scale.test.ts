import { describe, expect, it } from 'vitest'
import { normalizeSettings } from './settings'
import { autoUiScale, effectiveUiScale } from './ui-scale'

describe('autoUiScale', () => {
  it('keeps laptops and 1080p monitors at 100%', () => {
    // 15.6" 2560x1600 at 150% Windows scaling, and 1920x1080 at 100%.
    expect(autoUiScale({ width: 1707, height: 1067 })).toBe(1)
    expect(autoUiScale({ width: 1920, height: 1080 })).toBe(1)
    expect(autoUiScale({ width: 1366, height: 768 })).toBe(1)
  })

  it('enlarges large monitors running at 100% scaling', () => {
    expect(autoUiScale({ width: 2560, height: 1440 })).toBe(1.25)
    expect(autoUiScale({ width: 3440, height: 1440 })).toBe(1.4)
    expect(autoUiScale({ width: 3840, height: 2160 })).toBe(1.5)
    expect(autoUiScale({ width: 5120, height: 2880 })).toBe(1.5)
  })

  it('respects Windows scaling, never doubling it', () => {
    // 4K at 150% reports 2560x1440 DIP; at 200% it reports 1920x1080.
    expect(autoUiScale({ width: 1920, height: 1080 })).toBe(1)
  })

  it('treats a portrait monitor like the same monitor in landscape', () => {
    expect(autoUiScale({ width: 1440, height: 2560 })).toBe(1.25)
  })

  it('uses a fixed preference as is, within limits', () => {
    expect(effectiveUiScale(1.1, { width: 3840, height: 2160 })).toBe(1.1)
    expect(effectiveUiScale(5, { width: 1920, height: 1080 })).toBe(2)
    expect(effectiveUiScale('auto', { width: 2560, height: 1440 })).toBe(1.25)
  })
})

describe('uiScale setting', () => {
  it('defaults to auto and accepts numbers or percentages', () => {
    expect(normalizeSettings({}).uiScale).toBe('auto')
    expect(normalizeSettings({ uiScale: 1.25 }).uiScale).toBe(1.25)
    expect(normalizeSettings({ uiScale: '125%' }).uiScale).toBe(1.25)
    expect(normalizeSettings({ uiScale: 0.1 }).uiScale).toBe(0.8)
    expect(normalizeSettings({ uiScale: 'huge' }).uiScale).toBe('auto')
  })
})
