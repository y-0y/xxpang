/**
 * Folder icons: every folder gets one of 20 cut-paper symbols, each in
 * its own soft color. A folder receives a random design the first time it
 * shows up (opened, created or dragged in), avoiding designs its sibling
 * folders already use, and keeps it after that: the choice is saved in the
 * session, keyed by folder path, and follows renames and moves.
 */

export interface FolderIconDesign {
  /** Also the glyph's name in FOLDER_GLYPHS. */
  id: FolderGlyph
  /** OKLCH hue of the icon's color. */
  hue: number
}

/** 24x24 stroke paths in the app's icon style (components/Icon.svelte). */
export const FOLDER_GLYPHS = {
  book: ['M5 5.5A1.5 1.5 0 0 1 6.5 4H19v14H6.5A1.5 1.5 0 0 0 5 19.5z', 'M5 19.5A1.5 1.5 0 0 0 6.5 21H19v-3', 'M9 8h6'],
  bulb: ['M9 18h6', 'M10 21h4', 'M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V16h5v-.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3z'],
  flask: ['M9.5 3h5', 'M10 3v6l-5 9a2 2 0 0 0 1.8 3h10.4a2 2 0 0 0 1.8-3l-5-9V3', 'M7.5 15h9'],
  code: ['M8.5 8L4.5 12l4 4', 'M15.5 8l4 4-4 4', 'M13.5 5.5l-3 13'],
  palette: [
    'M12 3.5a8.5 8.5 0 1 0 0 17c1.2 0 1.8-.9 1.4-1.9-.5-1.1.3-2.1 1.4-2.1H17a3.5 3.5 0 0 0 3.5-3.5c0-5-3.8-9.5-8.5-9.5z',
    'M8 10.5h.01',
    'M11 7.5h.01',
    'M15 8.5h.01'
  ],
  music: ['M9 18V5.5l11-2V16', 'M9 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z', 'M20 16a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z'],
  camera: [
    'M4 8.5A1.5 1.5 0 0 1 5.5 7H8l1.5-2h5L16 7h2.5A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z',
    'M12 9.5a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7z'
  ],
  globe: [
    'M12 3.5a8.5 8.5 0 1 1 0 17 8.5 8.5 0 0 1 0-17z',
    'M3.5 12h17',
    'M12 3.5c2.5 2.3 3.5 5.3 3.5 8.5s-1 6.2-3.5 8.5c-2.5-2.3-3.5-5.3-3.5-8.5s1-6.2 3.5-8.5z'
  ],
  heart: ['M12 19.5s-7.5-4.4-7.5-10A4.3 4.3 0 0 1 12 6.8a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10-7.5 10z'],
  star: ['M12 3.8l2.5 5.1 5.6.8-4 4 .9 5.6-5-2.6-5 2.6.9-5.6-4-4 5.6-.8z'],
  leaf: ['M5 19c0-8 5-13.5 14.5-14.5C19 14 13.5 19 5 19z', 'M5 19c3-4 6-6.5 9.5-8.5'],
  cap: ['M2.5 9L12 4.5 21.5 9 12 13.5z', 'M6.5 11v4.5c0 1.5 2.5 3 5.5 3s5.5-1.5 5.5-3V11', 'M21.5 9v5'],
  compass: ['M12 3.5a8.5 8.5 0 1 1 0 17 8.5 8.5 0 0 1 0-17z', 'M15.5 8.5l-2 5-5 2 2-5z'],
  coffee: ['M5 9h11v5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5z', 'M16 10.5h1.5a2.5 2.5 0 0 1 0 5H16', 'M8.5 3.5V6', 'M12 3.5V6'],
  contact: [
    'M5.5 3.5h13A1.5 1.5 0 0 1 20 5v14a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 19V5a1.5 1.5 0 0 1 1.5-1.5z',
    'M12 8a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5z',
    'M8 17c.8-1.8 2.2-2.5 4-2.5s3.2.7 4 2.5'
  ],
  box: ['M3.5 5h17v4h-17z', 'M5 9v9.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V9', 'M10 13h4'],
  chart: ['M4.5 4.5v15h15', 'M8.5 15.5v-4', 'M12.5 15.5v-7', 'M16.5 15.5V11'],
  pen: ['M15.5 4.5l4 4L9 19H5v-4z', 'M13 7l4 4'],
  calendar: [
    'M4.5 6.5A1.5 1.5 0 0 1 6 5h12a1.5 1.5 0 0 1 1.5 1.5V19a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 19z',
    'M4.5 10h15',
    'M8.5 3.5v3',
    'M15.5 3.5v3'
  ],
  image: [
    'M5.5 4h13A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5v-13A1.5 1.5 0 0 1 5.5 4z',
    'M4 16l4.5-4.5 4 4 2.5-2.5L20 18',
    'M15 8.5h.01'
  ]
} as const

export type FolderGlyph = keyof typeof FOLDER_GLYPHS

/** Explicit, persistent choice of the ordinary folder outline, never used for automatic assignment. */
export const PLAIN_FOLDER = 'folder' as const
export const ICON_GROUPS = ['学习工作', '创作表达', '生活收藏'] as const
type IconGroup = typeof ICON_GROUPS[number]
export const ICON_INFO = {
  book: ['书本', '学习工作'], bulb: ['灵感', '创作表达'], flask: ['实验', '学习工作'],
  code: ['代码', '学习工作'], palette: ['调色盘', '创作表达'], music: ['音乐', '创作表达'],
  camera: ['相机', '创作表达'], globe: ['世界', '生活收藏'], heart: ['喜爱', '生活收藏'],
  star: ['星标', '生活收藏'], leaf: ['叶子', '生活收藏'], cap: ['学位帽', '学习工作'],
  compass: ['指南针', '生活收藏'], coffee: ['咖啡', '生活收藏'], contact: ['通讯录', '学习工作'],
  box: ['归档', '学习工作'], chart: ['图表', '学习工作'], pen: ['写作', '创作表达'],
  calendar: ['日历', '学习工作'], image: ['图片', '创作表达']
} as const satisfies Record<FolderGlyph, readonly [string, IconGroup]>

export function matchFolderIcons(query: string, group?: IconGroup) {
  const term = query.trim().toLowerCase()
  return FOLDER_ICONS.filter(({ id }) => {
    const [label, category] = ICON_INFO[id]
    return (!group || group === category) && [id, label, category].some((v) => v.includes(term))
  })
}

/** Ten hues around the wheel, two designs each. */
export const FOLDER_ICONS: readonly FolderIconDesign[] = [
  { id: 'heart', hue: 25 },
  { id: 'music', hue: 25 },
  { id: 'coffee', hue: 55 },
  { id: 'box', hue: 55 },
  { id: 'bulb', hue: 85 },
  { id: 'star', hue: 85 },
  { id: 'leaf', hue: 125 },
  { id: 'chart', hue: 125 },
  { id: 'globe', hue: 155 },
  { id: 'calendar', hue: 155 },
  { id: 'flask', hue: 190 },
  { id: 'compass', hue: 190 },
  { id: 'camera', hue: 225 },
  { id: 'image', hue: 225 },
  { id: 'book', hue: 258 },
  { id: 'contact', hue: 258 },
  { id: 'code', hue: 292 },
  { id: 'cap', hue: 292 },
  { id: 'palette', hue: 330 },
  { id: 'pen', hue: 330 }
]

const BY_ID = new Map<string, FolderIconDesign>(FOLDER_ICONS.map((d) => [d.id, d]))

export function folderIconDesign(id: string | undefined): FolderIconDesign | undefined {
  return id ? BY_ID.get(id) : undefined
}

/** A soft icon color for the design: darker on light sidebars, lighter on dark ones. */
export function folderIconColor(design: FolderIconDesign, dark: boolean): string {
  return dark ? oklchHex(0.78, 0.064, design.hue) : oklchHex(0.50, 0.074, design.hue)
}

/**
 * A random design, avoiding the ones `siblings` already use; when all are
 * taken, a random one among the least used.
 */
export function pickFolderIcon(siblings: readonly string[], random: () => number = Math.random, exclude?: string): FolderGlyph {
  const uses = new Map<string, number>(FOLDER_ICONS.map((d) => [d.id, 0]))
  for (const id of siblings) if (uses.has(id)) uses.set(id, uses.get(id)! + 1)
  const eligible = FOLDER_ICONS.filter(({ id }) => id !== exclude)
  const fewest = Math.min(...eligible.map(({ id }) => uses.get(id)!))
  const candidates = eligible.filter((d) => uses.get(d.id) === fewest)
  return candidates[Math.min(candidates.length - 1, Math.floor(random() * candidates.length))].id
}

/** Map key for a folder: case-insensitive, separator-normalized (as workspace pathKey). */
export function folderKey(path: string): string {
  return path.replace(/[\\/]+$/, '').replace(/\//g, '\\').toLowerCase()
}

/** Moves the icons of `oldPath` and everything under it to `newPath`. */
export function rebaseFolderIcons(map: Readonly<Record<string, string>>, oldPath: string, newPath: string): Record<string, string> {
  const from = folderKey(oldPath)
  const to = folderKey(newPath)
  // The refreshed tree may already have auto-assigned an icon at the new path.
  // A moved user's choice always wins, independent of map insertion order.
  const next: Record<string, string> = {}
  const moved: Record<string, string> = {}
  for (const [key, id] of Object.entries(map)) {
    if (key === from || key.startsWith(from + '\\')) moved[to + key.slice(from.length)] = id
    else next[key] = id
  }
  return { ...next, ...moved }
}

/** Forgets the icons of `path` and everything under it. */
export function dropFolderIcons(map: Readonly<Record<string, string>>, path: string): Record<string, string> {
  const gone = folderKey(path)
  return Object.fromEntries(Object.entries(map).filter(([key]) => key !== gone && !key.startsWith(gone + '\\')))
}

const ABSOLUTE = /^(?:[a-zA-Z]:[\\/]|[\\/])/
const MAX_SAVED = 5000

/** Saved icons from untrusted session data: known designs on absolute folder paths. */
export function normalizeFolderIcons(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out: Record<string, string> = {}
  for (const [path, id] of Object.entries(raw as Record<string, unknown>).slice(0, MAX_SAVED)) {
    if (typeof id === 'string' && (id === PLAIN_FOLDER || BY_ID.has(id)) && ABSOLUTE.test(path)) out[folderKey(path)] = id
  }
  return out
}

/** OKLCH to sRGB hex, reducing chroma until the color fits the gamut. */
function oklchHex(l: number, c: number, h: number): string {
  const toRgb = (chroma: number) => {
    const a = chroma * Math.cos((h * Math.PI) / 180)
    const b = chroma * Math.sin((h * Math.PI) / 180)
    const L = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3
    const M = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3
    const S = (l - 0.0894841775 * a - 1.291485548 * b) ** 3
    return [
      4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S,
      -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S,
      -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S
    ]
  }
  let chroma = c
  let rgb = toRgb(chroma)
  while (rgb.some((v) => v < 0 || v > 1) && chroma > 0) rgb = toRgb((chroma = Math.max(0, chroma - 0.005)))
  const gamma = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)
  return '#' + rgb.map((v) => Math.round(Math.min(1, Math.max(0, gamma(v))) * 255).toString(16).padStart(2, '0')).join('')
}
