import { describe, expect, it } from 'vitest'
import { fuzzyMatchAliases } from './fuzzy'

describe('localized palette search', () => {
  const label = '另存为…', aliases = ['File: Save As…', 'Save As…', 'file.saveAs', '文件 另存为…']
  it('highlights matches against the visible title', () => {
    expect(fuzzyMatchAliases('存为', label, aliases)?.indices).toEqual([1, 2])
  })
  it.each(['save as', 'FILE: SAVE AS', 'file.saveAs', '文件另存'])('finds %s without highlighting unrelated Chinese characters', q => {
    expect(fuzzyMatchAliases(q, label, aliases)?.indices).toEqual([])
  })
  it('keeps ordinary unmatched items out of the list', () => {
    expect(fuzzyMatchAliases('save', '另存为…')).toBeNull()
  })
})
