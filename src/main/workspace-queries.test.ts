import { mkdir, mkdtemp, rename, rm, utimes, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { SearchIndex } from './search'
import { GraphBuilder } from './graph'
import { WorkspaceQueries } from './workspace-queries'

let root: string
beforeEach(async () => { root = await mkdtemp(join(tmpdir(), 'xxpang-incremental-')) })
afterEach(async () => { await rm(root, { recursive: true, force: true }) })

it('reuses unchanged bodies across keywords and picks up edits, additions, renames and removals without watcher events', async () => {
  const index = new SearchIndex()
  const a = join(root, 'a.md'), b = join(root, 'b.txt'), c = join(root, 'c.md')
  await writeFile(a, 'Hello\nxoxo')
  await writeFile(b, 'hello')
  expect((await index.scan(root, 'hello')).hits).toHaveLength(2)
  expect(index.reads).toBe(2)
  expect((await index.scan(root, 'Hello')).hits.map(h => h.path)).toEqual([a])
  expect(index.reads).toBe(2)
  const stamp = new Date(1700000000000)
  await utimes(a, stamp, stamp)
  await index.scan(root, 'nope')
  const reads = index.reads
  await writeFile(a, 'xxxxx\nnew!')
  await utimes(a, stamp, stamp)
  expect((await index.scan(root, 'new!')).hits.map(h => [h.path, h.line, h.column])).toEqual([[a, 2, 0]])
  expect(index.reads - reads).toBe(1)
  await rename(a, c)
  await rm(b)
  expect((await index.scan(root, 'new!')).hits.map(h => h.path)).toEqual([c])
  await writeFile(a, 'new!')
  expect((await index.scan(root, 'new!', [c])).hits.map(h => h.path)).toEqual([a])
})

it('still produces complete results when the entire workspace cannot fit in cache', async () => {
  const index = new SearchIndex(1)
  await writeFile(join(root, 'one.md'), '文档 abc')
  const first = await index.scan(root, '文档')
  expect(first.hits).toHaveLength(1)
  expect(await index.scan(root, '文档')).toEqual(first)
  expect(index.reads).toBe(2)
})

it('does not repeatedly read invalid text but discovers its later conversion to UTF-8', async () => {
  const index = new SearchIndex(), file = join(root, 'binary.md')
  await writeFile(file, Buffer.from([0, 255]))
  expect((await index.scan(root, 'x')).files).toBe(0)
  expect((await index.scan(root, 'y')).hits).toEqual([])
  expect(index.reads).toBe(1)
  await writeFile(file, '有效')
  expect((await index.scan(root, '有效')).hits.map(h => h.path)).toEqual([file])
  expect(index.reads).toBe(2)
})

it('shares parsed backlink candidates with graphs, without caching a resolved target forever', async () => {
  const graph = new GraphBuilder()
  const dir = join(root, 'notes'); await mkdir(dir)
  const target = join(root, '目标.md'), source = join(dir, 'source.md'), nearer = join(dir, '目标.md')
  await writeFile(target, '')
  await writeFile(source, '# 引用\n\n看 [[目标]]\n')
  const line = { path: source, line: 3, text: '看 [[目标]]' }
  expect(await graph.backlinks(root, target)).toEqual([line])
  expect(graph.reads).toBe(1)
  expect(await graph.backlinks(root, target)).toEqual([line])
  expect(graph.reads).toBe(1)
  await graph.build(root)
  const after = graph.reads
  await writeFile(nearer, '')
  expect(await graph.backlinks(root, nearer)).toEqual([line])
  expect(graph.reads).toBe(after)
  expect(await graph.backlinks(root, target)).toEqual([])
  await writeFile(source, '没有引用')
  expect(await graph.backlinks(root, nearer)).toEqual([])
})

it('cancels obsolete work and rejects late requests for an old or closed workspace', async () => {
  const service = new WorkspaceQueries()
  const second = join(root, 'second')
  await mkdir(second)
  await writeFile(join(second, 'data.md'), 'current')
  service.switchTo(root)
  const abandoned = expect(service.find(root, 'old', [], 'a')).rejects.toThrow()
  service.switchTo(second)
  const first = expect(service.find(second, 'old', [], 'b')).rejects.toThrow()
  const latest = service.find(second, 'current', [], 'c')
  service.cancelSearch('b')
  await expect(service.find(root, 'late', [], 'd')).rejects.toThrow('Workspace changed')
  await Promise.all([abandoned, first, expect(latest).resolves.toMatchObject({files: 1})])
  const canceled = expect(service.find(second, 'x', [], 'e')).rejects.toThrow()
  service.cancelSearch('e')
  await canceled
  service.switchTo(null)
  await expect(service.build(second)).rejects.toThrow('Workspace changed')
})
