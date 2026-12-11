/**
 * Formula checker. Two kinds of problems:
 * - errors KaTeX reports (shown red), explained in Chinese, with a
 *   "did you mean" fix for misspelled commands (\alpah → \alpha);
 * - silent mistakes KaTeX happily draws wrong: a missing backslash before
 *   a command ("mathrm{LB}" → italic m·a·t·h·r·m) or a bare name
 *   ("^{max}", "alpha") that becomes a row of italic letters.
 *
 * Fixes are plain text edits, so they apply equally to a formula's TeX and
 * to its source in the document.
 */
import katex from 'katex'
import { suggestCommand } from './latex-commands'

export interface MathIssue {
  severity: 'error' | 'warning'
  message: string
  /** Short description of the automatic fix, when there is one. */
  fixLabel?: string
}

/** Commands whose argument is text, not math: words inside are not checked. */
const TEXT_ARGUMENT = new Set(['text', 'textbf', 'textit', 'textrm', 'texttt', 'mathrm', 'mathtt', 'mathsf', 'operatorname', 'begin', 'end', 'label', 'eqref', 'ref', 'tag', 'color', 'textcolor'])

/** Commands that take an argument, often typed without their backslash. */
const ARGUMENT_COMMANDS = 'mathrm|mathbf|mathit|mathcal|mathbb|mathsf|boldsymbol|textbf|text|operatorname|dfrac|tfrac|frac|sqrt|binom|hat|bar|vec|tilde|widehat|widetilde|overline|underline'
const MISSING_BEFORE_ARG = new RegExp(`(?<![\\\\a-zA-Z])(${ARGUMENT_COMMANDS})(?=\\s*\\{)`, 'g')

/** Names that, written without a backslash, become a row of italic letters. */
const GREEK =
  'alpha|beta|gamma|delta|epsilon|varepsilon|zeta|eta|theta|vartheta|iota|kappa|lambda|mu|nu|xi|pi|varpi|rho|varrho|sigma|varsigma|tau|upsilon|phi|varphi|chi|psi|omega|' +
  'Gamma|Delta|Theta|Lambda|Xi|Pi|Sigma|Upsilon|Phi|Psi|Omega'
const OPERATORS = 'max|min|sup|inf|lim|log|ln|exp|sin|cos|tan|infty|partial|nabla|cdot|times|leq|geq|neq|approx'
// Argument commands too: "boldsymbol x" is as wrong as "boldsymbol{x}".
const BARE_NAME = new RegExp(`(?<![\\\\a-zA-Z])(${GREEK}|${OPERATORS}|${ARGUMENT_COMMANDS})(?![a-zA-Z])`, 'g')
const GREEK_SET = new Set(GREEK.split('|'))

/**
 * The text with the arguments of text-like commands (\text{…}, \mathrm{…},
 * \begin{…}) blanked out, keeping every position.
 */
function maskTextArguments(source: string): string {
  const chars = source.split('')
  const command = /\\([a-zA-Z]+)\*?\s*\{/g
  for (let m = command.exec(source); m; m = command.exec(source)) {
    if (!TEXT_ARGUMENT.has(m[1])) continue
    let depth = 1
    let i = m.index + m[0].length
    for (; i < source.length && depth > 0; i++) {
      const c = source[i]
      if (c === '\\') {
        chars[i] = ' '
        if (i + 1 < source.length) chars[++i] = ' '
        continue
      }
      if (c === '{') depth++
      else if (c === '}' && --depth === 0) break
      chars[i] = ' '
    }
  }
  return chars.join('')
}

/** Positions where a backslash is missing, with the command it starts. */
function missingBackslashes(source: string): { at: number; name: string; kind: 'argument' | 'name' }[] {
  const masked = maskTextArguments(source)
  const found: { at: number; name: string; kind: 'argument' | 'name' }[] = []
  for (const m of masked.matchAll(MISSING_BEFORE_ARG)) found.push({ at: m.index!, name: m[1], kind: 'argument' })
  for (const m of masked.matchAll(BARE_NAME)) {
    if (!found.some((f) => f.at === m.index)) found.push({ at: m.index!, name: m[1], kind: 'name' })
  }
  return found.sort((a, b) => a.at - b.at)
}

/** \label, \eqref, \ref: handled by the app (equation references), not KaTeX. */
export function stripReferences(tex: string): string {
  return tex.replace(/\\(?:label|eqref|ref)\s*\{[^{}]*\}/g, '')
}

const parseCache = new Map<string, string | null>()

/** KaTeX's parse error for a formula, or null. Cached. */
function parseError(tex: string): string | null {
  const key = stripReferences(tex)
  let error = parseCache.get(key)
  if (error === undefined) {
    try {
      katex.renderToString(key, { displayMode: true, throwOnError: true, strict: 'ignore', trust: false })
      error = null
    } catch (e) {
      error = e instanceof Error ? e.message : String(e)
    }
    if (parseCache.size > 2000) parseCache.clear()
    parseCache.set(key, error)
  }
  return error
}

/** KaTeX's English message, explained in Chinese. */
export function explainError(message: string): { text: string; replace?: { from: string; to: string } } {
  const raw = message.replace(/^KaTeX parse error:\s*/, '')
  const undefinedCommand = /Undefined control sequence: \\([a-zA-Z]+)/.exec(raw)
  if (undefinedCommand) {
    const name = undefinedCommand[1]
    const suggestion = suggestCommand(name)
    return suggestion
      ? { text: `未知命令 \\${name}，是不是想写 \\${suggestion}？`, replace: { from: name, to: suggestion } }
      : { text: `未知命令 \\${name}（KaTeX 不支持或拼写有误）` }
  }
  if (/No such environment: ([\w*]+)/.test(raw)) return { text: `未知环境 ${/No such environment: ([\w*]+)/.exec(raw)![1]}` }
  if (/Unexpected end of input|Expected '\}'|expected '\}'/.test(raw)) return { text: '缺少右花括号 }（花括号没有成对）' }
  if (/Expected 'EOF', got '\}'|Unexpected character: '\}'|Extra \}/.test(raw)) return { text: '多余的右花括号 }' }
  if (/\\right|\\left/.test(raw)) return { text: '\\left 与 \\right 没有成对出现' }
  if (/Double subscript|Double superscript/.test(raw)) return { text: '同一处有两个下标或上标，请用花括号分组，如 x_{ij} 或 {x_i}_j' }
  if (/&/.test(raw) && /align|Expected|Misplaced/.test(raw)) return { text: '对齐符号 & 只能用在 aligned、cases、matrix 等环境中' }
  return { text: `公式无法解析：${raw.replace(/ at position \d+:[\s\S]*$/, '')}` }
}

/**
 * Braces made to pair up: a `}` with no `{` is dropped, missing `}` are added
 * at the end (before trailing spaces and quote markers). Escaped \{ \} count
 * as text.
 */
export function balanceBraces(source: string): string {
  let depth = 0
  const drop: number[] = []
  for (let i = 0; i < source.length; i++) {
    const c = source[i]
    if (c === '\\') i++
    else if (c === '{') depth++
    else if (c === '}') {
      if (depth === 0) drop.push(i)
      else depth--
    }
  }
  let out = source
  for (let k = drop.length - 1; k >= 0; k--) out = out.slice(0, drop[k]) + out.slice(drop[k] + 1)
  if (depth > 0) {
    const tail = /(\s*(?:>[ \t]*)*)$/.exec(out)?.[0] ?? ''
    out = out.slice(0, out.length - tail.length) + '}'.repeat(depth) + tail
  }
  return out
}

/** What `balanceBraces` would do, in words. */
function braceFixLabel(tex: string): string | undefined {
  let opens = 0
  let closes = 0
  for (let i = 0; i < tex.length; i++) {
    if (tex[i] === '\\') i++
    else if (tex[i] === '{') opens++
    else if (tex[i] === '}') closes++
  }
  if (balanceBraces(tex) === tex) return undefined
  return opens > closes ? `在末尾补上 ${'}'.repeat(opens - closes)}` : '删除多余的 }'
}

/** Every problem in a formula, errors first. */
export function checkTex(tex: string): MathIssue[] {
  const issues: MathIssue[] = []
  const error = parseError(tex)
  if (error) {
    const explained = explainError(error)
    issues.push({
      severity: 'error',
      message: explained.text,
      fixLabel: explained.replace ? `\\${explained.replace.from} → \\${explained.replace.to}` : braceFixLabel(tex)
    })
  }
  const seen = new Set<string>()
  for (const miss of missingBackslashes(tex)) {
    if (seen.has(miss.name)) continue
    seen.add(miss.name)
    const message =
      miss.kind === 'argument'
        ? `“${miss.name}{” 前缺少反斜杠，应写作 \\${miss.name}{…}`
        : GREEK_SET.has(miss.name)
          ? `“${miss.name}” 会显示成一串斜体字母，希腊字母应写作 \\${miss.name}`
          : `“${miss.name}” 会显示成斜体字母 ${miss.name.split('').join('·')}，应写作 \\${miss.name}`
    issues.push({ severity: 'warning', message, fixLabel: `${miss.name} → \\${miss.name}` })
  }
  return issues
}

/** Whether `fixTex` would change anything. */
export function canFix(tex: string): boolean {
  return fixTex(tex) !== tex
}

/**
 * Applies every automatic fix: adds missing backslashes and corrects
 * misspelled commands KaTeX does not know. Works on raw source too (quote
 * markers and indentation are left alone).
 */
export function fixTex(source: string): string {
  let text = source
  const misses = missingBackslashes(text)
  for (let i = misses.length - 1; i >= 0; i--) text = text.slice(0, misses[i].at) + '\\' + text.slice(misses[i].at)
  // One unknown command is reported at a time; fix them one by one.
  for (let round = 0; round < 8; round++) {
    const error = parseError(text.replace(/^[ \t]*>[ \t]?/gm, ''))
    const replace = error ? explainError(error).replace : undefined
    if (!replace) break
    const next = text.replace(new RegExp(`\\\\${replace.from}(?![a-zA-Z])`, 'g'), `\\${replace.to}`)
    if (next === text) break
    text = next
  }
  // Unpaired braces: only when the formula does not parse as it is.
  if (parseError(text.replace(/^[ \t]*>[ \t]?/gm, ''))) text = balanceBraces(text)
  return text
}
