import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { extractLinks, GraphBuilder, LinkResolver } from './graph'

describe('extractLinks', () => {
  it('finds Markdown links, images, reference definitions and wikilinks', () => {
    const text = [
      'See [plan](notes/plan.md) and ![fig](img/a%20b.png "title").',
      'Spaces: [x](<my notes/x.md>), web [w](https://example.com).',
      'Wiki: [[Idea]], [[folder/Deep|alias]], [[Topic#Heading]], ![[pic.png]].',
      '[ref]: refs/r.md'
    ].join('\n')
    expect(extractLinks(text)).toEqual([
      { target: 'notes/plan.md', wiki: false },
      { target: 'img/a%20b.png', wiki: false },
      { target: 'my notes/x.md', wiki: false },
      { target: 'https://example.com', wiki: false },
      { target: 'refs/r.md', wiki: false },
      { target: 'Idea', wiki: true },
      { target: 'folder/Deep', wiki: true },
      { target: 'Topic', wiki: true },
      { target: 'pic.png', wiki: true }
    ])
  })

  it('ignores links inside code', () => {
    const text = 'a `[[inline]]` b\n```\n[[fenced]] [x](y.md)\n```\n<!-- [[comment]] -->\n[[real]]'
    expect(extractLinks(text).map((l) => l.target)).toEqual(['real'])
  })

  it('skips the whole of a multi-line fence, also with CRLF line ends', () => {
    const text = '```\n[[one]]\n[[two]]\n```\n[[after]]'
    expect(extractLinks(text).map((l) => l.target)).toEqual(['after'])
    expect(extractLinks(text.replace(/\n/g, '\r\n')).map((l) => l.target)).toEqual(['after'])
    expect(extractLinks('[[before]]\n```\n[[open]]\n[[fence]]').map((l) => l.target)).toEqual(['before'])
  })
})

describe('LinkResolver', () => {
  const root = join(tmpdir(), 'vault')
  const files = [
    join(root, 'index.md'),
    join(root, 'notes', 'plan.md'),
    join(root, 'notes', 'Idea.md'),
    join(root, 'archive', 'Idea.md'),
    join(root, 'folder', 'Deep.md'),
    join(root, 'img', 'a b.png')
  ]
  const r = new LinkResolver(root, files)
  const from = join(root, 'notes', 'plan.md')

  it('resolves relative and root-relative Markdown links, decoding %20', () => {
    expect(r.resolve(join(root, 'index.md'), { target: 'notes/plan.md', wiki: false })?.path).toBe(files[1])
    expect(r.resolve(from, { target: '../img/a%20b.png', wiki: false })?.path).toBe(files[5])
    expect(r.resolve(from, { target: '/index.md', wiki: false })?.path).toBe(files[0])
    expect(r.resolve(from, { target: 'Idea', wiki: false })?.path).toBe(files[2])
  })

  it('resolves file names with an encoded hash and percent before a heading fragment', () => {
    const path = join(root, '进度 #80%.md')
    const resolver = new LinkResolver(root, [...files, path])
    expect(resolver.resolve(from, { target: '../进度 %2380%25.md#计划', wiki: false })).toEqual({ path, exists: true })
  })

  it('resolves wikilinks by name, nearest first, and by folder suffix', () => {
    expect(r.resolve(from, { target: 'idea', wiki: true })?.path).toBe(files[2])
    expect(r.resolve(join(root, 'archive', 'x.md'), { target: 'Idea', wiki: true })?.path).toBe(files[3])
    expect(r.resolve(from, { target: 'folder/Deep', wiki: true })?.path).toBe(files[4])
  })

  it('finds a bare-name Markdown link anywhere, like Obsidian (no duplicate "missing" node)', () => {
    const elsewhere = join(root, 'archive', 'x.md')
    expect(r.resolve(elsewhere, { target: 'plan.md', wiki: false })?.path).toBe(files[1])
    expect(r.resolve(elsewhere, { target: 'Deep.md', wiki: false })?.path).toBe(files[4])
    // A path with folders is not searched by name.
    expect(r.resolve(elsewhere, { target: 'other/plan.md', wiki: false })).toMatchObject({ exists: false })
  })

  it('ignores text that cannot be a file name', () => {
    expect(r.resolve(from, { target: '.*', wiki: false })).toBeNull()
    expect(r.resolve(from, { target: 'a*b', wiki: true })).toBeNull()
    expect(r.resolve(from, { target: '..', wiki: false })).toBeNull()
  })

  it('reports notes that do not exist yet, and skips web links and outside paths', () => {
    expect(r.resolve(from, { target: 'New Note', wiki: true })).toEqual({ path: join(root, 'New Note.md'), exists: false })
    expect(r.resolve(from, { target: 'https://x.org', wiki: false })).toBeNull()
    expect(r.resolve(from, { target: '../../outside.md', wiki: false })).toBeNull()
    expect(r.resolve(from, { target: '#heading', wiki: false })).toBeNull()
  })
})

describe('GraphBuilder', () => {
  let dir: string
  beforeEach(async () => {
    dir = await fs.mkdtemp(join(tmpdir(), 'xxpang-graph-'))
  })
  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true })
  })

  it('builds nodes and undirected, de-duplicated links, and picks up edits', async () => {
    await fs.mkdir(join(dir, 'sub'))
    await fs.writeFile(join(dir, 'a.md'), '[[b]] [b again](sub/b.md) [[ghost]] ![](pic.png)')
    await fs.writeFile(join(dir, 'sub', 'b.md'), 'back to [[a]]')
    await fs.writeFile(join(dir, 'lonely.md'), 'no links')
    await fs.writeFile(join(dir, 'pic.png'), '')
    await fs.writeFile(join(dir, 'unlinked.png'), '')
    const builder = new GraphBuilder()
    const graph = await builder.build(dir)
    const names = graph.nodes.map((n) => `${n.name}:${n.kind}`).sort()
    expect(names).toEqual(['a.md:note', 'b.md:note', 'ghost.md:missing', 'lonely.md:note', 'pic.png:file'])
    const edge = (x: string, y: string) =>
      graph.links.some(([i, j]) => {
        const pair = [graph.nodes[i].name, graph.nodes[j].name]
        return pair.includes(x) && pair.includes(y)
      })
    expect(graph.links).toHaveLength(3)
    expect(edge('a.md', 'b.md') && edge('a.md', 'ghost.md') && edge('a.md', 'pic.png')).toBe(true)

    await new Promise((r) => setTimeout(r, 20))
    await fs.writeFile(join(dir, 'lonely.md'), 'now [[a]]')
    const again = await builder.build(dir)
    expect(again.links).toHaveLength(4)
  })

  it('lists backlinks: which notes link to a note, on which line, with the line text', async () => {
    await fs.mkdir(join(dir, 'sub'))
    const target = join(dir, 'Target.md')
    await fs.writeFile(target, 'links to itself: [[Target]]')
    await fs.writeFile(
      join(dir, 'a.md'),
      ['# A', '```', '[[Target]] in code', '```', 'See [[target|别名]] and [[Target#Part]].', 'nothing', '  also [md](Target.md)  '].join('\r\n')
    )
    await fs.writeFile(join(dir, 'sub', 'b.md'), 'first\n\n![[Target]]')
    await fs.writeFile(join(dir, 'c.md'), '[[Other]] only')
    const backlinks = await new GraphBuilder().backlinks(dir, target)
    expect(backlinks).toEqual([
      { path: join(dir, 'a.md'), line: 5, text: 'See [[target|别名]] and [[Target#Part]].' },
      { path: join(dir, 'a.md'), line: 7, text: 'also [md](Target.md)' },
      { path: join(dir, 'sub', 'b.md'), line: 3, text: '![[Target]]' }
    ])
  })
})

describe('parseWikiLink', () => {
  it('splits target, heading and alias', async () => {
    const { parseWikiLink } = await import('../shared/link-resolve')
    expect(parseWikiLink('英语六级')).toEqual({ target: '英语六级', heading: '', alias: '' })
    expect(parseWikiLink('Topic#Part 2|see here')).toEqual({ target: 'Topic', heading: 'Part 2', alias: 'see here' })
    expect(parseWikiLink('Note^block')).toEqual({ target: 'Note', heading: 'block', alias: '' })
  })
})
