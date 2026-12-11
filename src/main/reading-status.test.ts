import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ReadingStatusStore } from './reading-status'
import { readingStatusKey } from '../shared/reading-status'

let dir: string
let store: ReadingStatusStore

const key = (path: string) => readingStatusKey(path, process.platform === 'win32')

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'xxpang-reading-status-'))
  store = new ReadingStatusStore(dir)
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe('reading status storage', () => {
  it('persists manual marks from concurrent windows and lets a mark be cleared', async () => {
    const a = join(dir, 'a.md'), b = join(dir, 'b.pdf')
    expect(await store.list()).toEqual({})
    await Promise.all([store.set(a, 'unread'), store.set(b, 'reading')])
    await store.set(a, 'done')
    expect(await new ReadingStatusStore(dir).list()).toEqual({ [key(a)]: 'done', [key(b)]: 'reading' })
    await store.set(a, null)
    expect(await new ReadingStatusStore(dir).list()).toEqual({ [key(b)]: 'reading' })
  })

  it('follows a move of a folder and removes only entries under the trashed path', async () => {
    const before = join(dir, 'Papers'), after = join(dir, 'Archive')
    const unrelated = join(dir, 'Papers2', 'keep.md')
    await store.set(join(before, 'nested', 'a.pdf'), 'done')
    await store.set(unrelated, 'reading')
    await store.retarget(before, after)
    expect(await store.list()).toEqual({ [key(join(after, 'nested', 'a.pdf'))]: 'done', [key(unrelated)]: 'reading' })
    await store.retarget(after, null)
    expect(await store.list()).toEqual({ [key(unrelated)]: 'reading' })
  })
})
