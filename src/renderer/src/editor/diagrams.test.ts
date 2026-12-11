import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { ensureSyntaxTree } from '@codemirror/language'
import { EditorState } from '@codemirror/state'
import { describe, expect, it } from 'vitest'
import { diagramKind } from '../lib/diagrams'
import { diagramBlocks } from './diagrams'

function blocks(doc: string) {
  const state = EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage })] })
  ensureSyntaxTree(state, state.doc.length, 5000)
  return diagramBlocks(state).map(({ kind, code, from, to }) => ({ kind, code, text: doc.slice(from, to) }))
}

describe('diagramKind', () => {
  it('recognizes Mermaid and PlantUML fence names', () => {
    expect(diagramKind('mermaid')).toBe('mermaid')
    expect(diagramKind('Mermaid {title}')).toBe('mermaid')
    expect(diagramKind('plantuml')).toBe('plantuml')
    expect(diagramKind('puml')).toBe('plantuml')
    expect(diagramKind('js')).toBeNull()
    expect(diagramKind('')).toBeNull()
  })
})

describe('diagramBlocks', () => {
  it('finds closed diagram fences with their code', () => {
    const doc = '# T\n\n```mermaid\ngraph TD\n  A --> B\n```\n\n```js\nx\n```\n\n~~~puml\nA -> B\n~~~\n'
    expect(blocks(doc)).toEqual([
      { kind: 'mermaid', code: 'graph TD\n  A --> B', text: '```mermaid\ngraph TD\n  A --> B\n```' },
      { kind: 'plantuml', code: 'A -> B', text: '~~~puml\nA -> B\n~~~' }
    ])
  })

  it('leaves a fence that is still being typed as source', () => {
    expect(blocks('```mermaid\ngraph TD\n  A --> B\n')).toEqual([])
  })

  it('handles empty diagrams and diagrams inside quotes', () => {
    expect(blocks('```mermaid\n```\n')).toEqual([{ kind: 'mermaid', code: '', text: '```mermaid\n```' }])
    expect(blocks('> ```mermaid\n> graph LR\n> A --> B\n> ```\n')[0].code).toBe('graph LR\nA --> B')
  })
})
