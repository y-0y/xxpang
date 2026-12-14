import { describe, expect, it } from 'vitest'
import { FILE_MARKS, fileMark } from './tree-glyph'

describe('file tree visual metadata', () => {
  it.each([
    ['读书笔记.MD', 'markdown'], ['outline.markdown', 'markdown'], ['chapter.mdx', 'markdown'],
    ['C:\\论文\\draft.final.PDF', 'pdf'], ['records.txt', 'text'], ['local.HTM', 'html'],
    ['results.CSV', 'table'], ['data.tsv', 'table'], ['配置.json', 'json'], ['附图.JPEG', 'image'],
    ['报告.DOCX', 'word'], ['表.XLSX', 'sheet'], ['讲义.pptx', 'slides'], ['资料.tar.gz', 'archive'],
    ['draft.pdf.tmp', 'file'], ['.pdf', 'file'], ['无后缀', 'file']
  ] as const)('%s uses the %s mark', (path, mark) => {
    expect(fileMark(path)).toBe(mark)
    expect(FILE_MARKS[mark][0]).toBeTruthy()
  })
})
