import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { ensureSyntaxTree } from '@codemirror/language'
import { EditorState } from '@codemirror/state'
import { describe, expect, it } from 'vitest'
import { chooseWidth, imageAt, withImageWidth } from './images'
import { wikiLinkSyntax } from './wikilinks'

describe('withImageWidth', () => {
  it('writes the Obsidian width into Markdown images, replacing an old size', () => {
    expect(withImageWidth('![图](a.png)', 320)).toBe('![图|320](a.png)')
    expect(withImageWidth('![](a b.png)', 320)).toBe('![|320](a b.png)')
    expect(withImageWidth('![图|300x200](a.png)', 320)).toBe('![图|320](a.png)')
    expect(withImageWidth('![图 | 300](a.png)', null)).toBe('![图](a.png)')
  })

  it('writes the width into ![[embeds]], dropping it for the default size', () => {
    expect(withImageWidth('![[a.png]]', 320)).toBe('![[a.png|320]]')
    expect(withImageWidth('![[a.png|300]]', 480)).toBe('![[a.png|480]]')
    expect(withImageWidth('![[a.png|300x200]]', null)).toBe('![[a.png]]')
  })

  it('leaves anything that is not an image alone', () => {
    expect(withImageWidth('[link](a.png)', 320)).toBeNull()
    expect(withImageWidth('[[note]]', 320)).toBeNull()
  })
})

describe('imageAt', () => {
  const state = (doc: string) => {
    const s = EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage, extensions: [wikiLinkSyntax] })] })
    ensureSyntaxTree(s, s.doc.length, 5000)
    return s
  }

  it('finds the image syntax at or right after a position (where the picture is drawn)', () => {
    const doc = '前文 ![图](a.png) 中间 ![[b.png|200]] 后文'
    const s = state(doc)
    const md = doc.indexOf('![图')
    expect(imageAt(s, md)).toEqual({ from: md, to: md + '![图](a.png)'.length, width: null })
    // A widget shown after the syntax (cursor inside) reports the end position.
    expect(imageAt(s, md + '![图](a.png)'.length)?.from).toBe(md)
    const wiki = doc.indexOf('![[')
    expect(imageAt(s, wiki)).toEqual({ from: wiki, to: wiki + '![[b.png|200]]'.length, width: 200 })
    expect(imageAt(s, 1)).toBeNull()
  })
})

describe('chooseWidth', () => {
  it('rounds and keeps the width inside 48 px and the text column', () => {
    expect(chooseWidth(320.4, 1600, 900)).toBe(320)
    expect(chooseWidth(10, 1600, 900)).toBe(48)
    expect(chooseWidth(2000, 400, 900)).toBe(900)
  })

  it('snaps back to the default size (no width written) near it', () => {
    // A big picture shows at the column width by default.
    expect(chooseWidth(895, 1600, 900)).toBeNull()
    // A small one shows at its own width.
    expect(chooseWidth(404, 400, 900)).toBeNull()
    expect(chooseWidth(420, 400, 900)).toBe(420)
  })
})
