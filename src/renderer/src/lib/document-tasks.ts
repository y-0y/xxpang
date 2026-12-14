import type { Text } from '@codemirror/state'
import type { Tree } from '@lezer/common'
import { parser, TaskList } from '@lezer/markdown'
import { mathSyntax } from '../editor/math'
import { plainHeadingText } from './outline'

export interface DocumentTask {
  marker: number
  line: number
  done: boolean
  title: string
  section: string
  sectionAt: number
}
export type TaskFilter = 'open' | 'done' | 'all'
const taskParser = parser.configure([TaskList, mathSyntax])

// Frontmatter is opaque data, even when YAML values look like list items.
function frontmatterEnd(doc: Text): number {
  if (!/^---[ \t]*$/.test(doc.line(1).text)) return 0
  let hasKey = false
  for (let n = 2; n <= Math.min(doc.lines, 201); n++) {
    const line = doc.line(n)
    if (/^(?:---|\.\.\.)[ \t]*$/.test(line.text)) return hasKey ? line.to : 0
    if (/^[\w.-]+[ \t]*:/.test(line.text)) hasKey = true
  }
  return 0
}

/** Walk only Markdown block containers, never embedded code/HTML. Offsets always belong to this immutable Text. */
export function indexDocumentTasks(doc: Text, tree?: Tree): DocumentTask[] {
  const rows: DocumentTask[] = []
  const min = frontmatterEnd(doc)
  let section = '正文', sectionAt = -1
  ;(tree ?? taskParser.parse(doc.toString())).iterate({ enter(node) {
    const kind = node.name
    if (node.to <= min) return false
    if (/^(ATX|Setext)Heading[1-6]$/.test(kind)) {
      const marks = node.node.getChildren('HeaderMark')
      const atx = kind.startsWith('ATX')
      const start = atx ? (marks[0]?.to ?? node.from) : node.from
      const end = atx ? (marks[1]?.from ?? node.to) : (marks[0]?.from ?? node.to)
      const title = plainHeadingText(doc.sliceString(start, end)).replace(/\s+/g, ' ')
      if (title) { section = title; sectionAt = node.from }
      return false
    }
    if (kind === 'Task') {
      const marker = node.node.getChild('TaskMarker')
      if (!marker || marker.from < min) return false
      const line = doc.lineAt(marker.from)
      const title = doc.sliceString(marker.to, Math.min(line.to, node.to)).trim()
      rows.push({ marker: marker.from, line: line.number, done: doc.sliceString(marker.from + 1, marker.from + 2).toLowerCase() === 'x',
        title: plainHeadingText(title) || title || '未命名待办', section, sectionAt })
      return false
    }
    return ['Document', 'BulletList', 'OrderedList', 'ListItem', 'Blockquote'].includes(kind)
  } })
  return rows
}

export function filteredTasks(tasks: DocumentTask[], filter: TaskFilter): DocumentTask[] {
  return filter === 'all' ? tasks : tasks.filter(t => t.done === (filter === 'done'))
}
