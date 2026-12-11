/**
 * Font choices for Settings › 编辑器 › 字体: Chinese and English fonts that
 * ship with Windows or macOS or are commonly installed, and code fonts that
 * ship with Windows. They are stored as the plain CSS stacks `fontFamily` and
 * `codeFontFamily` (hand-editable in settings.yaml); the English font comes
 * first, so Latin letters use it and Han characters fall through to the
 * Chinese font, which code also uses for its comments.
 */

export interface FontPreset {
  id: string
  /** Shown in Settings, set in the font itself. */
  label: string
  /** CSS font-family list, alternatives for other systems after the first. */
  family: string
  /** Generic family closing a Chinese stack. */
  generic?: 'serif' | 'sans-serif'
}

export const CJK_FONTS: readonly FontPreset[] = [
  { id: 'system', label: '系统默认', family: '"PingFang SC", "Microsoft YaHei UI", "Microsoft YaHei"', generic: 'sans-serif' },
  { id: 'dengxian', label: '等线', family: 'DengXian, "等线"', generic: 'sans-serif' },
  { id: 'noto-sans', label: '思源黑体', family: '"Noto Sans SC", "Source Han Sans SC", "思源黑体"', generic: 'sans-serif' },
  { id: 'noto-serif', label: '思源宋体', family: '"Noto Serif SC", "Source Han Serif SC", "思源宋体"', generic: 'serif' },
  { id: 'simsun', label: '宋体', family: 'SimSun, "宋体", "Songti SC"', generic: 'serif' },
  { id: 'simhei', label: '黑体', family: 'SimHei, "黑体", "Heiti SC"', generic: 'sans-serif' },
  { id: 'kaiti', label: '楷体', family: 'KaiTi, "楷体", STKaiti, "Kaiti SC"', generic: 'serif' },
  { id: 'fangsong', label: '仿宋', family: 'FangSong, "仿宋", STFangsong', generic: 'serif' }
]

export const LATIN_FONTS: readonly FontPreset[] = [
  { id: 'system', label: '系统默认', family: '-apple-system, "SF Pro Text", "Segoe UI Variable Text", "Segoe UI"' },
  { id: 'arial', label: 'Arial', family: 'Arial' },
  { id: 'calibri', label: 'Calibri', family: 'Calibri' },
  { id: 'verdana', label: 'Verdana', family: 'Verdana' },
  { id: 'georgia', label: 'Georgia', family: 'Georgia' },
  { id: 'times', label: 'Times New Roman', family: '"Times New Roman"' },
  { id: 'palatino', label: 'Palatino', family: '"Palatino Linotype", Palatino' },
  { id: 'cascadia', label: 'Cascadia Code', family: '"Cascadia Code"' },
  { id: 'comic-sans', label: 'Comic Sans MS', family: '"Comic Sans MS"' }
]

export const MONO_FONTS: readonly FontPreset[] = [
  { id: 'system', label: '系统默认', family: '"SF Mono", "Cascadia Code", Consolas' },
  { id: 'cascadia-mono', label: 'Cascadia Mono', family: '"Cascadia Mono"' },
  { id: 'consolas', label: 'Consolas', family: 'Consolas' },
  { id: 'lucida', label: 'Lucida Console', family: '"Lucida Console"' }
]

/** Family names of a CSS font-family list, unquoted. */
export function familyNames(stack: string): string[] {
  return stack
    .split(',')
    .map((name) => name.trim().replace(/^["']|["']$/g, ''))
    .filter(Boolean)
}

function preset(list: readonly FontPreset[], id: string): FontPreset {
  return list.find((font) => font.id === id) ?? list[0]
}

const primary = (font: FontPreset) => familyNames(font.family)[0]

/** Stack for document text: the English font, then the Chinese one. */
export function textStack(latin: string, cjk: string): string {
  const han = preset(CJK_FONTS, cjk)
  return `${preset(LATIN_FONTS, latin).family}, ${han.family}, ${han.generic}`
}

/** Stack for code: the code font, then the Chinese font for comments. */
export function codeStack(mono: string, cjk: string): string {
  return `${preset(MONO_FONTS, mono).family}, ${preset(CJK_FONTS, cjk).family}, monospace`
}

export interface FontChoice {
  /** null: a stack this picker did not build (hand-edited in settings.yaml). */
  latin: string | null
  cjk: string | null
  mono: string | null
}

/** The presets behind the saved stacks. */
export function readFonts(text: string, code: string): FontChoice {
  const names = familyNames(text)
  const codeNames = familyNames(code)
  const cjk = names.map((name) => CJK_FONTS.find((font) => primary(font) === name)).find(Boolean)
  return {
    latin: LATIN_FONTS.find((font) => primary(font) === names[0])?.id ?? null,
    cjk: cjk?.id ?? null,
    mono: MONO_FONTS.find((font) => primary(font) === codeNames[0])?.id ?? null
  }
}
