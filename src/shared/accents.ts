/**
 * Accent colors for Settings › 外观 › 强调色. '' follows the theme. Each has a
 * deeper tone for light themes and a paler one for dark themes, so links and
 * buttons stay readable on either.
 */
export interface AccentPreset {
  id: string
  label: string
  light: string
  dark: string
}

export const ACCENTS: readonly AccentPreset[] = [
  { id: 'sage', label: '鼠尾草', light: '#4f735c', dark: '#8cc79c' },
  { id: 'mist', label: '雾蓝', light: '#3e6a8c', dark: '#8cbae9' },
  { id: 'lavender', label: '薰衣草', light: '#6a5a9e', dark: '#c1a8f0' },
  { id: 'rose', label: '藕粉', light: '#8e5266', dark: '#e9a5ba' },
  { id: 'amber', label: '琥珀', light: '#7d5a22', dark: '#e3ba73' },
  { id: 'graphite', label: '石墨', light: '#4a4a4a', dark: '#bdbdbd' }
]

export function findAccent(id: string): AccentPreset | undefined {
  return ACCENTS.find((accent) => accent.id === id)
}
