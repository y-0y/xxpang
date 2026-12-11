import { describe, expect, it } from 'vitest'
import { WindowShortcut } from './window-shortcut'

function fakeKeys(taken: string[] = []) {
  const held = new Set<string>()
  return {
    held,
    register: (accelerator: string) => {
      if (taken.includes(accelerator)) return false
      held.add(accelerator)
      return true
    },
    unregister: (accelerator: string) => void held.delete(accelerator)
  }
}

describe('WindowShortcut', () => {
  it('registers the key, and moves it when the setting changes', () => {
    const keys = fakeKeys()
    const shortcut = new WindowShortcut(keys, () => {})
    expect(shortcut.apply('Mod-Alt-x')).toEqual({ spec: 'Mod-Alt-x', ok: true })
    expect([...keys.held]).toEqual(['CommandOrControl+Alt+X'])
    shortcut.apply('Mod-Shift-w')
    expect([...keys.held]).toEqual(['CommandOrControl+Shift+W'])
  })

  it('turns off with an empty setting', () => {
    const keys = fakeKeys()
    const shortcut = new WindowShortcut(keys, () => {})
    shortcut.apply('Mod-Alt-x')
    expect(shortcut.apply('')).toEqual({ spec: '', ok: true })
    expect(keys.held.size).toBe(0)
  })

  it('reports a key another program holds, and one that cannot be system-wide', () => {
    const shortcut = new WindowShortcut(fakeKeys(['CommandOrControl+Alt+X']), () => {})
    expect(shortcut.apply('Mod-Alt-x')).toMatchObject({ ok: false, error: expect.stringContaining('占用') })
    expect(shortcut.apply('Shift-x')).toMatchObject({ ok: false, error: expect.stringContaining('Ctrl') })
  })

  it('does not re-register the same key', () => {
    let calls = 0
    const keys = fakeKeys()
    const shortcut = new WindowShortcut({ ...keys, register: (a) => (calls++, keys.register(a)) }, () => {})
    shortcut.apply('Mod-Alt-x')
    shortcut.apply('Mod-Alt-x')
    expect(calls).toBe(1)
  })
})
