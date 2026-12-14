import type { Heading } from './outline'
import type { PickerItem } from '../state/ui.svelte'

/** Same heading may occur repeatedly: parent path helps recognition, line identifies it exactly. */
export function headingChoices(headings: readonly Heading[]): PickerItem[] {
  const parents: Heading[] = []
  return headings.map((h) => {
    while (parents.length && parents[parents.length - 1].level >= h.level) parents.pop()
    const detail = parents.map((p) => p.text).join(' › ')
    const label = h.text || '无标题'
    const group = 'H' + h.level
    const item = {
      id: String(h.from), group, label, detail, hint: 'L' + h.line,
      aliases: [detail + ' ' + label, group + ' ' + label, 'L' + h.line]
    }
    parents.push(h)
    return item
  })
}
