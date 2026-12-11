import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { searchFolder } from './search'

let root: string

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'xxpang-search-'))
  await mkdir(join(root, '算法章节', 'sub'), { recursive: true })
  await writeFile(join(root, '算法章节', '第三章.md'), '﻿# 第三章\n更新写为 LBFGS 迭代。\n\\(\\epsilon_Z\\) 收敛。\n')
  await writeFile(join(root, '算法章节', 'sub', 'notes.txt'), 'lbfgs 备注\n')
  await writeFile(join(root, 'figure.png'), 'LBFGS inside a binary name')
  await writeFile(join(root, 'open.md'), 'LBFGS (saved copy)\n')
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

describe('searchFolder', () => {
  it('searches text files in every subfolder, skipping other files', async () => {
    const result = await searchFolder(root, 'lbfgs')
    expect(result.hits.map((h) => [h.path.slice(root.length + 1).replace(/\\/g, '/'), h.line])).toEqual([
      ['open.md', 1],
      ['算法章节/sub/notes.txt', 1],
      ['算法章节/第三章.md', 2]
    ])
    expect(result.files).toBe(3)
    expect(result.truncated).toBe(false)
  })

  it('finds LaTeX source and ignores files the renderer searches itself', async () => {
    const result = await searchFolder(root, '\\epsilon_Z', [join(root, 'open.md')])
    expect(result.hits).toHaveLength(1)
    expect(result.hits[0].line).toBe(3)
    expect((await searchFolder(root, 'LBFGS', [join(root, 'open.md')])).hits.some((h) => h.path.endsWith('open.md'))).toBe(false)
  })

  it('returns nothing for an empty query', async () => {
    expect(await searchFolder(root, '   ')).toEqual({ hits: [], truncated: false, files: 0 })
  })

  it('searches MDX and reports that a file has more hits than are shown', async () => {
    const path = join(root, 'many.mdx')
    await writeFile(path, 'unique-payload\n'.repeat(201))
    const result = await searchFolder(root, 'unique-payload')
    expect(result.hits).toHaveLength(200)
    expect(result.hits.every((hit) => hit.path === path)).toBe(true)
    expect(result.truncated).toBe(true)
  })
})
