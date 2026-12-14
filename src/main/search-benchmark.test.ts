import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { expect, it } from 'vitest'
import { SearchIndex } from './search'

// Reproducible local I/O benchmark: XXPANG_BENCH=1 npx vitest run src/main/search-benchmark.test.ts
it.skipIf(process.env.XXPANG_BENCH !== '1')('records file-body reads across a 5,000-note workspace', async () => {
  const root = await mkdtemp(join(tmpdir(), 'xxpang-search-benchmark-'))
  const count = 5000
  const index = new SearchIndex()
  const path = (i: number) => join(root, `note-${i}.md`)
  try {
    for (let batch = 0; batch < count; batch += 32) {
      await Promise.all(Array.from({length: Math.min(32, count - batch)}, (_, i) => {
        const n = batch + i
        return writeFile(path(n), '# 数据集 ' + n + '\n本地 Markdown 笔记正文。\n'.repeat(12) + (n === 123 ? 'cold-marker warm-marker' : ''))
      }))
    }
    const rows: { stage: string; bodyReads: number; ms: number }[] = []
    const measure = async (stage: string, keyword: string, expected: number) => {
      const before = index.reads, start = performance.now()
      const result = await index.scan(root, keyword)
      rows.push({ stage, bodyReads: index.reads - before, ms: Math.round(performance.now() - start) })
      expect(result.files).toBe(count)
      expect(result.hits.map(h => h.path)).toEqual([path(expected)])
    }
    await measure('cold', 'cold-marker', 123)
    await measure('warm, another keyword', 'warm-marker', 123)
    await writeFile(path(13), 'changed-marker')
    await measure('one changed file', 'changed-marker', 13)
    console.table(rows)
    expect(rows.map(r => r.bodyReads)).toEqual([count, 0, 1])
  } finally { await rm(root, { recursive: true, force: true }) }
}, 120000)
