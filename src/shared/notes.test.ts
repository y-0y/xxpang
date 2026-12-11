import { describe, expect, it } from 'vitest'
import { groupNotes, notePreview, noteTitle, type NoteSummary } from './notes'

describe('noteTitle / notePreview', () => {
  it('takes the first non-empty line as the title, without Markdown marks', () => {
    expect(noteTitle('\n\n# 购物清单\n- 牛奶\n- 鸡蛋')).toBe('购物清单')
    expect(noteTitle('**周会** 记录 ==重点==')).toBe('周会 记录 重点')
    expect(noteTitle('- [ ] 交作业')).toBe('交作业')
    expect(noteTitle('')).toBe('新备忘录')
    expect(noteTitle('   \n  ')).toBe('新备忘录')
  })

  it('shows the text after the title as the preview', () => {
    expect(notePreview('# 购物清单\n\n- 牛奶\n- 鸡蛋')).toBe('牛奶 鸡蛋')
    expect(notePreview('只有标题')).toBe('')
  })

  it('shows pictures as [图片] in the preview, never their file names, and never as the title', () => {
    const text = '购物清单\n![image-20261125-121333](assets/image-20261125-121333.png)\n牛奶'
    expect(noteTitle(text)).toBe('购物清单')
    expect(notePreview(text)).toBe('[图片] 牛奶')
    expect(noteTitle('![截图](<assets/a b.png>)\n标题在这')).toBe('标题在这')
    expect(notePreview('只有图\n![x](a.png) ![y](b.png)')).toBe('[图片] [图片]')
  })

  it('cuts long titles and previews', () => {
    expect(noteTitle('字'.repeat(200)).length).toBeLessThanOrEqual(80)
    expect(notePreview('t\n' + 'x'.repeat(500)).length).toBeLessThanOrEqual(120)
  })
})

describe('groupNotes', () => {
  const now = new Date('2026-11-25T10:49:00').getTime()
  const day = 86_400_000
  const note = (name: string, mtimeMs: number, pinned = false): NoteSummary => ({
    path: `/n/${name}.md`,
    title: name,
    preview: '',
    text: name,
    mtimeMs,
    birthtimeMs: mtimeMs,
    pinned
  })

  it('puts pinned notes first, then groups by date like Notes on the Mac, newest first', () => {
    const groups = groupNotes(
      [
        note('older-this-year', new Date('2026-03-02T08:00:00').getTime()),
        note('today', now - 3_600_000),
        note('pinned', now - 40 * day, true),
        note('yesterday', new Date('2026-11-24T22:00:00').getTime()),
        note('week', now - 4 * day),
        note('month', now - 20 * day),
        note('today-later', now - 60_000),
        note('last-year', new Date('2025-06-01T08:00:00').getTime())
      ],
      now
    )
    expect(groups.map((g) => [g.label, g.notes.map((n) => n.title)])).toEqual([
      ['置顶', ['pinned']],
      ['今天', ['today-later', 'today']],
      ['昨天', ['yesterday']],
      ['过去 7 天', ['week']],
      ['过去 30 天', ['month']],
      ['3月', ['older-this-year']],
      ['2025年', ['last-year']]
    ])
  })

  it('filters by a search query over title and text', () => {
    const notes = [note('苹果', now), { ...note('香蕉', now), text: '香蕉 里面有苹果' }, note('橙子', now)]
    expect(groupNotes(notes, now, '苹果').flatMap((g) => g.notes.map((n) => n.title))).toEqual(['苹果', '香蕉'])
  })
})
