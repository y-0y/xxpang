/**
 * LaTeX autocomplete inside formulas: typing `\al` offers `\alpha`, `\fr`
 * offers `\frac{分子}{分母}` with Tab stops, and `\begin{` offers
 * environments, filling in the matching `\end{…}`.
 */
import { autocompletion, snippetCompletion, type Completion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete'
import { syntaxTree } from '@codemirror/language'
import type { EditorState, Extension } from '@codemirror/state'
import { LATEX_COMMANDS, LATEX_ENVIRONMENTS } from '../lib/latex-commands'

/**
 * Whether `col` in a line of text is inside a formula that is still being
 * typed (its closing delimiter not written yet): `$…`, `$$…`, `\(…`, `\[…`.
 */
export function openMathBefore(line: string, col: number): boolean {
  let open: '$' | '$$' | '\\(' | '\\[' | null = null
  let code = 0
  for (let i = 0; i < col; i++) {
    const c = line[i]
    if (c === '`' && open === null) {
      let run = 1
      while (line[i + run] === '`') run++
      code = code === run ? 0 : code === 0 ? run : code
      i += run - 1
      continue
    }
    if (code) continue
    if (c === '\\') {
      const next = line[i + 1]
      if (open === null && (next === '(' || next === '[')) open = next === '(' ? '\\(' : '\\['
      else if ((open === '\\(' && next === ')') || (open === '\\[' && next === ']')) open = null
      i++
      continue
    }
    if (c !== '$') continue
    if (line[i + 1] === '$') {
      if (open === null) open = '$$'
      else if (open === '$$') open = null
      i++
    } else if (open === null) open = '$'
    else if (open === '$') open = null
  }
  return open !== null
}

/** Inside a formula, written or still being typed. Markdown documents only. */
export function inMath(state: EditorState, pos: number): boolean {
  const tree = syntaxTree(state)
  if (tree.type.name !== 'Document') return false
  for (let node: ReturnType<typeof tree.resolveInner> | null = tree.resolveInner(pos, -1); node; node = node.parent) {
    if (node.name === 'FencedCode' || node.name === 'InlineCode' || node.name === 'CodeBlock') return false
    if (node.name === 'InlineMath' && pos > node.from && pos < node.to) return true
    if (node.name === 'MathBlock' && pos > node.from) {
      // An unclosed block runs to the end of the document: still inside.
      return pos < node.to || !/(\$\$|\\\]|\\end\{[^}]*\})\s*$/.test(state.sliceDoc(node.from, node.to).slice(2))
    }
  }
  const line = state.doc.lineAt(pos)
  return openMathBefore(line.text, pos - line.from)
}

/**
 * Numbers a snippet's fields in order (`${分子}` → `${1:分子}`; fields with
 * the same name share a number, so they stay linked) and adds `${0}`: a last
 * Tab stop after the snippet, so Tab leaves the braces once they are filled.
 * CodeMirror orders numbered fields before unnumbered ones, so all are numbered.
 */
export function numberedSnippet(template: string): string {
  let next = 1
  const byName = new Map<string, number>()
  const body = template.replace(/\$\{([^}]*)\}/g, (_all, name: string) => {
    let n = name ? byName.get(name) : undefined
    if (n === undefined) {
      n = next++
      if (name) byName.set(name, n)
    }
    return name ? `\${${n}:${name}}` : `\${${n}}`
  })
  return `${body}\${0}`
}

const COMMAND_OPTIONS: Completion[] = LATEX_COMMANDS.map((command) => {
  const base = { label: `\\${command.name}`, detail: command.detail, type: 'keyword', boost: command.boost ?? 0 }
  return command.snippet ? snippetCompletion(numberedSnippet(command.snippet), base) : base
})

const ENVIRONMENT_OPTIONS: Completion[] = LATEX_ENVIRONMENTS.map((env) =>
  snippetCompletion(numberedSnippet(`${env.name}}\n\t\${}\n\\end{${env.name}}`), { label: env.name, detail: env.detail, type: 'type' })
)

export function latexCompletions(context: CompletionContext): CompletionResult | null {
  const env = context.matchBefore(/\\begin\{[a-zA-Z*]*$/)
  if (env) {
    if (!inMath(context.state, context.pos) && !/^\s*\\begin\{/.test(context.state.doc.lineAt(context.pos).text)) return null
    // Replace through an already typed "}" so it is not doubled.
    const after = context.state.sliceDoc(context.pos, context.pos + 1) === '}' ? 1 : 0
    return { from: env.from + '\\begin{'.length, to: context.pos + after, options: ENVIRONMENT_OPTIONS, validFor: /^[a-zA-Z*]*$/ }
  }
  const word = context.matchBefore(/\\[a-zA-Z]*$/)
  if (!word || (word.from === word.to && !context.explicit)) return null
  if (!inMath(context.state, context.pos)) return null
  return { from: word.from, options: COMMAND_OPTIONS, validFor: /^\\[a-zA-Z]*$/ }
}

/** The autocomplete extension: only LaTeX inside formulas, never plain prose. */
export function latexAutocomplete(): Extension {
  return autocompletion({ override: [latexCompletions], icons: false, maxRenderedOptions: 40 })
}
