import type { OpenDialogOptions } from 'electron'
import type { OpenFileKind } from '../shared/ipc'

const formats = {
  markdown: { name: 'Markdown / 文本', extensions: ['md', 'markdown', 'mdx', 'txt'] },
  pdf: { name: 'PDF 文档', extensions: ['pdf'] },
  html: { name: 'HTML 文档', extensions: ['html', 'htm'] },
  data: { name: '数据文件（CSV / TSV / JSON）', extensions: ['csv', 'tsv', 'json'] }
}

export function openFileOptions(defaultDir: unknown, kind?: OpenFileKind): OpenDialogOptions {
  const all = { name: '所有文件', extensions: ['*'] }
  const common = { properties: ['openFile', 'multiSelections'] as OpenDialogOptions['properties'], defaultPath: typeof defaultDir === 'string' ? defaultDir : undefined }
  if (kind === 'pdf' || kind === 'html' || kind === 'data') {
    return { ...common, title: '打开' + formats[kind].name, filters: [formats[kind], all] }
  }
  return { ...common, filters: [
    { name: '支持的文档', extensions: Object.values(formats).flatMap((f) => f.extensions) },
    ...Object.values(formats), all
  ] }
}
