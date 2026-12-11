import { describe, expect, it } from 'vitest'
import { minimalChange } from './diff'
import { fuzzyMatch, fuzzyMatchPath } from './fuzzy'
import { eventKeySpec, formatKeySpec, normalizeKeySpec } from './keys'
import {
  basename,
  dirname,
  isInside,
  isImagePath,
  isMarkdownPath,
  joinPath,
  rebase,
  relativeTo,
  resolveLinkPath,
  markdownLink,
  samePath
} from './paths'
import { countWords } from './stats'

describe('paths', () => {
  it('splits Windows and POSIX paths', () => {
    expect(basename('C:\\notes\\a.md')).toBe('a.md')
    expect(dirname('C:\\notes\\a.md')).toBe('C:\\notes')
    expect(dirname('C:\\notes')).toBe('C:\\')
    expect(dirname('/home/a.md')).toBe('/home')
    expect(dirname('/home')).toBe('/')
    expect(joinPath('C:\\notes', 'b.md')).toBe('C:\\notes\\b.md')
    expect(joinPath('/home/u', 'b.md')).toBe('/home/u/b.md')
  })

  it('compares Windows paths case-insensitively', () => {
    expect(samePath('C:\\Notes\\A.md', 'c:/notes/a.md')).toBe(true)
    expect(samePath('/home/A.md', '/home/a.md')).toBe(false)
    expect(isInside('C:\\notes\\sub\\a.md', 'C:\\Notes')).toBe(true)
    expect(isInside('C:\\notes-old\\a.md', 'C:\\notes')).toBe(false)
  })

  it('rebases and relativizes', () => {
    expect(rebase('C:\\n\\old\\a.md', 'C:\\n\\old', 'C:\\n\\new')).toBe('C:\\n\\new\\a.md')
    expect(rebase('C:\\n\\other.md', 'C:\\n\\old', 'C:\\n\\new')).toBeNull()
    expect(relativeTo('/home/u/notes', '/home/u/notes/a/b.md')).toBe('a/b.md')
  })

  it('resolves relative link targets', () => {
    expect(resolveLinkPath('C:\\notes\\daily', '../ideas/x.md#top')).toBe('C:\\notes\\ideas\\x.md')
    expect(resolveLinkPath('/home/u/notes', './a%20b.md')).toBe('/home/u/notes/a b.md')
    expect(resolveLinkPath('/home/u', '../../../etc')).toBe('/etc')
    expect(resolveLinkPath('\\\\server\\share\\docs', 'a.md')).toBe('\\\\server\\share\\docs\\a.md')
    expect(resolveLinkPath('/home', 'https://example.com')).toBeNull()
    expect(resolveLinkPath('/home', '#heading')).toBeNull()
  })

  it('keeps hash and percent in Markdown file links', () => {
    const file = 'C:\\notes\\进度 #80%.md'
    expect(markdownLink('C:\\notes', file)).toBe('[进度 #80%](<进度 %2380%25.md>)')
    expect(resolveLinkPath('C:\\notes', '<进度 %2380%25.md#计划>')).toBe(file)
  })

  it('recognizes Markdown files; untitled documents are Markdown', () => {
    expect(isMarkdownPath('a.MD')).toBe(true)
    expect(isMarkdownPath('a.txt')).toBe(false)
    expect(isMarkdownPath(null)).toBe(true)
    expect(isImagePath('E:/notes/image-20261127-124112.PNG')).toBe(true)
    expect(isImagePath('a.svg')).toBe(true)
    expect(isImagePath('a.pdf')).toBe(false)
    expect(isImagePath('png')).toBe(false)
  })
})

describe('fuzzy', () => {
  it('matches subsequences and reports indices', () => {
    expect(fuzzyMatch('gtf', 'Go to File')?.indices).toEqual([0, 3, 6])
    expect(fuzzyMatch('xyz', 'abc')).toBeNull()
  })

  it('ranks tighter and shorter matches higher', () => {
    const save = fuzzyMatch('save', 'File: Save')!.score
    const saveAs = fuzzyMatch('save', 'File: Save As…')!.score
    const scattered = fuzzyMatch('save', 'Select All Occurrences of vertical edits')!.score
    expect(save).toBeGreaterThan(saveAs)
    expect(saveAs).toBeGreaterThan(scattered)
  })

  it('falls back when preferring word starts would strand a match', () => {
    expect(fuzzyMatch('ab', 'a-xb')).not.toBeNull()
  })

  it('prefers file-name hits for paths', () => {
    const inName = fuzzyMatchPath('read', 'readme.md', 'docs')!
    const inFolder = fuzzyMatchPath('docs', 'readme.md', 'docs')!
    expect(inName.indices).toEqual([0, 1, 2, 3])
    expect(inName.score).toBeGreaterThan(inFolder.score)
  })
})

describe('countWords', () => {
  it('counts Latin words and CJK characters', () => {
    expect(countWords('Hello world')).toBe(2)
    expect(countWords('你好世界')).toBe(4)
    expect(countWords('中文 English mix')).toBe(4)
    expect(countWords("**bold** and `code`, don't")).toBe(4)
    expect(countWords('')).toBe(0)
  })
})

describe('minimalChange', () => {
  it('keeps the shared prefix and suffix', () => {
    expect(minimalChange('abc', 'abXc')).toEqual({ from: 2, to: 2, insert: 'X' })
    expect(minimalChange('same', 'same')).toBeNull()
    expect(minimalChange('abc', '')).toEqual({ from: 0, to: 3, insert: '' })
  })

  it('never splits a surrogate pair', () => {
    expect(minimalChange('a😀b', 'a😁b')).toEqual({ from: 1, to: 3, insert: '😁' })
  })
})

describe('keys', () => {
  it('normalizes key specs', () => {
    expect(normalizeKeySpec('Shift-Mod-P', false)).toBe('Mod-Shift-p')
    expect(normalizeKeySpec('Ctrl-Tab', false)).toBe('Mod-Tab')
    expect(normalizeKeySpec('Ctrl-Tab', true)).toBe('Ctrl-Tab')
    expect(normalizeKeySpec('Mod--', false)).toBe('Mod--')
  })

  it('maps keyboard events to the same notation', () => {
    const event = { ctrlKey: true, metaKey: false, altKey: false, shiftKey: true, key: 'P' } as KeyboardEvent
    expect(eventKeySpec(event, false)).toBe(normalizeKeySpec('Mod-Shift-p', false))
  })

  it('formats shortcuts per platform', () => {
    expect(formatKeySpec('Mod-Shift-p', false)).toBe('Ctrl+Shift+P')
    expect(formatKeySpec('Mod-Shift-p', true)).toBe('⌘⇧P')
    expect(formatKeySpec('Mod-\\', false)).toBe('Ctrl+\\')
  })
})
