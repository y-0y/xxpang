import { describe, expect, it } from 'vitest'
import { sidebarFor } from './sidebar-follow'

const context = { root: 'E:\\work', notesDir: 'D:\\Notes' }

describe('sidebarFor', () => {
  it('shows the notes list for a note', () => {
    expect(sidebarFor('D:\\Notes\\a.md', context)).toEqual({ view: 'notes', select: 'D:\\Notes\\a.md' })
  })

  it('shows the file tree, with the file selected, for a workspace file', () => {
    expect(sidebarFor('E:\\work\\sub\\b.md', context)).toEqual({ view: 'files', select: 'E:\\work\\sub\\b.md' })
  })

  it('keeps the current view but clears a stale selection for anything else', () => {
    expect(sidebarFor('C:\\elsewhere\\c.md', context)).toEqual({ view: null, select: null })
    expect(sidebarFor(null, context)).toEqual({ view: null, select: null })
  })

  it('matches folders case-insensitively, as Windows paths are', () => {
    expect(sidebarFor('d:\\notes\\A.md', context).view).toBe('notes')
    expect(sidebarFor('e:\\WORK\\b.md', context).view).toBe('files')
  })

  it('treats only files directly in the notes folder as notes', () => {
    expect(sidebarFor('D:\\Notes\\sub\\x.md', { root: null, notesDir: 'D:\\Notes' }).view).toBe(null)
  })

  it('works without a workspace or a notes folder', () => {
    expect(sidebarFor('E:\\work\\b.md', { root: null, notesDir: null })).toEqual({ view: null, select: null })
  })
})
