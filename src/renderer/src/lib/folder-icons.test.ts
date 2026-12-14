import { describe, expect, it } from 'vitest'
import { contrastRatio } from '../theme/color'
import { THEMES } from '../theme/themes'
import {
  dropFolderIcons,
  FOLDER_GLYPHS,
  FOLDER_ICONS,
  matchFolderIcons,
  PLAIN_FOLDER,
  folderIconColor,
  normalizeFolderIcons,
  pickFolderIcon,
  rebaseFolderIcons
} from '../../../shared/folder-icons'

/** A repeatable stand-in for Math.random. */
function seeded(seed: number): () => number {
  let s = seed
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646
}

describe('folder icon designs', () => {
  it('offer 20 distinct designs, each with its own glyph', () => {
    expect(FOLDER_ICONS).toHaveLength(20)
    expect(new Set(FOLDER_ICONS.map((d) => d.id)).size).toBe(20)
    for (const design of FOLDER_ICONS) expect((FOLDER_GLYPHS as Record<string, readonly string[]>)[design.id]?.length, design.id).toBeGreaterThan(0)
  })

  it('use colors that stand out on every sidebar (3:1 for icons)', () => {
    for (const theme of THEMES) {
      for (const design of FOLDER_ICONS) {
        const color = folderIconColor(design, theme.dark)
        expect(contrastRatio(color, theme.sidebar), `${design.id} on ${theme.id}`).toBeGreaterThanOrEqual(3)
      }
    }
  })

  it('spread over many hues, not one family', () => {
    expect(new Set(FOLDER_ICONS.map((d) => d.hue)).size).toBeGreaterThanOrEqual(10)
  })
})

describe('pickFolderIcon', () => {
  it('never repeats a sibling while designs are left', () => {
    const random = seeded(7)
    const taken: string[] = []
    for (let i = 0; i < 20; i++) taken.push(pickFolderIcon(taken, random))
    expect(new Set(taken).size).toBe(20)
  })

  it('reuses the least-used designs once all 20 are taken', () => {
    const all = FOLDER_ICONS.map((d) => d.id)
    const siblings = [...all, ...all.slice(1)] // the first design is used once, the rest twice
    expect(pickFolderIcon(siblings, seeded(3))).toBe(all[0])
  })

  it('is random: different seeds give different picks', () => {
    const picks = new Set(Array.from({ length: 12 }, (_, i) => pickFolderIcon([], seeded((i + 1) * 104729))))
    expect(picks.size).toBeGreaterThan(4)
  })
})

describe('folder icon map', () => {
  const map = { 'c:\\v\\a': 'book', 'c:\\v\\a\\sub': 'code', 'c:\\v\\ab': 'star' }

  it('follows a renamed or moved folder and its subfolders', () => {
    expect(rebaseFolderIcons(map, 'C:\\v\\a', 'C:\\v\\x')).toEqual({ 'c:\\v\\x': 'book', 'c:\\v\\x\\sub': 'code', 'c:\\v\\ab': 'star' })
  })

  it('prefers the user choice when tree refresh discovers the destination before the rename finishes', () => {
    const stale = normalizeFolderIcons({ '/vault/old': 'pen', '/vault/new': 'book' })
    expect(Object.values(rebaseFolderIcons(stale, '/vault/old', '/vault/new'))).toEqual(['pen'])
  })

  it('forgets a deleted folder and its subfolders', () => {
    expect(dropFolderIcons(map, 'C:\\v\\a')).toEqual({ 'c:\\v\\ab': 'star' })
  })

  it('keeps only known designs on absolute paths when loading', () => {
    expect(normalizeFolderIcons({ 'C:\\v\\a': 'book', 'relative\\x': 'book', 'c:\\v\\b': 'nope', 'c:\\v\\c': 5 })).toEqual({ 'c:\\v\\a': 'book' })
    expect(normalizeFolderIcons('junk')).toEqual({})
  })
})

describe('folder icon chooser', () => {
  it('searches Chinese, category, or English id without changing document state', () => {
    expect(matchFolderIcons('书本').map((d) => d.id)).toEqual(['book'])
    expect(matchFolderIcons('  BOOK  ', '学习工作').map((d) => d.id)).toEqual(['book'])
    expect(matchFolderIcons('BOOK', '生活收藏')).toEqual([])
    expect(matchFolderIcons('生活收藏')).toEqual(matchFolderIcons('', '生活收藏'))
    expect(matchFolderIcons('')).toHaveLength(20)
  })

  it('random preview never repeats the previous draft even with crowded siblings', () => {
    const except = 'star'
    expect(pickFolderIcon(FOLDER_ICONS.filter(d => d.id !== except).map(d => d.id), () => 0, except)).not.toBe(except)
  })

  it('honors an explicit reset through normalization and moving the parent', () => {
    const map = normalizeFolderIcons({ '/vault/Notes/sub': PLAIN_FOLDER, '/vault/Notes': 'book', '/vault/bad': 'unknown' })
    expect(rebaseFolderIcons(map, '/vault/Notes', '/vault/Research')).toEqual({ '\\vault\\research': 'book', '\\vault\\research\\sub': PLAIN_FOLDER })
  })
})
