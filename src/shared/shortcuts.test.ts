import { describe, expect, it } from 'vitest'
import { isKeySpec, normalizeShortcuts, toAccelerator } from './shortcuts'

describe('isKeySpec', () => {
  it('accepts CodeMirror-style specs', () => {
    for (const spec of ['Mod-Shift-h', 'Mod-u', 'Alt-x', 'F5', 'Mod-Alt-ArrowUp', 'Mod--', 'Ctrl-Shift-1']) expect(isKeySpec(spec), spec).toBe(true)
  })

  it('rejects junk and bare modifiers', () => {
    for (const spec of ['', ' ', 'Mod-', 'Shift', 'Mod-Shift', 'Hyper-x', 'Mod-x y']) expect(isKeySpec(spec), spec).toBe(false)
  })
})

describe('normalizeShortcuts', () => {
  it('keeps valid overrides and empty ones (no shortcut), drops the rest', () => {
    expect(normalizeShortcuts({ 'format.highlight': 'Mod-Alt-h', 'format.underline': '', 'bad id!': 'Mod-k', 'format.x': 'Shift', 'format.y': 3 })).toEqual({
      'format.highlight': 'Mod-Alt-h',
      'format.underline': ''
    })
    expect(normalizeShortcuts(null)).toEqual({})
    expect(normalizeShortcuts(['Mod-k'])).toEqual({})
  })
})

describe('toAccelerator', () => {
  it('converts key specs into Electron accelerators', () => {
    expect(toAccelerator('Mod-Alt-x')).toBe('CommandOrControl+Alt+X')
    expect(toAccelerator('Mod-Shift-ArrowUp')).toBe('CommandOrControl+Shift+Up')
    expect(toAccelerator('Ctrl-Alt-1')).toBe('Control+Alt+1')
    expect(toAccelerator('Alt- ')).toBe('Alt+Space')
    expect(toAccelerator('F9')).toBe('F9')
  })

  it('refuses specs a system-wide shortcut cannot use', () => {
    // A plain key would swallow typing in every other program.
    expect(toAccelerator('x')).toBeNull()
    expect(toAccelerator('Shift-x')).toBeNull()
    expect(toAccelerator('')).toBeNull()
  })
})
