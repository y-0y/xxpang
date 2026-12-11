import type { EditorState, TransactionSpec } from '@codemirror/state'
import { type EditorView, WidgetType } from '@codemirror/view'

/** Bullets are drawn shapes (dot, ring, diamond by depth), styled in live-preview.ts. */
export class BulletWidget extends WidgetType {
  constructor(readonly depth: number) {
    super()
  }

  eq(other: BulletWidget): boolean {
    return other.depth === this.depth
  }

  toDOM(): HTMLElement {
    const span = document.createElement('span')
    span.className = `cm-lp-bullet cm-lp-bullet-${this.depth % 3}`
    span.setAttribute('aria-hidden', 'true')
    return span
  }
}

/** Toggles the first `[ ]` / `[x]` at or after `pos` on its line. */
export function toggleTaskAt(state: EditorState, pos: number): TransactionSpec | null {
  const line = state.doc.lineAt(pos)
  const offset = pos - line.from
  const match = /\[([ xX])\]/.exec(line.text.slice(offset))
  if (!match) return null
  const at = line.from + offset + match.index + 1
  return {
    changes: { from: at, to: at + 1, insert: match[1] === ' ' ? 'x' : ' ' },
    userEvent: 'input.toggle-task'
  }
}

export class TaskWidget extends WidgetType {
  constructor(readonly checked: boolean) {
    super()
  }

  eq(other: TaskWidget): boolean {
    return other.checked === this.checked
  }

  toDOM(view: EditorView): HTMLElement {
    const box = document.createElement('span')
    box.className = this.checked ? 'cm-lp-task is-checked' : 'cm-lp-task'
    box.setAttribute('role', 'checkbox')
    box.setAttribute('aria-checked', String(this.checked))
    box.addEventListener('mousedown', (event) => {
      if (event.button !== 0) return
      event.preventDefault()
      const spec = toggleTaskAt(view.state, view.posAtDOM(box))
      if (spec) view.dispatch(spec)
    })
    return box
  }

  ignoreEvent(): boolean {
    return true
  }
}

export class RuleWidget extends WidgetType {
  eq(): boolean {
    return true
  }

  toDOM(): HTMLElement {
    const span = document.createElement('span')
    span.className = 'cm-lp-hr'
    return span
  }
}

/** Copies text, falling back to a hidden textarea where the async API is unavailable. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    const area = document.createElement('textarea')
    area.value = text
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.append(area)
    area.select()
    const ok = document.execCommand('copy')
    area.remove()
    return ok
  }
}

/** The header strip of a fenced code block: a language chip and a copy button. */
export class CodeLabelWidget extends WidgetType {
  constructor(
    readonly language: string,
    readonly code: string
  ) {
    super()
  }

  eq(other: CodeLabelWidget): boolean {
    return other.language === this.language && other.code === this.code
  }

  toDOM(): HTMLElement {
    const header = document.createElement('span')
    header.className = 'cm-lp-code-label'
    const chip = document.createElement('span')
    chip.className = 'cm-lp-code-lang'
    chip.textContent = this.language.trim().split(/\s+/)[0] || '代码'
    const copy = document.createElement('button')
    copy.type = 'button'
    copy.className = 'cm-lp-code-copy'
    copy.textContent = '复制'
    copy.addEventListener('mousedown', (event) => event.preventDefault())
    copy.addEventListener('click', async (event) => {
      event.preventDefault()
      const ok = await copyText(this.code)
      copy.textContent = ok ? '已复制' : '复制失败'
      copy.classList.toggle('done', ok)
      setTimeout(() => {
        copy.textContent = '复制'
        copy.classList.remove('done')
      }, 1400)
    })
    header.append(chip, copy)
    return header
  }

  ignoreEvent(): boolean {
    return true
  }
}
