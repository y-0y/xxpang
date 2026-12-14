import { beforeEach, afterEach, describe, expect, it } from 'vitest'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { DraftStore } from './drafts'
import { MAX_DRAFT_BYTES, type DraftContent } from '../shared/drafts'

let dir: string
const doc: DraftContent = { title: '例子.md', text: '未保存🌱', sourcePath: 'C:/work/例子.md', markdown: true, eol: '\r\n', bom: true }
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'xxpang-journal-')) })
afterEach(async () => { await rm(dir, { recursive: true, force: true }) })
describe('private recovery journal', () => {
  it('scopes keys to window and launch, including identical tab keys and paths', async () => {
    const first = new DraftStore(dir), tab = randomUUID()
    await first.put(1, tab, doc)
    await first.put(2, tab, { ...doc, text: 'window two' })
    const [live] = await readdir(dir)
    expect(await first.list()).toEqual([])
    await expect(first.read(live)).rejects.toThrow()
    await expect(first.discard(live)).rejects.toThrow()
    await first.clearWindow(1)
    const next = new DraftStore(dir), [saved] = await next.list()
    expect(saved).toMatchObject({ title: doc.title, sourcePath: doc.sourcePath })
    expect(saved).not.toHaveProperty('text')
    expect(saved.savedAt).toBeGreaterThan(0)
    expect((await next.read(saved.id)).text).toBe('window two')
    await expect(next.discard('../not-a-draft')).rejects.toThrow()
    await expect(next.put(1, '../not-a-tab', doc)).rejects.toThrow()
  })
  it('adopts into a fresh key without overwrite; an empty dirty buffer can survive two restarts', async () => {
    const first = new DraftStore(dir), second = new DraftStore(dir), third = new DraftStore(dir)
    const tab = randomUUID(), scratch: DraftContent = { ...doc, sourcePath: null, text: '' }
    await first.put(3, tab, scratch)
    const [old] = await second.list()
    await second.put(3, tab, doc)
    await expect(second.adopt(old.id, 3, tab)).rejects.toThrow()
    expect(await second.read(old.id)).toMatchObject(scratch)
    await second.clear(3, tab)
    await second.adopt(old.id, 3, tab)
    expect(await second.list()).toEqual([])
    const [pending] = await third.list()
    expect(await third.read(pending.id)).toMatchObject(scratch)
    await third.discard(pending.id)
    expect(await third.list()).toEqual([])
  })
  it('never evicts the last good checkpoint on oversize or invalid data', async () => {
    const first = new DraftStore(dir), tab = randomUUID()
    await first.put(1, tab, doc)
    await expect(first.put(1, tab, { ...doc, text: '汉'.repeat(Math.ceil(MAX_DRAFT_BYTES / 3)) })).rejects.toThrow()
    await expect(first.put(1, tab, { ...doc, eol: 'bad' as '\n' })).rejects.toThrow()
    const second = new DraftStore(dir), [saved] = await second.list()
    expect(await second.read(saved.id)).toMatchObject(doc)
  })
  it('enforces a count ceiling, allows updating at the limit, preserves FIFO put/clear', async () => {
    const store = new DraftStore(dir), keys = Array.from({ length: 64 }, () => randomUUID())
    await Promise.all(keys.map(key => store.put(2, key, doc)))
    await expect(store.put(2, randomUUID(), doc)).rejects.toThrow(/64/)
    await Promise.all([store.put(2, keys[0], { ...doc, text: 'newer' }), store.clear(2, keys[0])])
    expect(await readdir(dir)).toHaveLength(63)
  })
  it('cleans recognizable interrupted temp files but never unrelated files; corrupt entries can be discarded', async () => {
    const old = randomUUID(), name = old + '.1.' + randomUUID() + '.json'
    const temp = '.' + old + '.' + randomUUID() + '.tmp'
    await writeFile(join(dir, temp), 'interrupted')
    await writeFile(join(dir, 'unrelated.tmp'), 'keep')
    await writeFile(join(dir, name), '{')
    const s = new DraftStore(dir)
    expect(await s.list()).toEqual([{ id: name, title: '无法读取的草稿', sourcePath: null, savedAt: 0 }])
    expect(await readdir(dir)).not.toContain(temp)
    expect(await readFile(join(dir, 'unrelated.tmp'), 'utf8')).toBe('keep')
    await expect(s.read(name)).rejects.toThrow()
    await s.discard(name)
    expect(await s.list()).toEqual([])
  })
})
