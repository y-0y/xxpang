/**
 * Syntax colors in fenced code blocks: which language a fence names, and
 * which theme color each kind of token gets. The editor and HTML/PDF export
 * both read the same table, so a block looks the same in both.
 */
import { LanguageDescription, type Language } from '@codemirror/language'
import { languages } from '@codemirror/language-data'
import { highlightCode, tagHighlighter, tags as t, type Tag } from '@lezer/highlight'

/** Fence names that mean "no highlighting". */
const PLAIN = new Set(['text', 'txt', 'plain', 'plaintext', 'console', 'output', 'log', 'none', 'nohighlight', 'shell-session'])
/** Common spellings language-data does not list. */
const ALIASES: Record<string, string> = {
  pwsh: 'powershell',
  ps1: 'powershell',
  ps: 'powershell',
  py: 'python',
  py3: 'python',
  md: 'markdown',
  kt: 'kotlin',
  rs: 'rust',
  golang: 'go',
  docker: 'dockerfile',
  patch: 'diff',
  hs: 'haskell',
  proto: 'protobuf',
  matlab: 'octave'
}

/**
 * The language a fence info string names (` ```python title="a.py" `,
 * ` ```{.python} `). Matching is exact: the library's fuzzy matching found
 * "tex" inside "text" and coloured plain output as LaTeX.
 */
export function resolveCodeLanguage(info: string, list: readonly LanguageDescription[] = languages): LanguageDescription | null {
  const name = /^\{?\.?([^\s{}]+)/.exec(info.trim())?.[1]?.toLowerCase()
  if (!name || PLAIN.has(name)) return null
  return LanguageDescription.matchLanguageName(list, ALIASES[name] ?? name, false)
}

export interface CodeToken {
  id: string
  /** Theme variable holding the color. */
  cssVar: string
  tags: Tag[]
  italic?: boolean
}

/**
 * Colors by meaning, not by grammar detail: names and punctuation stay in the
 * text color, so color only marks what a reader scans for.
 */
export const CODE_TOKENS: readonly CodeToken[] = [
  { id: 'keyword', cssVar: '--code-keyword', tags: [t.keyword, t.modifier, t.controlKeyword, t.operatorKeyword, t.definitionKeyword, t.moduleKeyword] },
  { id: 'string', cssVar: '--code-string', tags: [t.string, t.special(t.string), t.regexp, t.character] },
  { id: 'number', cssVar: '--code-number', tags: [t.number, t.bool, t.null, t.atom] },
  { id: 'comment', cssVar: '--code-comment', tags: [t.comment, t.lineComment, t.blockComment, t.docComment], italic: true },
  { id: 'meta', cssVar: '--code-comment', tags: [t.meta] },
  { id: 'func', cssVar: '--code-function', tags: [t.function(t.variableName), t.function(t.propertyName), t.macroName] },
  { id: 'type', cssVar: '--code-type', tags: [t.typeName, t.className, t.namespace] },
  { id: 'property', cssVar: '--code-property', tags: [t.propertyName, t.attributeName] },
  { id: 'tag', cssVar: '--code-tag', tags: [t.tagName] },
  { id: 'operator', cssVar: '--code-operator', tags: [t.operator, t.derefOperator] },
  { id: 'inserted', cssVar: '--success', tags: [t.inserted] },
  { id: 'deleted', cssVar: '--danger', tags: [t.deleted] },
  { id: 'invalid', cssVar: '--danger', tags: [t.invalid] }
]

/** Editor rules for `HighlightStyle.define`. */
export const codeHighlightSpecs = CODE_TOKENS.map((token) => ({
  tag: token.tags,
  color: `var(${token.cssVar})`,
  ...(token.italic ? { fontStyle: 'italic' } : {})
}))

/** Export: `tok-<id>` classes from the same table. */
const exportHighlighter = tagHighlighter(CODE_TOKENS.flatMap((token) => token.tags.map((tag) => ({ tag, class: `tok-${token.id}` }))))

export function codeTokenCss(): string {
  return CODE_TOKENS.map((token) => `.tok-${token.id} { color: var(${token.cssVar})${token.italic ? '; font-style: italic' : ''}; }`).join('\n')
}

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Highlighted HTML for exported code; plain escaped text without a language. */
export function highlightHtml(code: string, language: Language | undefined): string {
  if (!language) return escapeHtml(code)
  let html = ''
  highlightCode(
    code,
    language.parser.parse(code),
    exportHighlighter,
    (text, classes) => {
      html += classes ? `<span class="${classes}">${escapeHtml(text)}</span>` : escapeHtml(text)
    },
    () => {
      html += '\n'
    }
  )
  return html
}
