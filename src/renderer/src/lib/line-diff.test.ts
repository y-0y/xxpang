import { describe, expect, it } from 'vitest'
import { diffChars, diffSequences, diffStats, sideBySide } from './line-diff'

/** Rebuilds both sides from the runs, proving the script is complete and correct. */
function replay<T>(a: T[], b: T[]): { left: T[]; right: T[] } {
  const left: T[] = []
  const right: T[] = []
  for (const run of diffSequences(a, b)) {
    if (run.kind !== 'insert') left.push(...a.slice(run.aFrom, run.aFrom + run.count))
    if (run.kind !== 'delete') right.push(...b.slice(run.bFrom, run.bFrom + run.count))
  }
  return { left, right }
}

describe('diffSequences', () => {
  it('reproduces both inputs exactly, for many random edits', () => {
    let seed = 7
    const rand = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31
    for (let round = 0; round < 300; round++) {
      const a = Array.from({ length: Math.floor(rand() * 30) }, () => 'abcde'[Math.floor(rand() * 5)])
      const b = a.slice()
      for (let e = 0; e < Math.floor(rand() * 6); e++) {
        const at = Math.floor(rand() * (b.length + 1))
        if (rand() < 0.5 && b.length) b.splice(at % b.length, 1)
        else b.splice(at, 0, 'xyz'[Math.floor(rand() * 3)])
      }
      expect(replay(a, b)).toEqual({ left: a, right: b })
    }
  })

  it('finds a minimal script', () => {
    const runs = diffSequences(['a', 'b', 'c', 'd'], ['a', 'x', 'c', 'd'])
    expect(runs.map((r) => [r.kind, r.count])).toEqual([
      ['equal', 1],
      ['delete', 1],
      ['insert', 1],
      ['equal', 2]
    ])
    expect(diffSequences([], [])).toEqual([])
    expect(diffSequences(['a'], []).map((r) => r.kind)).toEqual(['delete'])
  })
})

describe('sideBySide', () => {
  const before = '# 第三章\n更新写为 LBFGS。\n删除的一行\n结尾'
  const after = '# 第三章\n更新写为 L-BFGS 算子。\n结尾\n新增的一行'

  it('pairs changed lines and marks the changed characters', () => {
    const rows = sideBySide(before, after)
    expect(rows.map((r) => [r.kind, r.leftLine ?? null, r.rightLine ?? null])).toEqual([
      ['equal', 1, 1],
      ['change', 2, 2],
      ['delete', 3, null],
      ['equal', 4, 3],
      ['insert', null, 4]
    ])
    const changed = rows[1]
    expect(changed.left!.filter((p) => p.changed).map((p) => p.text).join('')).toBe('')
    expect(changed.right!.filter((p) => p.changed).map((p) => p.text)).toEqual(['-', ' 算子'])
    // Lines 2–3 form one contiguous change block; the added last line is another.
    expect(diffStats(rows)).toEqual({ added: 2, removed: 2, changes: 2 })
  })

  it('reports identical texts as unchanged', () => {
    expect(diffStats(sideBySide('a\nb', 'a\nb'))).toEqual({ added: 0, removed: 0, changes: 0 })
  })
})

describe('diffChars', () => {
  it('handles Chinese text and emoji without splitting characters', () => {
    const { left, right } = diffChars('收敛条件 😀 成立', '收敛准则 😀 成立')
    expect(left.filter((p) => p.changed).map((p) => p.text)).toEqual(['条件'])
    expect(right.filter((p) => p.changed).map((p) => p.text)).toEqual(['准则'])
  })

  it('stays fast on very long lines', () => {
    const a = 'x'.repeat(5000) + 'A' + 'y'.repeat(5000)
    const b = 'x'.repeat(5000) + 'B' + 'y'.repeat(5000)
    const { left } = diffChars(a, b)
    expect(left.find((p) => p.changed)?.text).toBe('A')
  })
})

describe('very different texts', () => {
  it('represents a large inserted block without spreading it into function arguments', () => {
    const before = ['head', 'tail']
    const after = ['head', ...Array<string>(200000).fill('line'), 'tail']
    expect(diffSequences(before, after)).toEqual([
      { kind: 'equal', aFrom: 0, bFrom: 0, count: 1 },
      { kind: 'insert', aFrom: 1, bFrom: 1, count: 200000 },
      { kind: 'equal', aFrom: 1, bFrom: 200001, count: 1 }
    ])
  })

  it('compares two unrelated 8000-line files quickly and completely', () => {
    const a = Array.from({ length: 8000 }, (_, i) => 'a' + i)
    const b = Array.from({ length: 8000 }, (_, i) => 'b' + i)
    const started = Date.now()
    const rows = sideBySide(['same', ...a, 'tail'].join('\n'), ['same', ...b, 'tail'].join('\n'))
    expect(Date.now() - started).toBeLessThan(3000)
    expect(rows[0].kind).toBe('equal')
    expect(rows.at(-1)?.kind).toBe('equal')
    expect(rows.filter((r) => r.leftLine).length).toBe(8002)
    expect(rows.filter((r) => r.rightLine).length).toBe(8002)
    expect(replay(a, b)).toEqual({ left: a, right: b })
  })
})
