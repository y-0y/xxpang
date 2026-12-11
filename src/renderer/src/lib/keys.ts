/**
 * Key specs use CodeMirror's notation ("Mod-Shift-p", "Mod--", "F1") so one
 * string can drive both app-level shortcuts and the editor keymap.
 */
const MODIFIER_ORDER = ['Mod', 'Ctrl', 'Alt', 'Shift'] as const
type Modifier = (typeof MODIFIER_ORDER)[number]

function splitSpec(spec: string): string[] {
  return spec.split(/-(?!$)/)
}

/** Canonical form: modifiers in a fixed order, single characters lowercased. */
export function normalizeKeySpec(spec: string, isMac: boolean): string {
  const parts = splitSpec(spec)
  let key = parts.pop() ?? ''
  const mods = new Set<Modifier>()
  for (const part of parts) {
    const p = part.toLowerCase()
    if (p === 'mod' || p === 'cmd' || p === 'meta') mods.add('Mod')
    else if (p === 'ctrl' || p === 'control') mods.add(isMac ? 'Ctrl' : 'Mod')
    else if (p === 'alt' || p === 'option') mods.add('Alt')
    else if (p === 'shift') mods.add('Shift')
  }
  if (key.length === 1) key = key.toLowerCase()
  return [...MODIFIER_ORDER.filter((m) => mods.has(m)), key].join('-')
}

export function eventKeySpec(event: KeyboardEvent, isMac: boolean): string {
  const parts: string[] = []
  if (isMac ? event.metaKey : event.ctrlKey) parts.push('Mod')
  if (isMac && event.ctrlKey) parts.push('Ctrl')
  if (event.altKey) parts.push('Alt')
  if (event.shiftKey) parts.push('Shift')
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key
  parts.push(key)
  return parts.join('-')
}

const MAC_SYMBOLS: Record<string, string> = { Mod: '⌘', Ctrl: '⌃', Alt: '⌥', Shift: '⇧' }
const KEY_NAMES: Record<string, string> = {
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  Enter: 'Enter',
  Escape: 'Esc',
  ' ': 'Space'
}

/** Human-readable shortcut, e.g. "Ctrl+Shift+P" or "⌘⇧P". */
export function formatKeySpec(spec: string, isMac: boolean): string {
  const parts = splitSpec(normalizeKeySpec(spec, isMac))
  const key = parts.pop() ?? ''
  const keyLabel = KEY_NAMES[key] ?? (key.length === 1 ? key.toUpperCase() : key)
  if (isMac) return parts.map((m) => MAC_SYMBOLS[m] ?? m).join('') + keyLabel
  return [...parts.map((m) => (m === 'Mod' ? 'Ctrl' : m)), keyLabel].join('+')
}
