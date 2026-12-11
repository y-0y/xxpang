import { CompletionContext } from '@codemirror/autocomplete'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { ensureSyntaxTree } from '@codemirror/language'
import { EditorState } from '@codemirror/state'
import { describe, expect, it } from 'vitest'
import { inMath, latexCompletions, numberedSnippet, openMathBefore } from './latex-complete'
import { mathSyntax } from './math'

/** `|` marks the cursor. */
function at(docWithCursor: string): { state: EditorState; pos: number } {
  const pos = docWithCursor.indexOf('|')
  const doc = docWithCursor.replace('|', '')
  const state = EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage, extensions: [mathSyntax] })] })
  ensureSyntaxTree(state, state.doc.length, 5000)
  return { state, pos }
}

function complete(docWithCursor: string, explicit = false) {
  const { state, pos } = at(docWithCursor)
  return latexCompletions(new CompletionContext(state, pos, explicit))
}

describe('numberedSnippet', () => {
  it('numbers fields in order, links same names and ends with ${0}', () => {
    expect(numberedSnippet('\\frac{${分子}}{${分母}}')).toBe('\\frac{${1:分子}}{${2:分母}}${0}')
    expect(numberedSnippet('\\dfrac{${}}{${}}')).toBe('\\dfrac{${1}}{${2}}${0}')
    expect(numberedSnippet('\\begin{${环境}}\n\t${}\n\\end{${环境}}')).toBe('\\begin{${1:环境}}\n\t${2}\n\\end{${1:环境}}${0}')
  })
})

describe('openMathBefore', () => {
  it('knows when a formula is open but not yet closed', () => {
    expect(openMathBefore('文字 $\\al', 7)).toBe(true)
    expect(openMathBefore('文字 \\(\\al', 8)).toBe(true)
    expect(openMathBefore('$$\\fr', 5)).toBe(true)
    expect(openMathBefore('$x$ 之后 \\al', 11)).toBe(false)
    expect(openMathBefore('\\(x\\) 之后 \\al', 13)).toBe(false)
    expect(openMathBefore('`$x` \\al', 8)).toBe(false)
  })
})

describe('inMath', () => {
  it('is true inside inline formulas and blocks, false in prose and code', () => {
    expect(inMath(at('设 $\\al|pha$ 为').state, at('设 $\\al|pha$ 为').pos)).toBe(true)
    expect(inMath(at('$x$ 之后|').state, at('$x$ 之后|').pos)).toBe(false)
    expect(inMath(at('$$\n\\fr|\n$$\n').state, at('$$\n\\fr|\n$$\n').pos)).toBe(true)
    expect(inMath(at('$$\n\\fr|').state, at('$$\n\\fr|').pos)).toBe(true)
    expect(inMath(at('```\n$\\al|\n```').state, at('```\n$\\al|\n```').pos)).toBe(false)
  })
})

describe('latexCompletions', () => {
  it('offers commands after a backslash inside formulas', () => {
    const result = complete('设 $\\al|$')
    expect(result?.from).toBe(3)
    expect(result?.options.some((o) => o.label === '\\alpha')).toBe(true)
    expect(result?.options.find((o) => o.label === '\\frac')?.detail).toBe('分数')
  })

  it('offers nothing in plain prose', () => {
    expect(complete('普通文字 \\al|')).toBeNull()
    expect(complete('`代码 $\\al|`')).toBeNull()
  })

  it('offers environments after \\begin{ and replaces a typed closing brace', () => {
    const result = complete('$$\n\\begin{pm|}\n$$')
    expect(result?.options.some((o) => o.label === 'pmatrix')).toBe(true)
    expect(result?.to).toBe(result!.from + 3)
  })

  it('offers environments on a bare \\begin{ line too', () => {
    expect(complete('\\begin{al|')?.options.some((o) => o.label === 'align')).toBe(true)
  })
})
