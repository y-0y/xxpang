/**
 * Copying a rendered formula: as its LaTeX, as Markdown (with the `$`
 * fences), as MathML that Word / OneNote turn into a native equation on
 * paste, or as a picture for anything else (chat apps, slides).
 */
import katex from 'katex'
import { call, errorMessage } from './api'
import { stripReferences } from './math-lint'
import type { MenuEntry } from '../state/ui.svelte'

export interface Formula {
  /** The TeX as written (copied as LaTeX / Markdown). */
  tex: string
  display: boolean
  /** What is drawn: \label removed, \eqref replaced by its number (for MathML and Word). */
  render?: string
}

/** The formula a rendered math widget stands for, read from its data attributes. */
export function formulaOf(target: EventTarget | null): { formula: Formula; element: HTMLElement } | null {
  if (!(target instanceof Element)) return null
  const element = target.closest<HTMLElement>('[data-tex]')
  const tex = element?.dataset.tex
  if (!element || !tex?.trim()) return null
  return { formula: { tex, display: element.dataset.display === '1', render: element.dataset.render }, element }
}

/** Markdown source: `$…$` inline, a fenced `$$` block for display math. */
export function markdownSource({ tex, display }: Formula): string {
  return display ? `$$\n${tex}\n$$` : `$${tex}$`
}

/**
 * Bare MathML (`<math xmlns=…>…</math>`). Word recognises it in plain-text
 * clipboard data and inserts an editable equation.
 */
export function mathml({ tex, display, render }: Formula): string {
  const html = katex.renderToString(render ?? stripReferences(tex), { displayMode: display, output: 'mathml', throwOnError: false, strict: 'ignore', trust: false })
  const match = /<math[\s\S]*<\/math>/.exec(html)
  if (!match) throw new Error('这个公式无法转换为 MathML。')
  return match[0]
}

const PAD = 10

const nextFrame = () => new Promise<void>((done) => requestAnimationFrame(() => done()))

/**
 * A copy of the rendered formula on its own white card, floating above the
 * page. Photographing the card, not the formula in place, keeps neighbouring
 * text (a "、" after an inline formula, the line below) out of the picture.
 */
function captureCard(element: HTMLElement): HTMLElement | null {
  const katexEl = element.querySelector<HTMLElement>('.katex')
  if (!katexEl) return null
  const source = element.querySelector<HTMLElement>('.katex-display') ?? katexEl
  const card = document.createElement('div')
  card.setAttribute('aria-hidden', 'true')
  const box = element.getBoundingClientRect()
  Object.assign(card.style, {
    position: 'fixed',
    left: `${Math.round(Math.max(0, Math.min(box.left, window.innerWidth - 40)))}px`,
    top: `${Math.round(Math.max(0, Math.min(box.top, window.innerHeight - 40)))}px`,
    zIndex: '2147483647',
    display: 'inline-block',
    padding: `${PAD}px`,
    margin: '0',
    background: '#fff',
    color: '#111',
    lineHeight: 'normal',
    whiteSpace: 'nowrap',
    pointerEvents: 'none',
    // Equation numbers as on the page, not continued from the page's counter.
    counterReset: element.style.counterReset || 'katexEqnNo 0'
  })
  // The card holds KaTeX's own output, already rendered with trust: false.
  const copy = source.cloneNode(true) as HTMLElement
  copy.style.margin = '0'
  const copyKatex = copy.classList.contains('katex') ? copy : copy.querySelector<HTMLElement>('.katex')
  if (copyKatex) copyKatex.style.fontSize = getComputedStyle(katexEl).fontSize
  card.append(copy)
  return card
}

/**
 * Equation numbers ((1), \tag{…}) sit at the right edge of a display formula.
 * On a card only as wide as the formula they would overlap it, so the card
 * gets the formula's width plus room for the number on both sides (the
 * formula stays centred).
 */
function makeRoomForTags(card: HTMLElement): void {
  const display = card.querySelector<HTMLElement>('.katex-display')
  const tags = card.querySelectorAll<HTMLElement>('.katex-html > .katex-tag, .katex-html > .tag')
  if (!display || !tags.length) return
  let left = Infinity
  let right = -Infinity
  for (const base of card.querySelectorAll<HTMLElement>('.katex-html > .katex-base, .katex-html > .base')) {
    const r = base.getBoundingClientRect()
    left = Math.min(left, r.left)
    right = Math.max(right, r.right)
  }
  const tagWidth = Math.max(...[...tags].map((t) => t.getBoundingClientRect().width))
  if (!(right > left)) return
  const gap = 24
  display.style.width = `${Math.ceil(right - left + 2 * (tagWidth + gap))}px`
}

/** Snapshot of the formula on a plain white card, so it pastes cleanly anywhere. */
export async function copyFormulaImage(element: HTMLElement): Promise<void> {
  const card = captureCard(element)
  if (!card) throw new Error('这个公式无法复制为图片。')
  try {
    // Let the context menu finish fading out first.
    for (let i = 0; i < 60 && document.querySelector('[role="menu"]'); i++) await nextFrame()
    document.body.append(card)
    await nextFrame()
    makeRoomForTags(card)
    await nextFrame()
    await nextFrame()
    const r = card.getBoundingClientRect()
    // Crop 1px inside the card so rounding never reaches the page behind it.
    const x = Math.ceil(r.left) + 1
    const y = Math.ceil(r.top) + 1
    const width = Math.min(window.innerWidth, Math.floor(r.right) - 1) - x
    const height = Math.min(window.innerHeight, Math.floor(r.bottom) - 1) - y
    await call('clipboard:capture-image', { x, y, width, height, devicePixelRatio: window.devicePixelRatio })
  } finally {
    card.remove()
  }
}

/** The copy choices for a formula; `notify` reports success or failure. */
export function formulaMenu(
  formula: Formula,
  element: HTMLElement,
  notify: (message: string, kind: 'success' | 'error') => void
): MenuEntry[] {
  const copyText = (text: () => string, what: string) => async () => {
    try {
      await call('clipboard:write-text', text())
      notify(`已复制${what}`, 'success')
    } catch (error) {
      notify(`复制失败：${errorMessage(error)}`, 'error')
    }
  }
  return [
    { label: '复制 LaTeX 代码', hint: preview(formula.tex), run: copyText(() => formula.tex, ' LaTeX 代码') },
    { label: '复制 Markdown（含 $ 符号）', run: copyText(() => markdownSource(formula), ' Markdown 公式') },
    'separator',
    { label: '复制公式（粘贴到 Word / OneNote）', run: copyText(() => mathml(formula), '公式，可在 Word 中直接粘贴为公式') },
    {
      label: '复制为图片',
      run: async () => {
        try {
          await copyFormulaImage(element)
          notify('已将公式复制为图片', 'success')
        } catch (error) {
          notify(`复制失败：${errorMessage(error)}`, 'error')
        }
      }
    }
  ]
}

function preview(tex: string): string {
  const flat = tex.replace(/\s+/g, ' ').trim()
  return flat.length > 18 ? `${flat.slice(0, 18)}…` : flat
}
