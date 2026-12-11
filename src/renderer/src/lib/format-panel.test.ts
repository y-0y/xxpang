import { describe, expect, it } from 'vitest'
import { formatPanel, panelCommands } from './format-panel'

/** Everything the old Aa list offered; the panel must not lose any of it. */
const OLD_MENU = [
  'format.bold', 'format.italic', 'format.strike', 'format.code', 'format.link', 'format.mathInline',
  'format.highlight', 'format.highlightGreen', 'format.highlightBlue', 'format.highlightRed',
  'format.underline', 'format.highlightClear',
  'format.heading1', 'format.heading2', 'format.heading3', 'format.paragraph',
  'format.quote', 'format.bullet', 'format.ordered', 'format.task',
  'format.table', 'format.image', 'format.mathBlock', 'format.codeBlock', 'format.rule',
  'math.check', 'math.toDollar', 'math.toLatex'
]

describe('format panel', () => {
  it('keeps every format and insert of the old menu', () => {
    const ids = panelCommands(formatPanel({ anchors: false }))
    expect(OLD_MENU.filter((id) => !ids.includes(id))).toEqual([])
  })

  it('lists each command once', () => {
    const ids = panelCommands(formatPanel({ anchors: true }))
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('offers anchor cleanup only with the anchor plugin', () => {
    expect(panelCommands(formatPanel({ anchors: false }))).not.toContain('plugin.cleanAnchors')
    expect(panelCommands(formatPanel({ anchors: true }))).toContain('plugin.cleanAnchors')
  })

  it('gives every button a name for its tooltip', () => {
    for (const section of formatPanel({ anchors: true })) {
      for (const item of section.items) expect(item.label.trim()).not.toBe('')
    }
  })

  it('groups paragraph styles, inline styles, colors, blocks, inserts and formula tools in that order', () => {
    expect(formatPanel({ anchors: false }).map((s) => s.kind)).toEqual(['styles', 'inline', 'colors', 'blocks', 'insert', 'tools'])
  })
})
