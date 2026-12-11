/**
 * Shortcut labels and key lookups for code below the command registry (the
 * mark bar, menus, the table cell editor), which cannot import it without a
 * cycle. The registry installs the real resolver when it loads; until then
 * nothing has a shortcut.
 */
export interface ShortcutResolver {
  /** Display label of a command's current shortcut ("Ctrl+Shift+H"). */
  label: (commandId: string) => string | undefined
  /** The command a key press runs, by id. */
  commandFor: (event: KeyboardEvent) => string | undefined
}

let resolver: ShortcutResolver = { label: () => undefined, commandFor: () => undefined }

export function setShortcutResolver(next: ShortcutResolver): void {
  resolver = next
}

export const shortcutHint = (commandId: string): string | undefined => resolver.label(commandId)

export const commandForKey = (event: KeyboardEvent): string | undefined => resolver.commandFor(event)
