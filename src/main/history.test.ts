import { createHash } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { HistoryStore } from './history'

let dir: string
let clock: number
let store: HistoryStore
const DOC = 'E:\\论文\\第三章.md'
const MIN = 60 * 1000

async function texts(path = DOC): Promise<string[]> {
  const list = await store.list(path)
  return Promise.all(list.map((entry) => store.read(path, entry.id)))
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'xxpang-history-'))
  clock = 1_700_000_000_000
  store = new HistoryStore(dir, () => clock)
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe('HistoryStore', () => {
  it('keeps the starting version and merges quick autosaves', async () => {
    await store.record(DOC, '原稿', '改1')
    clock += 2000
    await store.record(DOC, '改1', '改2')
    clock += 2000
    await store.record(DOC, '改2', '改3')
    expect(await texts()).toEqual(['改3', '原稿'])
  })

  it('starts a new snapshot after ten minutes', async () => {
    await store.record(DOC, '原稿', 'A')
    clock += 11 * MIN
    await store.record(DOC, 'A', 'B')
    clock += MIN
    await store.record(DOC, 'B', 'C')
    expect(await texts()).toEqual(['C', 'A', '原稿'])
  })

  it('records an outside change as a new starting point', async () => {
    await store.record(DOC, '原稿', 'A')
    clock += MIN
    // The file changed on disk meanwhile (another editor), then we saved over it.
    await store.record(DOC, '别处改过', 'B')
    expect(await texts()).toEqual(['B', '别处改过', 'A', '原稿'])
  })

  it('skips saves that change nothing and new files without a previous text', async () => {
    await store.record(DOC, null, '新文件')
    clock += MIN
    await store.record(DOC, '新文件', '新文件')
    expect(await texts()).toEqual(['新文件'])
  })

  it('keeps documents apart, ignoring path case on Windows', async () => {
    await store.record(DOC, '甲', '乙')
    await store.record('E:\\论文\\第四章.md', '丙', '丁')
    expect(await texts('E:\\论文\\第四章.md')).toEqual(['丁', '丙'])
    if (process.platform === 'win32') expect(await texts(DOC.toUpperCase())).toEqual(['乙', '甲'])
  })

  it('serializes concurrent saves and caps the number of snapshots', async () => {
    const saves = []
    for (let i = 0; i < 120; i++) {
      clock += 11 * MIN
      saves.push(store.record(DOC, i === 0 ? '原稿' : `v${i - 1}`, `v${i}`))
    }
    await Promise.all(saves)
    const list = await store.list(DOC)
    expect(list).toHaveLength(100)
    expect(await store.read(DOC, list[0].id)).toBe('v119')
    expect(list.every((entry, i) => i === 0 || entry.time < list[i - 1].time)).toBe(true)
  })

  it('moves saved versions to the new name and keeps reused paths separate across restarts', async () => {
    const old = join(dir, 'notes', '第一版.md')
    const target = join(dir, 'notes', '终稿.md')
    await store.record(old, '甲', '乙')
    await store.retarget(old, target)
    store = new HistoryStore(dir, () => clock)
    expect(await texts(target)).toEqual(['乙', '甲'])
    expect(await texts(old)).toEqual([])
    await store.record(old, null, '新文档')
    expect(await texts(old)).toEqual(['新文档'])
    expect(await texts(target)).toEqual(['乙', '甲'])
  })

  it('rebases descendants but not a similarly named sibling; pending saves stay ordered', async () => {
    const old = join(dir, '课件')
    const target = join(dir, '备份', '课件')
    const nested = join('一章', '笔记.md')
    const unrelated = join(dir, '课件2', nested)
    const operations = [
      store.record(join(old, nested), null, 'first'),
      store.record(join(old, '提纲.md'), null, 'outline'),
      store.record(unrelated, null, 'untouched'),
      store.retarget(old, target, true)
    ]
    clock += 11 * MIN
    operations.push(store.record(join(target, nested), 'first', 'second'))
    await Promise.all(operations)
    expect(await texts(join(target, nested))).toEqual(['second', 'first'])
    expect(await texts(join(target, '提纲.md'))).toEqual(['outline'])
    expect(await texts(join(old, nested))).toEqual([])
    expect(await texts(unrelated)).toEqual(['untouched'])
    await store.retarget(target, old, true) // undo
    expect(await texts(join(old, nested))).toEqual(['second', 'first'])
    expect(await texts(join(target, nested))).toEqual([])
  })

  it('keeps both timelines at a reused destination even when snapshot ids collide', async () => {
    const a = join(dir, 'a.md'), b = join(dir, 'b.md')
    await store.record(a, 'source before', 'source after')
    await store.record(b, 'target before', 'target after')
    const originalDest = await store.list(b)
    await store.retarget(a, b)
    expect((await texts(b)).sort()).toEqual(['source after', 'source before', 'target after', 'target before'])
    expect(await texts(a)).toEqual([])
    expect(await store.read(b, originalDest[0].id)).toBe('target after')
    await store.retarget(a, b) // repeat does not duplicate or clear data
    expect(await store.list(b)).toHaveLength(4)
  })

  it('does not replace an existing destination index or discard the source if migration fails', async () => {
    const a = join(dir, 'source.md'), b = join(dir, 'dest.md')
    await store.record(a, 'old', 'new')
    await store.record(b, null, 'destination body')
    const key = process.platform === 'win32' ? a.toLowerCase() : a
    const bucket = createHash('sha1').update(key).digest('hex').slice(0, 20)
    const [missing, surviving] = await store.list(a)
    await rm(join(dir, bucket, missing.id + '.txt'))
    await expect(store.retarget(a, b)).rejects.toThrow()
    expect(await texts(b)).toEqual(['destination body'])
    expect(await store.read(a, surviving.id)).toBe('old')
    expect(await store.list(a)).toHaveLength(2)
  })

  it('rejects odd snapshot ids', async () => {
    await expect(store.read(DOC, '../secret')).rejects.toThrow()
  })
})
