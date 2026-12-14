import { describe, expect, it } from 'vitest'
import { contrastRatio } from './color'
import { THEMES } from './themes'

describe('Markdown palettes', () => {
  it.each(THEMES.filter((t) => t.markdown).map((t) => [t.id, t] as const))('%s keeps Markdown colors readable', (_id, theme) => {
    const md = theme.markdown!
    for (const color of [md.heading, ...(md.headings ?? []), md.bold, md.italic, md.link, md.listMarker]) {
      expect(contrastRatio(color, theme.background)).toBeGreaterThanOrEqual(4.5)
    }
    expect(contrastRatio(md.inlineCode, md.inlineCodeBackground)).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(md.strikethrough, theme.background)).toBeGreaterThanOrEqual(4.5)
  })
})
