import { describe, expect, it } from 'vitest'
import { displayHeight, estimateHeight, MIN_DIAGRAM_SCALE, naturalSize } from './diagrams'

describe('diagram sizing', () => {
  it('reads the natural size from the viewBox (PlantUML drawn 1.3x larger)', () => {
    const mermaid = '<svg id="m" width="100%" style="max-width: 1916px;" viewBox="-50 -10 1916 1012"><g/></svg>'
    expect(naturalSize('mermaid', mermaid)).toEqual({ width: 1916, height: 1012 })
    const plantuml = '<svg xmlns="http://www.w3.org/2000/svg" width="77px" height="121px" viewBox="0 0 77 121"></svg>'
    const size = naturalSize('plantuml', plantuml)!
    expect(size.width).toBeCloseTo(100.1)
    expect(size.height).toBeCloseTo(157.3)
    expect(naturalSize('mermaid', '<svg width="10"></svg>')).toBeNull()
  })

  it('fits the column but never shrinks below the minimum scale', () => {
    const size = { width: 2000, height: 1000 }
    expect(displayHeight(size, 2400)).toBe(1000) // never enlarged
    expect(displayHeight(size, 1800)).toBe(900) // shrunk to fit
    expect(displayHeight(size, 800)).toBe(1000 * MIN_DIAGRAM_SCALE) // floor: the card scrolls
  })

  it('estimates tall sequence diagrams as tall before they render', () => {
    const messages = Array.from({ length: 16 }, (_, i) => `  A->>B: step ${i}`).join('\n')
    expect(estimateHeight('mermaid', `sequenceDiagram\n${messages}`)).toBeGreaterThan(700)
    expect(estimateHeight('mermaid', 'flowchart LR\n  A --> B')).toBeLessThan(300)
  })
})
