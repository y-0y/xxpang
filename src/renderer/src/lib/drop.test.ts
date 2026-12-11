import { describe, expect, it } from 'vitest'
import { chooseImportDir } from './drop'
import { markdownLink, relativePath, resolveLinkPath } from './paths'

const root = 'C:\\vault'

describe('chooseImportDir', () => {
  it('prefers the folder under the pointer', () => {
    expect(chooseImportDir(root, 'C:\\vault\\notes', { path: 'C:\\vault\\other', isDir: true })).toBe('C:\\vault\\notes')
  })

  it("falls back to the selected folder, or the selected file's folder", () => {
    expect(chooseImportDir(root, null, { path: 'C:\\vault\\a', isDir: true })).toBe('C:\\vault\\a')
    expect(chooseImportDir(root, null, { path: 'C:\\vault\\a\\x.md', isDir: false })).toBe('C:\\vault\\a')
  })

  it('never leaves the workspace', () => {
    expect(chooseImportDir(root, 'D:\\elsewhere', { path: 'E:\\x.md', isDir: false })).toBe(root)
    expect(chooseImportDir(root, null, null)).toBe(root)
  })
})

describe('relativePath', () => {
  it('walks up and down, ignoring case on Windows', () => {
    expect(relativePath('C:\\vault\\notes', 'C:\\vault\\img\\a.png')).toBe('../img/a.png')
    expect(relativePath('C:\\Vault', 'c:\\vault\\a.md')).toBe('a.md')
    expect(relativePath('/home/me/v', '/home/me/v/x/y.md')).toBe('x/y.md')
  })

  it('gives up across drives', () => {
    expect(relativePath('C:\\vault', 'D:\\other\\a.md')).toBeNull()
  })
})

describe('markdownLink', () => {
  it('links notes by name and images as images', () => {
    expect(markdownLink('C:\\vault', 'C:\\vault\\notes\\plan.md')).toBe('[plan](notes/plan.md)')
    expect(markdownLink('C:\\vault\\notes', 'C:\\vault\\img\\fig.png')).toBe('![fig](../img/fig.png)')
    expect(markdownLink('C:\\vault', 'C:\\vault\\paper.pdf')).toBe('[paper.pdf](paper.pdf)')
  })

  it('wraps destinations with spaces, and the result resolves back', () => {
    const link = markdownLink('C:\\vault\\a', 'C:\\vault\\my notes\\x (1).md')
    expect(link).toBe('[x (1)](<../my notes/x (1).md>)')
    const href = link.slice(link.indexOf('](') + 2, -1)
    expect(resolveLinkPath('C:\\vault\\a', href)).toBe('C:\\vault\\my notes\\x (1).md')
  })

  it('falls back to an absolute path without a document folder', () => {
    expect(markdownLink(null, 'C:\\vault\\a.md')).toBe('[a](C:/vault/a.md)')
  })
})

describe('chooseImportDir edge', () => {
  it('accepts the root itself as pointer folder', () => {
    expect(chooseImportDir(root, root, null)).toBe(root)
  })
})
