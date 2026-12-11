import { describe, expect, it } from 'vitest'
import { CJK_FONTS, codeStack, LATIN_FONTS, MONO_FONTS, readFonts, textStack } from './fonts'
import { DEFAULT_SETTINGS } from './settings'

describe('font presets', () => {
  it('offers eight Chinese and nine English fonts, four code fonts that ship with Windows, the system default first', () => {
    for (const [list, size] of [[CJK_FONTS, 8], [LATIN_FONTS, 9], [MONO_FONTS, 4]] as const) {
      expect(list).toHaveLength(size)
      expect(list[0].id).toBe('system')
      expect(new Set(list.map((f) => f.id)).size).toBe(size)
    }
    expect(MONO_FONTS.map((f) => f.label)).toEqual(['系统默认', 'Cascadia Mono', 'Consolas', 'Lucida Console'])
  })

  it('puts the English font before the Chinese one, so Latin letters use it and Han characters fall through', () => {
    expect(textStack('georgia', 'kaiti')).toBe('Georgia, KaiTi, "楷体", STKaiti, "Kaiti SC", serif')
    expect(textStack('comic-sans', 'kaiti')).toBe('"Comic Sans MS", KaiTi, "楷体", STKaiti, "Kaiti SC", serif')
    expect(textStack('arial', 'yahei-like-missing' as never)).toBe(textStack('arial', 'system'))
    expect(textStack('arial', 'noto-sans').endsWith('sans-serif')).toBe(true)
  })

  it('gives code the chosen Chinese font for comments, then monospace', () => {
    expect(codeStack('consolas', 'simsun')).toBe('Consolas, SimSun, "宋体", "Songti SC", monospace')
  })

  it('defaults to the system fonts', () => {
    expect(DEFAULT_SETTINGS.fontFamily).toBe(textStack('system', 'system'))
    expect(DEFAULT_SETTINGS.codeFontFamily).toBe(codeStack('system', 'system'))
  })

  it('reads the choice back from any stack it built', () => {
    for (const latin of LATIN_FONTS) {
      for (const cjk of CJK_FONTS) {
        expect(readFonts(textStack(latin.id, cjk.id), codeStack('system', cjk.id))).toEqual({ latin: latin.id, cjk: cjk.id, mono: 'system' })
      }
    }
    for (const mono of MONO_FONTS) expect(readFonts(DEFAULT_SETTINGS.fontFamily, codeStack(mono.id, 'system')).mono).toBe(mono.id)
  })

  it('recognizes the previous default stacks', () => {
    const oldText = '-apple-system, "SF Pro Text", "Segoe UI Variable Text", "Segoe UI", "PingFang SC", "Microsoft YaHei UI", sans-serif'
    const oldCode = '"SF Mono", "Cascadia Code", "JetBrains Mono", Consolas, "Microsoft YaHei UI", monospace'
    expect(readFonts(oldText, oldCode)).toEqual({ latin: 'system', cjk: 'system', mono: 'system' })
  })

  it('reports hand-written stacks it did not build as custom (null)', () => {
    expect(readFonts('"Trebuchet MS", sans-serif', 'Menlo, monospace')).toEqual({ latin: null, cjk: null, mono: null })
  })
})
