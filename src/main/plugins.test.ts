import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { isPackaged: false, getAppPath: () => '' }, session: {}, shell: {} }))

const { readPdfFile, resolvePdfAsset } = await import('./plugins')

describe('resolvePdfAsset', () => {
  const root = join('C:', 'assets')

  it('maps known pdf.js asset folders', () => {
    expect(resolvePdfAsset(root, 'xxpang-asset://pdfjs/cmaps/UniGB-UCS2-H.bcmap')).toBe(join(root, 'cmaps', 'UniGB-UCS2-H.bcmap'))
    expect(resolvePdfAsset(root, 'xxpang-asset://pdfjs/standard_fonts/FoxitSans.pfb')).toBe(
      join(root, 'standard_fonts', 'FoxitSans.pfb')
    )
  })

  it('refuses anything outside them', () => {
    expect(resolvePdfAsset(root, 'xxpang-asset://pdfjs/../package.json')).toBeNull()
    expect(resolvePdfAsset(root, 'xxpang-asset://pdfjs/cmaps/..%2F..%2Fsecret')).toBeNull()
    expect(resolvePdfAsset(root, 'xxpang-asset://pdfjs/cmaps/a/b.bcmap')).toBeNull()
    expect(resolvePdfAsset(root, 'xxpang-asset://pdfjs/build/pdf.mjs')).toBeNull()
    expect(resolvePdfAsset(root, 'xxpang-asset://other/cmaps/x.bcmap')).toBeNull()
    expect(resolvePdfAsset(root, 'xxpang-asset://pdfjs/cmaps/.hidden')).toBeNull()
    expect(resolvePdfAsset(root, 'not a url')).toBeNull()
  })
})

describe('readPdfFile', () => {
  let dir: string
  beforeEach(async () => {
    dir = await fs.mkdtemp(join(tmpdir(), 'xxpang-pdf-'))
  })
  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true })
  })

  it('reads PDF bytes', async () => {
    const file = join(dir, 'a.PDF')
    await fs.writeFile(file, '%PDF-1.7\n')
    expect(Buffer.from(await readPdfFile(file)).toString()).toBe('%PDF-1.7\n')
  })

  it('only reads .pdf files', async () => {
    const file = join(dir, 'notes.md')
    await fs.writeFile(file, '# hi')
    await expect(readPdfFile(file)).rejects.toMatchObject({ code: 'EINVAL' })
  })

  it('reports a missing file as not found', async () => {
    await expect(readPdfFile(join(dir, 'gone.pdf'))).rejects.toMatchObject({ code: 'ENOENT' })
  })
})
