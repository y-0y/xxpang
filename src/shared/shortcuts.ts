/**
 * Shortcut settings shared by the window and the main process. Keys are
 * written in CodeMirror's notation ("Mod-Shift-h", "F5"), as in the
 * renderer's command registry; "Mod" is Ctrl on Windows, Cmd on macOS.
 */

const MODIFIERS = new Set(['mod', 'cmd', 'meta', 'ctrl', 'control', 'alt', 'option', 'shift'])

/** Splits "Mod-Shift-h" into parts; a trailing "-" is the minus key ("Mod--"). */
function parts(spec: string): string[] {
  return spec.split(/-(?!$)/)
}

/** A key spec: zero or more known modifiers, then one key that is not a modifier. */
export function isKeySpec(spec: string): boolean {
  if (typeof spec !== 'string' || !spec) return false
  const all = parts(spec)
  const key = all.pop() ?? ''
  // One character (space and "-" included), or a named key such as F5, ArrowUp, Enter.
  if (key.length !== 1 && !/^[A-Za-z][A-Za-z0-9]*$/.test(key)) return false
  if (MODIFIERS.has(key.toLowerCase()) || (key === ' ' && !all.length)) return false
  return all.every((m) => MODIFIERS.has(m.toLowerCase()))
}

/** Command id → key spec ('' = no shortcut), from hand-editable YAML. */
export function normalizeShortcuts(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const out: Record<string, string> = {}
  for (const [id, spec] of Object.entries(value as Record<string, unknown>)) {
    if (!/^[A-Za-z][\w.]*$/.test(id) || typeof spec !== 'string') continue
    if (spec === '' || isKeySpec(spec)) out[id] = spec
  }
  return out
}

const KEY_NAMES: Record<string, string> = {
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  ' ': 'Space',
  Escape: 'Esc',
  Enter: 'Enter',
  '+': 'Plus'
}

/**
 * Electron accelerator for a system-wide shortcut, or null when the spec
 * cannot be one: it needs Ctrl/Cmd or Alt (or is a function key), so typing
 * in other programs is never swallowed.
 */
export function toAccelerator(spec: string): string | null {
  if (!isKeySpec(spec)) return null
  const all = parts(spec)
  const key = all.pop()!
  const mods = new Set(all.map((m) => m.toLowerCase()))
  const out: string[] = []
  if (mods.has('mod') || mods.has('cmd') || mods.has('meta')) out.push('CommandOrControl')
  if (mods.has('ctrl') || mods.has('control')) out.push('Control')
  if (mods.has('alt') || mods.has('option')) out.push('Alt')
  if (mods.has('shift')) out.push('Shift')
  const functionKey = /^F([1-9]|1\d|2[0-4])$/.test(key)
  if (!functionKey && !out.some((m) => m !== 'Shift')) return null
  out.push(KEY_NAMES[key] ?? (key.length === 1 ? key.toUpperCase() : key))
  return out.join('+')
}
