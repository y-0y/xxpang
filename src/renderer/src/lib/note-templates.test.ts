import { describe, expect, it } from 'vitest'
import { buildTemplateNote, NOTE_TEMPLATES } from './note-templates'

describe('local research note templates', () => {
  it('has distinct entry points and recognisable search terms', () => {
    expect(NOTE_TEMPLATES.map(t => t.name)).toEqual(['文献阅读', '实验日志', '组会纪要'])
    expect(new Set(NOTE_TEMPLATES.map(t => t.id)).size).toBe(NOTE_TEMPLATES.length)
  })
  it.each(NOTE_TEMPLATES)('$name preview is the actual ordered outline, with a writable title and a local calendar date', template => {
    const localMidnight = new Date(2026, 0, 2, 0, 1)
    const note = buildTemplateNote(template, localMidnight)
    expect(note.title).toBe(template.name + '-2026-01-02')
    expect(note.text).toContain('记录日期：2026-01-02')
    expect(note.text.slice(note.selection.anchor, note.selection.head)).toBe(template.titlePrompt)
    expect(note.text.slice(0, note.selection.anchor)).toBe('# ')
    expect(Array.from(note.text.matchAll(/^## (.+)$/gm), m => m[1])).toEqual(template.sections.map(([h]) => h))
    expect(note.text).toContain('- [ ] ')
    expect(note.text).toMatch(/\n$/)
  })
})
