import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createNote, listNotes, resolveNotesDir, setPinned } from './notes'

let dir: string

beforeEach(async () => {
  dir = join(await fs.mkdtemp(join(tmpdir(), 'xxpang-notes-')), 'Notes')
})

afterEach(async () => {
  await fs.rm(join(dir, '..'), { recursive: true, force: true })
})

describe('notes storage', () => {
  it('creates the folder on first use and lists nothing', async () => {
    expect(await listNotes(dir)).toEqual([])
    expect((await fs.stat(dir)).isDirectory()).toBe(true)
  })

  it('creates empty Markdown notes with unique, date-based names', async () => {
    const now = new Date('2026-11-25T10:49:07')
    const a = await createNote(dir, now)
    const b = await createNote(dir, now)
    expect(a).not.toBe(b)
    expect(a.endsWith('.md') && b.endsWith('.md')).toBe(true)
    expect(await fs.readFile(a, 'utf8')).toBe('')
    expect((await listNotes(dir)).length).toBe(2)
  })

  it('lists title, preview, times and pin state of each .md file, ignoring other files', async () => {
    await fs.mkdir(dir, { recursive: true })
    await fs.writeFile(join(dir, 'a.md'), '# 购物清单\n- 牛奶')
    await fs.writeFile(join(dir, 'b.txt'), 'not a note')
    const [note] = await listNotes(dir)
    expect(note).toMatchObject({ path: join(dir, 'a.md'), title: '购物清单', preview: '牛奶', pinned: false })
    expect(note.mtimeMs).toBeGreaterThan(0)
  })

  it('remembers pinned notes and forgets ones that no longer exist', async () => {
    await fs.mkdir(dir, { recursive: true })
    const a = join(dir, 'a.md')
    await fs.writeFile(a, 'A')
    await setPinned(dir, a, true)
    expect((await listNotes(dir))[0].pinned).toBe(true)
    await setPinned(dir, a, false)
    expect((await listNotes(dir))[0].pinned).toBe(false)
    await setPinned(dir, a, true)
    await fs.rm(a)
    await fs.writeFile(a, 'A again')
    // Same name again: still pinned (pins are kept by file name).
    expect((await listNotes(dir))[0].pinned).toBe(true)
  })

  it('refuses to pin files outside the notes folder', async () => {
    await expect(setPinned(dir, join(dir, '..', 'x.md'), true)).rejects.toThrow()
  })

  it('keeps both pins when two windows update the same notes folder at once', async () => {
    const a = await createNote(dir)
    const b = await createNote(dir)
    await Promise.all([setPinned(dir, a, true), setPinned(dir, b, true)])
    expect((await listNotes(dir)).filter((note) => note.pinned).map((note) => note.path).sort()).toEqual([a, b].sort())
  })
})

describe('resolveNotesDir', () => {
  it('uses the configured folder, else the default under Documents', () => {
    expect(resolveNotesDir('E:\\TOOL\\xpang\\xxpang Notes', 'C:\\Users\\me\\Documents')).toBe('E:\\TOOL\\xpang\\xxpang Notes')
    expect(resolveNotesDir('', 'C:\\Users\\me\\Documents')).toBe(join('C:\\Users\\me\\Documents', 'xxpang Notes'))
  })
})
