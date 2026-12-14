import { extname, isImagePath, isMarkdownPath } from './paths'

/** Visual metadata only. This does not change which editor opens a file. */
export const FILE_MARKS = {
  markdown: ['Markdown 文档', '#5d5078', '#bdb0d2'],
  pdf: ['PDF 文档', '#914b40', '#dda092'],
  text: ['纯文本', '#56655d', '#a9bab0'],
  html: ['HTML 网页', '#795637', '#d2ad8c'],
  table: ['CSV / TSV 表格', '#466856', '#a2bda9'],
  json: ['JSON 数据', '#56627f', '#b1bcde'],
  image: ['图片', '#3f6973', '#97bbc3'],
  word: ['文字文档（Word 等）', '#3e607e', '#a1b8d5'],
  sheet: ['电子表格', '#3e6654', '#9fc2ae'],
  slides: ['演示文稿', '#875742', '#d9ad96'],
  archive: ['压缩包', '#786344', '#c9b48e'],
  file: ['文件', '#5d666b', '#b1bcc1']
} as const
export type FileMark = keyof typeof FILE_MARKS

export function fileMark(path: string): FileMark {
  if (isMarkdownPath(path)) return 'markdown'
  if (isImagePath(path)) return 'image'
  switch (extname(path)) {
    case '.pdf': return 'pdf'
    case '.txt': case '.log': return 'text'
    case '.html': case '.htm': return 'html'
    case '.csv': case '.tsv': return 'table'
    case '.json': return 'json'
    case '.doc': case '.docx': case '.odt': case '.rtf': return 'word'
    case '.xls': case '.xlsx': case '.xlsm': case '.ods': return 'sheet'
    case '.ppt': case '.pptx': case '.odp': return 'slides'
    case '.zip': case '.7z': case '.rar': case '.gz': case '.tar': case '.xz': return 'archive'
    default: return 'file'
  }
}
