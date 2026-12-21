import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, parse } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  assertSafeToTrash,
  createFile,
  createFolder,
  decodeForViewing,
  decodeText,
  encodeText,
  importFiles,
  listDir,
  listFiles,
  moveEntry,
  numberedName,
  readTextFile,
  renameEntry,
  statEntry,
  validateName,
  restoreNote,
  writeTextFile
} from './fs-service'

let dir: string

beforeEach(async () => {
  dir = await fs.mkdtemp(join(tmpdir(), 'xxpang-fs-'))
})

afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true })
})

describe('text encoding', () => {
  it('strips only the encoding signature when viewing UTF-8 and UTF-16', () => {
    for (const encoding of ['utf8', 'utf16le'] as const) {
      expect(decodeForViewing(Buffer.from('\uFEFF\uFEFFtext', encoding)).text).toBe('\uFEFFtext')
    }
  })

  it('strips and reports a UTF-8 BOM and detects CRLF', () => {
    const decoded = decodeText(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('a\r\nb\r\n')]))
    expect(decoded).toEqual({ text: 'a\r\nb\r\n', eol: '\r\n', bom: true })
  })

  it('treats mostly-LF files as LF', () => {
    expect(decodeText(Buffer.from('a\nb\nc\r\n')).eol).toBe('\n')
  })

  it('refuses binary content', () => {
    expect(() => decodeText(Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0x01]))).toThrow(/二进制/)
  })

  it('rejects non-UTF-8 bytes that would be replaced when saving', () => {
    expect(() => decodeText(Buffer.from([0xc3, 0xfb, 0xb3, 0xc6]))).toThrow(/UTF-8/)
    expect(decodeText(Buffer.from('合法的替换字符 �')).text).toBe('合法的替换字符 �')
  })
})

describe('decodeForViewing (read-only viewers)', () => {
  // 名称,得分 / 张三,90 as Chinese Excel saves a CSV (GBK).
  const gbk = Buffer.from([0xc3, 0xfb, 0xb3, 0xc6, 0x2c, 0xb5, 0xc3, 0xb7, 0xd6, 0x0a, 0xd5, 0xc5, 0xc8, 0xfd, 0x2c, 0x39, 0x30, 0x0a])

  it('reads UTF-8, with or without a BOM', () => {
    expect(decodeForViewing(Buffer.from('名称,得分\n'))).toEqual({ text: '名称,得分\n', encoding: 'UTF-8' })
    expect(decodeForViewing(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('a,b')]))).toEqual({ text: 'a,b', encoding: 'UTF-8' })
  })

  it('falls back to GB18030 (a superset of GBK) when the bytes are not UTF-8', () => {
    expect(decodeForViewing(gbk)).toEqual({ text: '名称,得分\n张三,90\n', encoding: 'GBK' })
  })

  it('reads UTF-16 with a BOM (Excel "Unicode text")', () => {
    const le = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('名称\t得分\n', 'utf16le')])
    expect(decodeForViewing(le)).toEqual({ text: '名称\t得分\n', encoding: 'UTF-16' })
    const be = Buffer.from(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('ab', 'utf16le')]).swap16())
    expect(decodeForViewing(be)).toEqual({ text: 'ab', encoding: 'UTF-16' })
  })

  it('still refuses binary content', () => {
    expect(() => decodeForViewing(Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0x01]))).toThrow(/二进制/)
  })

  it('round-trips line endings and BOM', () => {
    const encoded = encodeText('x\ny', '\r\n', true)
    expect([...encoded.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    expect(encoded.subarray(3).toString('utf8')).toBe('x\r\ny')
    expect(decodeText(encoded)).toEqual({ text: 'x\r\ny', eol: '\r\n', bom: true })
  })
})

describe('writeTextFile', () => {
  it('checks the saved version again before a second window writes the same file', async () => {
    const path = join(dir, 'shared.md')
    await fs.writeFile(path, 'original')
    const earlier = new Date(Date.now() - 10000)
    await fs.utimes(path, earlier, earlier)
    const { mtimeMs } = await readTextFile(path)
    const request = { path, eol: '\n' as const, bom: false, expectedMtimeMs: mtimeMs, overwrite: false }
    const [first, second] = await Promise.all([
      writeTextFile({ ...request, text: 'first window' }),
      writeTextFile({ ...request, text: 'second window' })
    ])
    expect(first.status).toBe('saved')
    expect(second.status).toBe('conflict')
    expect(await fs.readFile(path, 'utf8')).toBe('first window')
  })

  it('creates, detects external changes, and overwrites only when asked', async () => {
    const path = join(dir, 'note.md')
    const first = await writeTextFile({ path, text: 'one', eol: '\n', bom: false, expectedMtimeMs: null, overwrite: false })
    expect(first.status).toBe('saved')
    if (first.status !== 'saved') return

    // Someone else edits the file, moving its mtime.
    await fs.writeFile(path, 'external')
    const later = new Date(Date.now() + 5000)
    await fs.utimes(path, later, later)

    const conflict = await writeTextFile({
      path,
      text: 'two',
      eol: '\n',
      bom: false,
      expectedMtimeMs: first.mtimeMs,
      overwrite: false
    })
    expect(conflict.status).toBe('conflict')
    expect(await fs.readFile(path, 'utf8')).toBe('external')

    const forced = await writeTextFile({ path, text: 'two', eol: '\n', bom: false, expectedMtimeMs: first.mtimeMs, overwrite: true })
    expect(forced.status).toBe('saved')
    expect(await fs.readFile(path, 'utf8')).toBe('two')
  })

  it('recreates a file deleted on disk and leaves no temp files', async () => {
    const path = join(dir, 'gone.md')
    const saved = await writeTextFile({ path, text: 'a', eol: '\n', bom: false, expectedMtimeMs: null, overwrite: false })
    if (saved.status !== 'saved') throw new Error('expected saved')
    await fs.rm(path)
    const again = await writeTextFile({ path, text: 'b', eol: '\r\n', bom: false, expectedMtimeMs: saved.mtimeMs, overwrite: false })
    expect(again.status).toBe('saved')
    expect(await fs.readdir(dir)).toEqual(['gone.md'])
  })

  it('writes the requested line endings', async () => {
    const path = join(dir, 'crlf.md')
    await writeTextFile({ path, text: 'a\nb', eol: '\r\n', bom: false, expectedMtimeMs: null, overwrite: false })
    const file = await readTextFile(path)
    expect(file.text).toBe('a\r\nb')
    expect(file.eol).toBe('\r\n')
  })
})

describe('validateName', () => {
  it('accepts ordinary and CJK names', () => {
    expect(validateName('  笔记.md ', 'win32')).toBe('笔记.md')
  })

  it.each(['', '  ', '.', '..', 'a/b', 'a\\b'])('rejects %j everywhere', (name) => {
    expect(() => validateName(name, 'linux')).toThrow()
  })

  it.each(['con', 'NUL.txt', 'a?b', 'pipe|x', 'ends.'])('rejects %j on Windows', (name) => {
    expect(() => validateName(name, 'win32')).toThrow()
  })
})

describe('tree operations', () => {
  it('lists folders first in natural order and hides dotfiles and node_modules', async () => {
    await fs.mkdir(join(dir, 'b-folder'))
    await fs.mkdir(join(dir, 'node_modules'))
    await fs.writeFile(join(dir, '10.md'), '')
    await fs.writeFile(join(dir, '2.md'), '')
    await fs.writeFile(join(dir, '.hidden'), '')
    const names = (await listDir(dir)).map((entry) => `${entry.kind}:${entry.name}`)
    expect(names).toEqual(['dir:b-folder', 'file:2.md', 'file:10.md'])
  })

  it('creates files with a default .md extension and refuses duplicates', async () => {
    const path = await createFile(dir, 'ideas')
    expect(path).toBe(join(dir, 'ideas.md'))
    await expect(createFile(dir, 'ideas.md')).rejects.toMatchObject({ code: 'EEXIST' })
    await createFolder(dir, 'sub')
    await expect(createFolder(dir, 'sub')).rejects.toMatchObject({ code: 'EEXIST' })
  })

  it('renames without replacing an existing entry', async () => {
    await fs.writeFile(join(dir, 'a.md'), 'a')
    await fs.writeFile(join(dir, 'b.md'), 'b')
    await expect(renameEntry(join(dir, 'a.md'), 'b.md')).rejects.toMatchObject({ code: 'EEXIST' })
    expect(await renameEntry(join(dir, 'a.md'), 'c.md')).toBe(join(dir, 'c.md'))
    expect(await fs.readFile(join(dir, 'c.md'), 'utf8')).toBe('a')
  })

  it('stops listing at the limit', async () => {
    await fs.mkdir(join(dir, 'nested'))
    for (const name of ['a.md', 'b.md', 'nested/c.md']) await fs.writeFile(join(dir, name), '')
    expect((await listFiles(dir)).files).toHaveLength(3)
    expect(await listFiles(dir, 3)).toMatchObject({ truncated: false })
    expect(await listFiles(dir, 2)).toMatchObject({ truncated: true })
  })

  it('refuses to trash a filesystem root or protected folder', () => {
    expect(() => assertSafeToTrash(parse(dir).root, [])).toThrow()
    expect(() => assertSafeToTrash(dir, [dir])).toThrow()
    expect(() => assertSafeToTrash(join(dir, 'x.md'), [dir])).not.toThrow()
  })
})

describe('importFiles', () => {
  it('copies files without overwriting, numbering clashes', async () => {
    const src = join(dir, 'src')
    const vault = join(dir, 'vault')
    await fs.mkdir(src)
    await fs.mkdir(vault)
    await fs.writeFile(join(src, 'note.md'), 'new')
    await fs.writeFile(join(vault, 'note.md'), 'old')
    await fs.writeFile(join(vault, 'note (2).md'), 'older')

    const copies = await importFiles([join(src, 'note.md'), join(src, 'note.md')], vault)

    expect(copies).toEqual([join(vault, 'note (3).md'), join(vault, 'note (4).md')])
    expect(await fs.readFile(join(vault, 'note.md'), 'utf8')).toBe('old')
    expect(await fs.readFile(join(vault, 'note (3).md'), 'utf8')).toBe('new')
    expect(await fs.readFile(join(src, 'note.md'), 'utf8')).toBe('new')
  })

  it('skips folders and missing files', async () => {
    await fs.mkdir(join(dir, 'sub'))
    expect(await importFiles([join(dir, 'sub'), join(dir, 'gone.md')], dir)).toEqual([])
  })

  it('refuses a target that is not a folder', async () => {
    await fs.writeFile(join(dir, 'file.txt'), '')
    await expect(importFiles([], join(dir, 'file.txt'))).rejects.toThrow(/not a folder/)
  })

  it('numbers names with and without extensions', () => {
    expect(numberedName('a.tar.gz', 2)).toBe('a.tar (2).gz')
    expect(numberedName('README', 3)).toBe('README (3)')
    expect(numberedName('.env', 2)).toBe('.env (2)')
  })
})

describe('moveEntry', () => {
  async function setup() {
    await fs.mkdir(join(dir, 'a', 'sub'), { recursive: true })
    await fs.mkdir(join(dir, 'b'))
    await fs.writeFile(join(dir, 'note.md'), 'mine')
    await fs.writeFile(join(dir, 'a', 'sub', 'deep.md'), 'deep')
  }

  it('does not overwrite either source when two windows move the same name into one folder', async () => {
    const a = await createFolder(dir, 'a')
    const b = await createFolder(dir, 'b')
    const target = await createFolder(dir, 'target')
    const sources = [join(a, 'note.md'), join(b, 'note.md')]
    await Promise.all(sources.map((path, i) => fs.writeFile(path, `source ${i}`)))
    const outcomes = await Promise.allSettled(sources.map((path) => moveEntry(path, target)))
    const moved = outcomes.findIndex((outcome) => outcome.status === 'fulfilled')
    expect(outcomes.map((outcome) => outcome.status).sort()).toEqual(['fulfilled', 'rejected'])
    expect(outcomes[1 - moved]).toMatchObject({ reason: { code: 'EEXIST' } })
    expect(await fs.readFile(join(target, 'note.md'), 'utf8')).toBe(`source ${moved}`)
    expect(await fs.readFile(sources[1 - moved], 'utf8')).toBe(`source ${1 - moved}`)
  })

  it('moves a file into a folder', async () => {
    await setup()
    const moved = await moveEntry(join(dir, 'note.md'), join(dir, 'b'))
    expect(moved).toBe(join(dir, 'b', 'note.md'))
    expect(await fs.readFile(moved, 'utf8')).toBe('mine')
    await expect(fs.stat(join(dir, 'note.md'))).rejects.toThrow()
  })

  it('moves a folder with its contents', async () => {
    await setup()
    const moved = await moveEntry(join(dir, 'a'), join(dir, 'b'))
    expect(await fs.readFile(join(moved, 'sub', 'deep.md'), 'utf8')).toBe('deep')
  })

  it('refuses to move a folder into itself or a subfolder', async () => {
    await setup()
    await expect(moveEntry(join(dir, 'a'), join(dir, 'a'))).rejects.toThrow(/into itself/)
    await expect(moveEntry(join(dir, 'a'), join(dir, 'a', 'sub'))).rejects.toThrow(/into itself/)
  })

  it('is a no-op within the same folder', async () => {
    await setup()
    expect(await moveEntry(join(dir, 'note.md'), dir)).toBe(join(dir, 'note.md'))
  })

  it('never overwrites; keepBoth numbers the name', async () => {
    await setup()
    await fs.writeFile(join(dir, 'b', 'note.md'), 'theirs')
    await expect(moveEntry(join(dir, 'note.md'), join(dir, 'b'))).rejects.toMatchObject({ code: 'EEXIST' })
    expect(await fs.readFile(join(dir, 'b', 'note.md'), 'utf8')).toBe('theirs')
    const moved = await moveEntry(join(dir, 'note.md'), join(dir, 'b'), { keepBoth: true })
    expect(moved).toBe(join(dir, 'b', 'note (2).md'))
    await expect(moveEntry(moved, dir, { originalName: '../note.md' })).rejects.toMatchObject({ code: 'EINVAL' })
    expect(await moveEntry(moved, dir, { originalName: 'note.md' })).toBe(join(dir, 'note.md'))
    expect(await fs.readFile(join(dir, 'b', 'note.md'), 'utf8')).toBe('theirs')
  })

  it('restores the original note without overwriting replacements or leaving the notes folder', async () => {
    await setup()
    const path = join(dir, '恢复.md')
    await restoreNote(dir, path, '甲\r\n乙', true)
    await expect(restoreNote(dir, path, 'changed', false)).rejects.toMatchObject({ code: 'EEXIST' })
    expect(await fs.readFile(path, 'utf8')).toBe('\uFEFF甲\r\n乙')
    await expect(restoreNote(dir, join(dir, 'b', 'other.md'), '', false)).rejects.toMatchObject({ code: 'EINVAL' })
  })

  it('copies, including into the same folder', async () => {
    await setup()
    const copy = await moveEntry(join(dir, 'note.md'), dir, { copy: true, keepBoth: true })
    expect(copy).toBe(join(dir, 'note (2).md'))
    expect(await fs.readFile(join(dir, 'note.md'), 'utf8')).toBe('mine')
    const folderCopy = await moveEntry(join(dir, 'a'), join(dir, 'b'), { copy: true })
    expect(await fs.readFile(join(folderCopy, 'sub', 'deep.md'), 'utf8')).toBe('deep')
    expect(await fs.readFile(join(dir, 'a', 'sub', 'deep.md'), 'utf8')).toBe('deep')
  })

  it('numbers folder names without splitting at a dot', () => {
    expect(numberedName('v1.2', 2, true)).toBe('v1.2 (2)')
  })
})

describe('statEntry', () => {
  it('reports kind, size and times of files and folders', async () => {
    const file = join(dir, 'a.md')
    await fs.writeFile(file, 'hello')
    const when = new Date('2026-11-20T19:28:00')
    await fs.utimes(file, when, when)
    const info = await statEntry(file)
    expect(info.kind).toBe('file')
    expect(info.size).toBe(5)
    expect(info.mtimeMs).toBe(when.getTime())
    expect(info.birthtimeMs).toBeGreaterThan(0)
    expect((await statEntry(dir)).kind).toBe('dir')
  })

  it('fails for missing paths', async () => {
    await expect(statEntry(join(dir, 'missing.md'))).rejects.toThrow()
  })
})

describe('staged atomic saves', () => {
  function save(path: string, text: string) {
    return writeTextFile({ path, text, eol: '\n', bom: false, expectedMtimeMs: null, overwrite: true })
  }

  it('publishes only the complete staged bytes; a failed publish preserves the original', async () => {
    const path = join(dir, 'note.md')
    const old = 'before\r\n中文旧文', next = 'after\n中文新文'
    await fs.writeFile(path, old)
    const publish = vi.spyOn(fs, 'rename').mockImplementationOnce(async (from, to) => {
      expect(to).toBe(path)
      expect(await fs.readFile(path, 'utf8')).toBe(old)
      expect(await fs.readFile(from, 'utf8')).toBe(next)
      throw Object.assign(new Error('injected publish failure'), { code: 'EIO' })
    })
    try {
      await expect(save(path, next)).rejects.toMatchObject({ code: 'EIO' })
      expect(publish).toHaveBeenCalledTimes(1)
    } finally { publish.mockRestore() }
    expect(await fs.readFile(path, 'utf8')).toBe(old)
    expect(await fs.readdir(dir)).toEqual(['note.md'])
    expect((await save(path, next)).status).toBe('saved')
    expect(await fs.readFile(path, 'utf8')).toBe(next)
  })

  it('routes an external edit during staging through the usual conflict result', async () => {
    const path = join(dir, 'note.md')
    await fs.writeFile(path, 'old')
    const { mtimeMs } = await fs.stat(path)
    const access = vi.spyOn(fs, 'access').mockImplementationOnce(async () => {
      // The baseline has been captured; make the race deterministic.
      await fs.writeFile(path, 'newer external draft')
    })
    try {
      const result = await writeTextFile({ path, text: 'my edit', eol: '\n', bom: false, expectedMtimeMs: mtimeMs, overwrite: false })
      expect(result).toEqual({ status: 'conflict', diskMtimeMs: (await fs.stat(path)).mtimeMs })
    } finally { access.mockRestore() }
    expect(await fs.readFile(path, 'utf8')).toBe('newer external draft')
  })

  it('discards a partly written stage without changing the original', async () => {
    const path = join(dir, 'note.md')
    await fs.writeFile(path, 'old')
    const open = fs.open.bind(fs)
    const stage = vi.spyOn(fs, 'open').mockImplementationOnce(async (...args) => {
      expect(args[0]).not.toBe(path)
      expect(args[1]).toBe('wx')
      const file = await open(...args)
      vi.spyOn(file, 'writeFile').mockImplementationOnce(async () => {
        await file.write('partial')
        throw Object.assign(new Error('injected disk full'), { code: 'ENOSPC' })
      })
      return file
    })
    try { await expect(save(path, 'new')).rejects.toMatchObject({ code: 'ENOSPC' }) }
    finally { stage.mockRestore() }
    expect(await fs.readFile(path, 'utf8')).toBe('old')
    expect(await fs.readdir(dir)).toEqual(['note.md'])
  })

  it('rechecks the destination on a transient replacement failure instead of overwriting later edits', async () => {
    const path = join(dir, 'note.md')
    await fs.writeFile(path, 'old')
    const publish = vi.spyOn(fs, 'rename').mockImplementationOnce(async () => {
      await fs.writeFile(path, 'changed elsewhere')
      throw Object.assign(new Error('temporarily locked'), { code: 'EBUSY' })
    })
    try {
      await expect(save(path, 'my edit')).rejects.toMatchObject({ code: 'EAGAIN' })
      expect(publish).toHaveBeenCalledTimes(1)
    } finally { publish.mockRestore() }
    expect(await fs.readFile(path, 'utf8')).toBe('changed elsewhere')
    expect(await fs.readdir(dir)).toEqual(['note.md'])
  })

  it('does not unlink another entry if exclusive stage creation fails', async () => {
    const path = join(dir, 'note.md')
    await fs.writeFile(path, 'old')
    const open = vi.spyOn(fs, 'open').mockRejectedValueOnce(Object.assign(new Error('stage collision'), { code: 'EEXIST' }))
    const rm = vi.spyOn(fs, 'rm')
    try {
      await expect(save(path, 'new')).rejects.toMatchObject({ code: 'EEXIST' })
      expect(rm).not.toHaveBeenCalled()
    } finally { open.mockRestore(); rm.mockRestore() }
    expect(await fs.readFile(path, 'utf8')).toBe('old')
  })

  it.skipIf(process.platform === 'win32')('preserves basic permission bits', async () => {
    const path = join(dir, 'note.md')
    await fs.writeFile(path, 'old', { mode: 0o640 })
    await fs.chmod(path, 0o640)
    await save(path, 'new')
    expect((await fs.stat(path)).mode & 0o777).toBe(0o640)
  })

  it('refuses to split hard links and Save As leaves both original names unchanged', async () => {
    const path = join(dir, 'note.md'), alias = join(dir, 'alias.md')
    await fs.writeFile(path, 'old')
    await fs.link(path, alias)
    await expect(save(alias, 'new')).rejects.toMatchObject({ code: 'EMLINK' })
    await save(join(dir, 'new.md'), 'new')
    expect(await fs.readFile(path, 'utf8')).toBe('old')
    expect(await fs.readFile(alias, 'utf8')).toBe('old')
    expect((await fs.stat(alias)).nlink).toBe(2)
  })

  it.skipIf(process.platform === 'win32')('does not replace a symlink or a dangling symlink', async () => {
    const path = join(dir, 'note.md'), alias = join(dir, 'alias.md')
    await fs.writeFile(path, 'old')
    await fs.symlink(path, alias)
    await expect(save(alias, 'new')).rejects.toMatchObject({ code: 'EMLINK' })
    expect(await fs.readFile(path, 'utf8')).toBe('old')
    await fs.unlink(path)
    await expect(save(alias, 'new')).rejects.toMatchObject({ code: 'EMLINK' })
    expect((await fs.lstat(alias)).isSymbolicLink()).toBe(true)
    expect(await fs.readdir(dir)).toEqual(['alias.md'])
  })
  it('writes a shorter text without leftovers of the longer one', async () => {
    const file = join(dir, 'short.md')
    await fs.writeFile(file, 'a much longer old text')
    await writeTextFile({ path: file, text: 'short', eol: '\n', bom: false, expectedMtimeMs: null, overwrite: true })
    expect(await fs.readFile(file, 'utf8')).toBe('short')
  })

  it('still creates new files', async () => {
    const file = join(dir, 'fresh.md')
    await writeTextFile({ path: file, text: 'hi', eol: '\n', bom: false, expectedMtimeMs: null, overwrite: true })
    expect(await fs.readFile(file, 'utf8')).toBe('hi')
  })
})
