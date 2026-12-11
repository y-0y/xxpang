import { describe, expect, it } from 'vitest'
import { nextZoomLevel, registerViewerZoom, wheelZoom, zoomViewer, ZOOM_MAX, ZOOM_MIN } from './viewer-zoom'

describe('zoom levels', () => {
  it('steps through browser-like levels, also from in-between values', () => {
    expect(nextZoomLevel(1, 'in')).toBe(1.1)
    expect(nextZoomLevel(1, 'out')).toBe(0.9)
    expect(nextZoomLevel(1.18, 'in')).toBe(1.25)
    expect(nextZoomLevel(1.18, 'out')).toBe(1.1)
    expect(nextZoomLevel(ZOOM_MAX, 'in')).toBe(ZOOM_MAX)
    expect(nextZoomLevel(ZOOM_MIN, 'out')).toBe(ZOOM_MIN)
  })

  it('wheel: up zooms in, down zooms out, snaps to 100%, stays in range', () => {
    expect(wheelZoom(1, -100)).toBeGreaterThan(1.15)
    expect(wheelZoom(1, 100)).toBeLessThan(0.86)
    expect(wheelZoom(1.03, 2)).toBe(1)
    expect(wheelZoom(ZOOM_MAX, -1000)).toBe(ZOOM_MAX)
    expect(wheelZoom(ZOOM_MIN, 1000)).toBe(ZOOM_MIN)
  })
})

describe('viewer zoom registry', () => {
  it('routes to the tab that registered, and lets go on unregister', () => {
    const steps: string[] = []
    const off = registerViewerZoom('t1', (s) => steps.push(s))
    expect(zoomViewer('t1', 'in')).toBe(true)
    expect(zoomViewer('t2', 'in')).toBe(false)
    expect(zoomViewer(null, 'in')).toBe(false)
    off()
    expect(zoomViewer('t1', 'out')).toBe(false)
    expect(steps).toEqual(['in'])
  })
})
