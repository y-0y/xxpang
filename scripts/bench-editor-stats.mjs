// Node 22.18+ (native TypeScript). Microbenchmark only: no disk, DOM, or Electron startup.
import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import { Text } from '@codemirror/state'
import { countWords, documentWords } from '../src/renderer/src/lib/stats.ts'
import { noteTitle, noteTitleFromLines } from '../src/shared/notes.ts'
const rows = Array.from({ length: 10_000 }, (_, i) => i === 0 ? '# 读书笔记' : `条目 ${i}: 记录一段中文和 English words for my notes.`)
const doc = Text.of(rows)
const revisions = [doc]
for (let i = 0; i < 20; i++) {
  const prev = revisions.at(-1), end = prev.length
  revisions.push(prev.replace(end, end, Text.of(['x'])))
}
function median(fn) {
  fn()
  const runs = Array.from({ length: 5 }, () => {
    const start = performance.now()
    fn()
    return performance.now() - start
  }).sort((a, b) => a-b)
  return Number(runs[2].toFixed(3))
}
function editAndCount(count) {
  // The active note already has a displayed word count; each edit must create
  // a fresh tree, or cross-trial cache hits would make the edit result invalid.
  let d = doc
  for (let i=0; i<20; i++) { d = d.replace(d.length, d.length, Text.of(['x'])); count(d) }
}
documentWords(doc)
console.log(`${doc.lines} lines, ${doc.length} UTF-16 units; median of five warm runs, ms`)
for (const [operation, oldPath, newPath] of [
  ['20 cursor-only word counts', () => { for (let i=0; i<20; i++) countWords(doc.toString()) },
    () => { for (let i=0; i<20; i++) documentWords(doc) }],
  ['20 body edits: word counts', () => editAndCount(d => countWords(d.toString())),
    () => editAndCount(documentWords)],
  ['20 note title updates', () => { for (const rev of revisions.slice(1)) noteTitle(rev.toString()) },
    () => { for (const rev of revisions.slice(1)) noteTitleFromLines(rev.iterLines()) }]
]) {
  console.log(operation, { previous: median(oldPath), updated: median(newPath) })
}
assert.equal(documentWords(revisions.at(-1)), countWords(revisions.at(-1).toString()))
