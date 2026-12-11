/**
 * "Copy for Word": a passage as the HTML Word itself puts on the clipboard,
 * so formulas paste as editable Word equations (see lib/omml) and headings,
 * lists, tables and pictures keep their structure.
 */
import { folderUrl } from './export-html'

/** Pictures with relative paths point at their files, as Word cannot know the note's folder. */
export function absolutizeImages(html: string, baseDir: string | null): string {
  if (!baseDir) return html
  const base = folderUrl(baseDir)
  return html.replace(/(<img\b[^>]*?\ssrc=")([^"]+)(")/g, (all, before: string, src: string, after: string) => {
    if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(src)) return all
    try {
      return `${before}${new URL(src, base).href}${after}`
    } catch {
      return all
    }
  })
}

/**
 * Plain, thesis-like defaults (Times New Roman and 宋体, 12 pt). With Word's
 * "merge formatting" paste the target document's own styles apply instead.
 */
const STYLE = `
body, p, li, td, th { font-family: "Times New Roman", 宋体, serif; font-size: 12pt; }
h1 { font-size: 18pt; } h2 { font-size: 16pt; } h3 { font-size: 14pt; } h4, h5, h6 { font-size: 12pt; }
pre, code { font-family: Consolas, "Courier New", monospace; font-size: 10pt; }
pre { background: #f4f4f4; padding: 6pt; }
table { border-collapse: collapse; }
td, th { border: 1px solid #999; padding: 3pt 6pt; }
blockquote { margin-left: 18pt; padding-left: 8pt; border-left: 3px solid #ccc; color: #444; }
`

/** A complete clipboard document in Word's own HTML flavour. */
export function wordClipboardDocument(fragment: string): string {
  return [
    '<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" ',
    'xmlns:m="http://schemas.microsoft.com/office/2004/12/omml" xmlns="http://www.w3.org/TR/REC-html40">',
    '<head><meta http-equiv=Content-Type content="text/html; charset=utf-8">',
    '<meta name=ProgId content=Word.Document><meta name=Generator content="Microsoft Word 15">',
    `<style>${STYLE}</style></head><body>`,
    fragment,
    '</body></html>'
  ].join('')
}
