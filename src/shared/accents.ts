/**
 * Accent colors for Settings › 外观 › 强调色. '' follows the theme. Each has a
 * restrained ink for light themes and a chalkier version for dark themes.
 * IDs are persisted in settings; display names and pigment recipes can evolve.
 */
export interface AccentPreset {
  id: string
  label: string
  light: string
  dark: string
}

export const ACCENTS: readonly AccentPreset[] = [
  { id: 'sage', label: '鼠尾草', light: '#48654a', dark: '#9bbb9d' },
  { id: 'mist', label: '雾蓝', light: '#3a5c75', dark: '#8cb0cc' },
  { id: 'lavender', label: '岩紫', light: '#716183', dark: '#c6b5db' },
  { id: 'rose', label: '陶粉', light: '#784b4c', dark: '#d19d9e' },
  { id: 'amber', label: '麦褐', light: '#7d643d', dark: '#d5b98f' },
  { id: 'graphite', label: '石墨', light: '#404345', dark: '#cbd0d2' },
  { id: 'soft-white', label: '柔白', light: '#fdfdfb', dark: '#f3f3f0' }
]

export function findAccent(id: string): AccentPreset | undefined {
  return ACCENTS.find((accent) => accent.id === id)
}
