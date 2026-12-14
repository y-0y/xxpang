// Recovery data is private to this installation. Its source path is a label, not a save target.
export interface DraftContent {
  title: string
  sourcePath: string | null
  text: string
  eol: '\n' | '\r\n'
  bom: boolean
  markdown: boolean
}
export interface DraftInfo {
  id: string
  title: string
  sourcePath: string | null
  savedAt: number
}
export const MAX_DRAFT_BYTES = 4 * 1024 * 1024
