import { afterEach, describe, expect, it, vi } from 'vitest'
import { switchTheme } from './transition'

type Global = { document?: unknown; window?: unknown }
const g = globalThis as Global

function stubPage({ viewTransitions = true, reducedMotion = false } = {}) {
  const startViewTransition = vi.fn((update: () => void) => {
    update()
    return { finished: Promise.resolve() }
  })
  g.document = viewTransitions ? { startViewTransition } : {}
  g.window = { matchMedia: (q: string) => ({ matches: reducedMotion && q.includes('reduce') }) }
  return startViewTransition
}

afterEach(() => {
  delete g.document
  delete g.window
})

describe('switchTheme', () => {
  it('cross-fades the whole update as one view transition', () => {
    const start = stubPage()
    const update = vi.fn()
    switchTheme(update, true)
    expect(start).toHaveBeenCalledTimes(1)
    expect(update).toHaveBeenCalledTimes(1)
  })

  it('applies at once when not animating (first paint, tests)', () => {
    const start = stubPage()
    const update = vi.fn()
    switchTheme(update, false)
    expect(start).not.toHaveBeenCalled()
    expect(update).toHaveBeenCalledTimes(1)
  })

  it('applies at once when the system asks for reduced motion', () => {
    const start = stubPage({ reducedMotion: true })
    const update = vi.fn()
    switchTheme(update, true)
    expect(start).not.toHaveBeenCalled()
    expect(update).toHaveBeenCalledTimes(1)
  })

  it('applies at once where view transitions are unavailable', () => {
    stubPage({ viewTransitions: false })
    const update = vi.fn()
    switchTheme(update, true)
    expect(update).toHaveBeenCalledTimes(1)
  })
})
