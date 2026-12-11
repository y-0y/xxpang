import { ui } from '../state/ui.svelte'

export interface TooltipParams {
  text: string
  /** Formatted shortcut shown as a key chip. */
  keys?: string
  /** Where the tooltip opens; below by default, right for vertical strips. */
  side?: 'below' | 'right'
  /** Centered lines and a small arrow pointing at the element (sidebar file times, as in Obsidian). */
  arrow?: boolean
  /** Text fetched when the tooltip is about to show (e.g. file times); replaces `text`. */
  load?: () => Promise<string>
}

const DELAY_MS = 450
/** Once a tooltip is showing, neighbours appear instantly (macOS behavior). */
const WARM_MS = 600
let warmUntil = 0

/** Svelte action: `use:tooltip={{ text, keys }}`. */
export function tooltip(node: HTMLElement, params: TooltipParams) {
  let current = params
  let timer: ReturnType<typeof setTimeout> | null = null
  let hovering = false

  const show = () => {
    if (!current.text) return
    ui.tooltip = { ...current, rect: node.getBoundingClientRect(), owner: node }
  }
  /** Shows the tooltip, fetching its text first when it has a loader. */
  const reveal = () => {
    const load = current.load
    if (!load) return show()
    load().then(
      (text) => {
        if (!hovering) return
        current = { ...current, text }
        show()
      },
      () => undefined
    )
  }
  const enter = () => {
    hovering = true
    if (timer) clearTimeout(timer)
    timer = setTimeout(reveal, Date.now() < warmUntil ? 0 : DELAY_MS)
  }
  const leave = () => {
    hovering = false
    if (timer) clearTimeout(timer)
    timer = null
    if (ui.tooltip?.owner === node) {
      ui.tooltip = null
      warmUntil = Date.now() + WARM_MS
    }
  }
  // Clicking (e.g. switching modes) keeps the tooltip up; update() then
  // refreshes its text as soon as the new state renders.
  const press = () => {
    if (timer) clearTimeout(timer)
    timer = null
    show()
  }

  node.addEventListener('mouseenter', enter)
  node.addEventListener('mouseleave', leave)
  node.addEventListener('mousedown', press)
  return {
    update(next: TooltipParams) {
      current = next
      // Svelte calls update() inside an effect. Reading ui.tooltip here
      // would make the tooltip state an input of this effect, so every
      // tooltip change re-ran update(), and the write back was dropped (the
      // tooltip kept its old text, e.g. after toggling alignment twice).
      // Check and write after the effect, outside its tracking.
      queueMicrotask(() => {
        if (ui.tooltip?.owner === node) show()
      })
    },
    destroy() {
      leave()
      node.removeEventListener('mouseenter', enter)
      node.removeEventListener('mouseleave', leave)
      node.removeEventListener('mousedown', press)
    }
  }
}
