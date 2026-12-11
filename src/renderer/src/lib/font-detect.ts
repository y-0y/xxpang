import { familyNames } from '../../../shared/fonts'

/*
 * Whether a font is installed: text set in it measures differently from the
 * same text in the generic fallback. Checked against two fallbacks, since a
 * font may happen to match one of them.
 */
const SAMPLE = 'mmmmmmmmmlli WwQq 0123 永和九年惠风和畅'
const FALLBACKS = ['monospace', 'serif'] as const
let context: CanvasRenderingContext2D | null = null

function width(font: string): number {
  context ??= document.createElement('canvas').getContext('2d')
  if (!context) return 0
  context.font = `48px ${font}`
  return context.measureText(SAMPLE).width
}

/** True when any family of the stack is installed (system defaults always are). */
export function isInstalled(stack: string): boolean {
  return familyNames(stack).some((name) =>
    FALLBACKS.some((fallback) => width(`"${name}", ${fallback}`) !== width(fallback))
  )
}
