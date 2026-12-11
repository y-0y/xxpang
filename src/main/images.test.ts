import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { imagePathFromUrl, saveImage } from './images'

const url = (path: string) => `xxpang-img://local/${encodeURIComponent(path)}`

describe('imagePathFromUrl', () => {
  it('accepts absolute image paths only', () => {
    const png = join(tmpdir(), 'a b', '图.png')
    expect(imagePathFromUrl(url(png))).toBe(png)
    expect(imagePathFromUrl(url(join(tmpdir(), 'secret.txt')))).toBeNull()
    expect(imagePathFromUrl(url('relative/x.png'))).toBeNull()
    expect(imagePathFromUrl('xxpang-img://other/' + encodeURIComponent(png))).toBeNull()
    expect(imagePathFromUrl('https://example.com/x.png')).toBeNull()
    expect(imagePathFromUrl('xxpang-img://local/%E0%A4%A')).toBeNull()
  })
})

describe('saveImage', () => {
  let dir: string
  beforeEach(async () => {
    dir = await fs.mkdtemp(join(tmpdir(), 'xxpang-img-'))
  })
  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true })
  })

  it('creates the folder and never overwrites', async () => {
    const assets = join(dir, 'assets')
    const a = await saveImage(assets, 'shot.png', new Uint8Array([1, 2]))
    const b = await saveImage(assets, 'shot.png', new Uint8Array([3]))
    expect(a).toBe(join(assets, 'shot.png'))
    expect(b).toBe(join(assets, 'shot (2).png'))
    expect([...(await fs.readFile(a))]).toEqual([1, 2])
  })

  it('refuses names that are not images, or unsafe', async () => {
    await expect(saveImage(dir, 'x.exe', new Uint8Array([1]))).rejects.toThrow(/not an image/)
    await expect(saveImage(dir, '../x.png', new Uint8Array([1]))).rejects.toThrow()
  })
})
