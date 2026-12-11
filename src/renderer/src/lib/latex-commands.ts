/**
 * LaTeX commands KaTeX draws, with a short description. Shared by formula
 * autocomplete and the formula checker ("did you mean \alpha?").
 *
 * `snippet` uses CodeMirror snippet syntax: ${} marks where the cursor goes
 * next (Tab moves on).
 */
export interface LatexCommand {
  name: string
  detail: string
  snippet?: string
  /** Sort weight: common commands first. */
  boost?: number
}

const greek = (names: string, detail: string): LatexCommand[] =>
  names.split(' ').map((name) => ({ name, detail: `${detail} ${name}` }))

const plain = (names: string, detail: string, boost = 0): LatexCommand[] =>
  names.split(' ').map((name) => ({ name, detail, boost }))

/** Commands that take one argument: `\name{}`. */
const oneArg = (names: string, detail: string, boost = 0): LatexCommand[] =>
  names.split(' ').map((name) => ({ name, detail, snippet: `\\${name}{\${}}`, boost }))

export const LATEX_COMMANDS: LatexCommand[] = [
  // Structures
  { name: 'frac', detail: '分数', snippet: '\\frac{${分子}}{${分母}}', boost: 10 },
  { name: 'dfrac', detail: '分数（显示大小）', snippet: '\\dfrac{${}}{${}}', boost: 4 },
  { name: 'tfrac', detail: '分数（文字大小）', snippet: '\\tfrac{${}}{${}}' },
  { name: 'sqrt', detail: '根号', snippet: '\\sqrt{${}}', boost: 9 },
  { name: 'binom', detail: '二项式系数', snippet: '\\binom{${n}}{${k}}', boost: 3 },
  { name: 'left', detail: '可伸缩左括号（配 \\right）', snippet: '\\left(${} \\right)', boost: 6 },
  { name: 'right', detail: '可伸缩右括号', boost: 2 },
  { name: 'begin', detail: '环境', snippet: '\\begin{${环境}}\n\t${}\n\\end{${环境}}', boost: 6 },
  { name: 'end', detail: '结束环境', snippet: '\\end{${}}' },
  { name: 'tag', detail: '自定义编号', snippet: '\\tag{${}}' },
  { name: 'label', detail: '公式标签（配 \\eqref 引用）', snippet: '\\label{eq:${}}', boost: 3 },
  { name: 'eqref', detail: '引用公式编号 (1)', snippet: '\\eqref{eq:${}}', boost: 3 },
  { name: 'ref', detail: '引用公式编号 1', snippet: '\\ref{eq:${}}' },
  { name: 'nonumber', detail: '本行不编号' },
  { name: 'notag', detail: '本行不编号' },
  // Big operators
  { name: 'sum', detail: '求和 ∑', snippet: '\\sum_{${i=1}}^{${n}}', boost: 9 },
  { name: 'prod', detail: '连乘 ∏', snippet: '\\prod_{${i=1}}^{${n}}', boost: 4 },
  { name: 'int', detail: '积分 ∫', snippet: '\\int_{${a}}^{${b}}', boost: 9 },
  { name: 'iint', detail: '二重积分 ∬', boost: 2 },
  { name: 'iiint', detail: '三重积分 ∭' },
  { name: 'oint', detail: '环路积分 ∮' },
  { name: 'lim', detail: '极限', snippet: '\\lim_{${x \\to 0}}', boost: 7 },
  { name: 'bigcup', detail: '大并 ⋃' },
  { name: 'bigcap', detail: '大交 ⋂' },
  ...plain('max min sup inf arg argmax argmin', '算子', 5),
  ...plain('log ln exp lg det dim ker deg gcd Pr', '函数名', 3),
  ...plain('sin cos tan cot sec csc arcsin arccos arctan sinh cosh tanh', '三角函数', 3),
  { name: 'operatorname', detail: '自定义算子名', snippet: '\\operatorname{${}}', boost: 2 },
  // Fonts and text
  ...oneArg('mathrm', '正体', 7),
  ...oneArg('mathbf', '粗体', 6),
  ...oneArg('boldsymbol', '粗体（含希腊字母）', 6),
  ...oneArg('mathit', '斜体'),
  ...oneArg('mathcal', '花体', 3),
  ...oneArg('mathbb', '黑板粗体 ℝ', 5),
  ...oneArg('mathsf', '无衬线体'),
  ...oneArg('mathscr', '手写体'),
  ...oneArg('mathfrak', '哥特体'),
  ...oneArg('text', '普通文字', 6),
  ...oneArg('textbf', '文字粗体'),
  // Accents
  ...oneArg('hat', '尖帽 x̂', 4),
  ...oneArg('bar', '横线 x̄', 4),
  ...oneArg('vec', '矢量箭头', 4),
  ...oneArg('tilde', '波浪 x̃', 3),
  ...oneArg('dot', '一阶导点'),
  ...oneArg('ddot', '二阶导点'),
  ...oneArg('widehat', '宽尖帽'),
  ...oneArg('widetilde', '宽波浪'),
  ...oneArg('overline', '上横线', 3),
  ...oneArg('underline', '下横线'),
  ...oneArg('overbrace', '上花括号'),
  ...oneArg('underbrace', '下花括号'),
  ...oneArg('overrightarrow', '上箭头'),
  // Greek
  ...greek('alpha beta gamma delta epsilon varepsilon zeta eta theta vartheta iota kappa lambda mu nu xi pi varpi rho varrho sigma varsigma tau upsilon phi varphi chi psi omega', '希腊字母'),
  ...greek('Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega', '大写希腊字母'),
  // Relations
  ...plain('le leq ge geq neq ne approx equiv sim simeq cong propto ll gg', '关系', 4),
  ...plain('in notin ni subset subseteq supset supseteq', '集合关系', 3),
  ...plain('to rightarrow leftarrow Rightarrow Leftarrow leftrightarrow Leftrightarrow implies iff mapsto longrightarrow uparrow downarrow', '箭头', 3),
  // Binary operators
  ...plain('times div cdot pm mp ast star circ bullet oplus otimes cup cap setminus wedge vee land lor', '运算', 4),
  // Symbols
  ...plain('infty partial nabla forall exists nexists neg emptyset varnothing ell hbar prime angle perp parallel triangle Box', '符号', 3),
  ...plain('cdots ldots dots vdots ddots', '省略号', 4),
  // Spacing
  ...plain('quad qquad', '空格', 3),
  // Sizes
  ...plain('big Big bigg Bigg displaystyle textstyle', '大小'),
  // Misc
  ...plain('lvert rvert lVert rVert langle rangle lceil rceil lfloor rfloor', '定界符', 2),
  ...plain('not color', '其他')
]

const BY_NAME = new Map(LATEX_COMMANDS.map((c) => [c.name, c]))

/** Environments offered after `\begin{`. */
export const LATEX_ENVIRONMENTS: { name: string; detail: string }[] = [
  { name: 'aligned', detail: '多行对齐（放在公式块内）' },
  { name: 'cases', detail: '分段函数' },
  { name: 'pmatrix', detail: '矩阵 ( )' },
  { name: 'bmatrix', detail: '矩阵 [ ]' },
  { name: 'vmatrix', detail: '行列式 | |' },
  { name: 'matrix', detail: '无括号矩阵' },
  { name: 'array', detail: '阵列' },
  { name: 'equation', detail: '带编号的公式' },
  { name: 'equation*', detail: '不编号的公式' },
  { name: 'align', detail: '带编号的多行对齐' },
  { name: 'align*', detail: '不编号的多行对齐' },
  { name: 'gather', detail: '带编号的多行居中' },
  { name: 'gather*', detail: '不编号的多行居中' },
  { name: 'split', detail: '拆分长公式' },
  { name: 'gathered', detail: '多行居中（放在公式块内）' },
  { name: 'Bmatrix', detail: '矩阵 { }' },
  { name: 'Vmatrix', detail: '双竖线矩阵' },
  { name: 'smallmatrix', detail: '行内小矩阵' }
]

/**
 * Edit distance where swapping two neighbouring letters ("alpah") counts as
 * one edit (optimal string alignment). Names are short, so a full table is fine.
 */
export function editDistance(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)])
  for (let j = 1; j <= b.length; j++) d[0][j] = j
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1)
    }
  }
  return d[a.length][b.length]
}

/** The closest known command to a misspelled one, if it is close. */
export function suggestCommand(name: string): string | null {
  const cap = name.length <= 3 ? 1 : 2
  let best: string | null = null
  let bestDistance = cap + 1
  for (const command of LATEX_COMMANDS) {
    if (Math.abs(command.name.length - name.length) > cap) continue
    const d = editDistance(name, command.name)
    if (d < bestDistance || (d === bestDistance && best && (command.boost ?? 0) > (BY_NAME.get(best)?.boost ?? 0))) {
      best = command.name
      bestDistance = d
    }
  }
  return bestDistance <= cap ? best : null
}
