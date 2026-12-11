import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { backgroundPath, deleteBackground, importBackground, listBackgrounds } from './backgrounds'

let dir: string

beforeEach(async () => {
  dir = await fs.mkdtemp(join(tmpdir(), 'xxpang-bg-'))
})

afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true })
})

describe('background library', () => {
  it('copies images under a content hash and dedupes', async () => {
    const source = join(dir, 'My Photo.JPEG')
    await fs.writeFile(source, 'fake-image-bytes')
    const library = join(dir, 'backgrounds')
    const name = await importBackground(source, library)
    expect(name).toMatch(/^bg-[0-9a-f]{12}\.jpg$/)
    expect(await importBackground(source, library)).toBe(name)
    expect(await fs.readFile(join(library, name), 'utf8')).toBe('fake-image-bytes')
    expect(await listBackgrounds(library)).toEqual([name])
    await deleteBackground(library, name)
    expect(await listBackgrounds(library)).toEqual([])
  })

  it('rejects other file types and unsafe names', async () => {
    const source = join(dir, 'notes.md')
    await fs.writeFile(source, '#')
    await expect(importBackground(source, dir)).rejects.toMatchObject({ code: 'EINVAL' })
    expect(() => backgroundPath(dir, '../settings.yaml')).toThrow()
    expect(await listBackgrounds(join(dir, 'missing'))).toEqual([])
  })
})
