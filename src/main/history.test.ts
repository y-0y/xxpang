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

  it('rejects odd snapshot ids', async () => {
    await expect(store.read(DOC, '../secret')).rejects.toThrow()
  })
})
