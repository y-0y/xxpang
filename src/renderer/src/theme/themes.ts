/**
 * Curated themes. Each is a small palette in the spirit of macOS system
 * colors; every other color is derived from it in tokens.ts, so a theme never
 * spells out hover, selection or separator variants by hand.
 */
import type { CodeStyle, HeadingStyle, TableStyle } from './looks'

export interface CodePalette {
  keyword: string
  string: string
  number: string
  comment: string
  func: string
  type: string
  property: string
  tag: string
  operator: string
}

/** Editorial Markdown colors (Moeka's "markdown syntax palette"). */
export interface MarkdownPalette {
  heading: string
  bold: string
  italic: string
  strikethrough: string
  inlineCode: string
  inlineCodeBackground: string
  link: string
  listMarker: string
  /** Optional color per heading level (H1..H6); `heading` is used where omitted. */
  headings?: readonly string[]
  /** Outline around inline code chips (none when omitted). */
  inlineCodeBorder?: string
}

/**
 * Raised "retro" chrome after Retroma: the window becomes a colored frame
 * holding grooved panels, and buttons get an outline plus inset 3D shading.
 */
export interface RetroPalette {
  /** Window frame behind the panels (ribbon, tab strip). */
  frame: string
  /** Groove color of panel borders. */
  groove: string
  /** 1px button outline. */
  outline: string
  /** Button face, its hover and pressed states. */
  button: string
  buttonHover: string
  buttonPressed: string
  /** Inset shadow (lower right) and light (upper left) of raised controls. */
  shade: string
  shine: string
}

export interface ThemeSpec {
  id: string
  name: string
  dark: boolean
  /** Document background. */
  background: string
  /** Source-list sidebar. */
  sidebar: string
  /** Unified toolbar above the document. */
  toolbar: string
  /** Opaque base for popovers, menus and sheets. */
  elevated: string
  border: string
  text: string
  muted: string
  bright: string
  accent: string
  accentInk?: string
  danger: string
  warning: string
  success: string
  codeBackground: string
  code: CodePalette
  /** Markdown colors; derived from the base palette when omitted. */
  markdown?: MarkdownPalette
  /** Optional signature touches; derived from the palette when omitted. */
  /** Text selection background (defaults to a tint of the accent). */
  selection?: string
  /** Background of the active file in the sidebar (defaults to a tint of the accent). */
  sidebarActive?: string
  /** Horizontal rule line color (defaults to the border). */
  rule?: string
  /** Opts into the raised retro chrome; flat macOS-style chrome when omitted. */
  retro?: RetroPalette
  /** Table look when the user leaves tables on "follow theme" (card when omitted). */
  tableStyle?: TableStyle
  /** Code block look when the user leaves code on "follow theme" (card when omitted). */
  codeStyle?: CodeStyle
  /** Heading look: accent ornaments (default) or small level labels. */
  headingStyle?: HeadingStyle
}

// Xcode-like syntax colors.
const LIGHT_CODE: CodePalette = {
  keyword: '#80517c',
  string: '#97534c',
  number: '#655b88',
  comment: '#576770',
  func: '#426b70',
  type: '#695679',
  property: '#7a5a05',
  tag: '#80517c',
  operator: '#5c6370'
}

export const DARK_CODE: CodePalette = {
  keyword: '#e7a2bc',
  string: '#dea698',
  number: '#d9c97c',
  comment: '#8b9aa8',
  func: '#78c2b3',
  type: '#c9b5de',
  property: '#99c8d3',
  tag: '#e7a2bc',
  operator: '#c8c8cc'
}

// Wasp-inspired code palettes: gold keywords, olive strings, teal functions.
const WASP_DARK_CODE: CodePalette = {
  keyword: '#ddbd72',
  string: '#a9b665',
  number: '#d3869b',
  comment: '#a09484',
  func: '#83a598',
  type: '#e8d49a',
  property: '#8ec07c',
  tag: '#d9a77b',
  operator: '#d4c9a8'
}

const WASP_LIGHT_CODE: CodePalette = {
  keyword: '#824b32',
  string: '#3f6b22',
  number: '#8f3f71',
  comment: '#6f6455',
  func: '#3d6b5c',
  type: '#8f5514',
  property: '#5f6b1a',
  tag: '#a8471a',
  operator: '#5c5044'
}

// Retroma code palettes: the theme's 16-hue swatches at its text lightness.
const RETROMA_LIGHT_CODE: CodePalette = {
  keyword: '#675796',
  string: '#3c723d',
  number: '#8a551a',
  comment: '#5d715e',
  func: '#306799',
  type: '#825b0c',
  property: '#007368',
  tag: '#944a44',
  operator: '#00707f'
}

const RETROMA_DARK_CODE: CodePalette = {
  keyword: '#b9a6f5',
  string: '#93c98e',
  number: '#e6a76a',
  comment: '#8d8b97',
  func: '#86b8ec',
  type: '#dcb46a',
  property: '#7ccbbf',
  tag: '#ec948b',
  operator: '#8fc6d6'
}

// 素笺 code palettes: warm, quiet tokens that echo the terracotta/sage accents.
const SUJIAN_LIGHT_CODE: CodePalette = {
  keyword: '#a15d3e',
  string: '#487552',
  number: '#86642a',
  comment: '#6d6c69',
  func: '#4f6a8c',
  type: '#7a5f86',
  property: '#66703f',
  tag: '#a15d3e',
  operator: '#6a6965'
}

const SUJIAN_DARK_CODE: CodePalette = {
  keyword: '#e0a07d',
  string: '#98c5a0',
  number: '#d9bb85',
  comment: '#878683',
  func: '#9db5d6',
  type: '#c4abd0',
  property: '#bcc394',
  tag: '#e0a07d',
  operator: '#b5b4b0'
}

export const THEMES: readonly ThemeSpec[] = [
  {
    id: 'sage',
    name: '鼠尾草 Sage',
    dark: false,
    background: '#f8faf6',
    sidebar: '#edf1ea',
    toolbar: '#f5f8f3',
    elevated: '#fcfdfb',
    border: '#d9e0d6',
    text: '#27312a',
    muted: '#58665b',
    bright: '#111a14',
    accent: '#456e54',
    danger: '#ad3a3a',
    warning: '#875c00',
    success: '#2c6e45',
    codeBackground: '#eef2eb',
    code: LIGHT_CODE
  },
  // After santiyounger's MIT-licensed Wasp theme for Obsidian: cream paper,
  // burnt-amber headings stepping darker by level, teal inline code.
  {
    id: 'wasp-light',
    name: '黄蜂 Wasp',
    dark: false,
    background: '#faf6f0',
    sidebar: '#eee7dc',
    toolbar: '#f5efe6',
    elevated: '#fffcf7',
    border: '#d9ccb8',
    text: '#2c2419',
    muted: '#5c5044',
    bright: '#1f1a14',
    accent: '#824b32',
    danger: '#b3261e',
    warning: '#8a5d00',
    success: '#416a2b',
    codeBackground: '#ede6da',
    code: WASP_LIGHT_CODE,
    selection: 'rgba(203, 167, 106, 0.4)',
    sidebarActive: '#e7d9c7',
    rule: '#dfc7aa',
    markdown: {
      heading: '#9a4e12',
      headings: ['#9a4e12', '#924e14', '#8f5514', '#8f4f14', '#7a4310', '#6b3a0e'],
      bold: '#824b32',
      italic: '#6b5e4f',
      strikethrough: '#7a6f5f',
      inlineCode: '#3d6b5c',
      inlineCodeBackground: '#ede6da',
      link: '#9b4218',
      listMarker: '#a85c18'
    }
  },
  {
    id: 'slate',
    name: '石板 Slate',
    dark: true,
    background: '#252c29',
    sidebar: '#1c211f',
    toolbar: '#202623',
    elevated: '#2b322f',
    border: '#33383f',
    text: '#e8ede8',
    muted: '#9aa3ad',
    bright: '#f6f8fa',
    accent: '#d5b180',
    danger: '#ff7b72',
    warning: '#e8c06a',
    success: '#7ccf8a',
    codeBackground: '#1f2328',
    code: DARK_CODE,
    markdown: {
      heading: '#edf1ed',
      bold: '#e1e8e3',
      italic: '#c5d1cb',
      strikethrough: '#929aa4',
      inlineCode: '#f2c27a',
      inlineCodeBackground: '#2a2f36',
      link: '#9bbddd',
      listMarker: '#abbcb4'
    }
  },
  // After the Wasp theme's dark variant: charcoal, gold H1 then pale gold,
  // amber and neutral levels, teal links and inline code, gold rules.
  {
    id: 'wasp',
    name: '黄蜂 Wasp',
    dark: true,
    background: '#242424',
    sidebar: '#191919',
    toolbar: '#1f1f1f',
    elevated: '#2c2c2b',
    border: '#3d3a30',
    text: '#e9e2d0',
    muted: '#bdae93',
    bright: '#fffbea',
    accent: '#ddbd72',
    danger: '#fb6a5a',
    warning: '#d1a66f',
    success: '#a9b665',
    codeBackground: '#2e2e2c',
    code: WASP_DARK_CODE,
    sidebarActive: '#494233',
    rule: '#7b6a49',
    markdown: {
      heading: '#ddbd72',
      headings: ['#ddbd72', '#e8d49a', '#d1a66f', '#dddad3', '#c9bea8', '#bdae93'],
      bold: '#ddbd72',
      italic: '#c9bea8',
      strikethrough: '#9a9284',
      inlineCode: '#83a598',
      inlineCodeBackground: '#323230',
      link: '#83a598',
      listMarker: '#ddbd72'
    }
  },
  // After emarpiee's Retroma theme for Obsidian, resolved from its oklch
  // formulas with the Style Settings accents #9ad49e (light) and #1f182d
  // (dark). Markdown colors stay soft (under 0.1 OKLCH chroma, lavender
  // accent after a pale #e7e2fd chip the user likes) yet distinct: headings
  // run Retroma's red-to-indigo order dusted down; bold is lavender, italic
  // mauve, links slate blue, each kept apart from the text and each other.
  {
    id: 'retroma-light',
    name: '复古 Retroma',
    dark: false,
    background: '#f5f7eb',
    sidebar: '#e9eddf',
    toolbar: '#e9eddf',
    elevated: '#fafbf1',
    border: '#bfcab9',
    text: '#3a4d3b',
    muted: '#556956',
    bright: '#1a2c1b',
    accent: '#645992',
    danger: '#944a44',
    warning: '#8a551a',
    success: '#3c723d',
    codeBackground: '#eef1e5',
    code: RETROMA_LIGHT_CODE,
    selection: 'rgba(190, 182, 232, 0.55)',
    sidebarActive: '#e8e4fe',
    rule: '#90a591',
    markdown: {
      heading: '#864541',
      headings: ['#864541', '#7f4d20', '#73621c', '#1f7265', '#295f8a', '#51548c'],
      bold: '#4f417e',
      italic: '#7c4b6c',
      strikethrough: '#556956',
      inlineCode: '#5c5189',
      inlineCodeBackground: '#e8e4fe',
      link: '#386e99',
      listMarker: '#556956'
    },
    retro: {
      frame: '#cbd6c3',
      groove: '#cbd6c3',
      outline: '#82927f',
      button: '#f5f7eb',
      buttonHover: '#fafbf3',
      buttonPressed: '#dce3d1',
      shade: 'rgba(67, 88, 63, 0.2)',
      shine: 'rgba(255, 255, 255, 0.65)'
    }
  },
  {
    id: 'retroma',
    name: '复古 Retroma',
    dark: true,
    // Dusk ink rather than black: a deep blue-violet charcoal, the frame a
    // step darker than the panels, soft bevels, colors kept gentle.
    background: '#1e2029',
    sidebar: '#1b1d25',
    toolbar: '#16171e',
    elevated: '#272934',
    border: '#353742',
    text: '#d0cdd8',
    muted: '#a4a2ae',
    bright: '#eceaf2',
    accent: '#b4abe0',
    danger: '#ec8f86',
    warning: '#e3a35a',
    success: '#86c48a',
    codeBackground: '#1a1b23',
    code: RETROMA_DARK_CODE,
    selection: 'rgba(180, 171, 224, 0.24)',
    sidebarActive: '#2c2e3b',
    rule: '#4e505c',
    markdown: {
      heading: '#f1a7a4',
      headings: ['#f1a7a4', '#e4b380', '#bfc481', '#80d1b7', '#88c6f1', '#beb4f2'],
      bold: '#bbacee',
      italic: '#d992b3',
      strikethrough: '#a09da8',
      inlineCode: '#b3b1f5',
      inlineCodeBackground: '#2b2940',
      link: '#7ac9ef',
      listMarker: '#a4a2ae'
    },
    retro: {
      frame: '#16171e',
      groove: '#2d2f3a',
      outline: '#434650',
      button: '#252733',
      buttonHover: '#2e313e',
      buttonPressed: '#1b1c24',
      shade: 'rgba(0, 0, 0, 0.42)',
      shine: 'rgba(255, 255, 255, 0.07)'
    }
  },
  // 素笺: a quiet, flat note page after a minimalist Obsidian setup the user
  // likes, in a cream white that stays white first: neutral grey text, small H1-H6 level
  // labels with a fine rule under H1, muted terracotta bold, sage links and
  // italics, outlined code chips, and full-grid tables. Accents stay soft.
  {
    id: 'sujian-light',
    name: '素笺 Sujian',
    dark: false,
    background: '#fefdf9',
    sidebar: '#fefdf9',
    toolbar: '#fbfaf6',
    elevated: '#ffffff',
    border: '#e7e6e2',
    text: '#43423f',
    muted: '#6a6965',
    bright: '#22221f',
    accent: '#487552',
    danger: '#a8483a',
    warning: '#8c6220',
    success: '#487552',
    codeBackground: '#f7f6f2',
    code: SUJIAN_LIGHT_CODE,
    selection: 'rgba(72, 117, 82, 0.16)',
    rule: '#dfdeda',
    tableStyle: 'grid',
    headingStyle: 'labeled',
    markdown: {
      heading: '#2c2b28',
      bold: '#a15d3e',
      italic: '#487552',
      strikethrough: '#74736f',
      inlineCode: '#43423f',
      inlineCodeBackground: '#fcfbf8',
      inlineCodeBorder: '#dfdeda',
      link: '#487552',
      listMarker: '#6a6965'
    }
  },
  {
    id: 'sujian',
    name: '素笺 Sujian',
    dark: true,
    background: '#171614',
    sidebar: '#1d1d1b',
    toolbar: '#1a1917',
    elevated: '#252421',
    border: '#31302d',
    text: '#dfdeda',
    muted: '#a9a8a3',
    bright: '#f6f5f1',
    accent: '#98c5a0',
    danger: '#e39585',
    warning: '#d9bb85',
    success: '#98c5a0',
    codeBackground: '#1f1e1c',
    code: SUJIAN_DARK_CODE,
    selection: 'rgba(152, 197, 160, 0.2)',
    rule: '#40403d',
    tableStyle: 'grid',
    headingStyle: 'labeled',
    markdown: {
      heading: '#f0eeea',
      bold: '#e0a07d',
      italic: '#98c5a0',
      strikethrough: '#93928f',
      inlineCode: '#dfdeda',
      inlineCodeBackground: '#21201e',
      inlineCodeBorder: '#40403d',
      link: '#98c5a0',
      listMarker: '#a9a8a3'
    }
  },
  {
    id: 'sakura-cream',
    name: '樱花奶霜 Sakura Cream',
    dark: false,
    background: '#fdf9f6',
    sidebar: '#f4e9ea',
    toolbar: '#f8efee',
    elevated: '#fffaf8',
    border: '#e5d9dc',
    text: '#40343b',
    muted: '#70616b',
    bright: '#3b2d35',
    accent: '#95586b',
    danger: '#994658',
    warning: '#845d37',
    success: '#4f6d59',
    codeBackground: '#f5edee',
    code: {
      keyword: '#86546f',
      string: '#476851',
      number: '#8a563f',
      comment: '#73676f',
      func: '#536781',
      type: '#6c587e',
      property: '#776039',
      tag: '#925166',
      operator: '#574954'
    },
    selection: '#eedbe1',
    rule: '#ceb4bc',
    markdown: {
      heading: '#805467',
      bold: '#8c4e62',
      italic: '#6d5b75',
      strikethrough: '#7b6670',
      inlineCode: '#744b60',
      inlineCodeBackground: '#f3e3e8',
      inlineCodeBorder: '#c5a2ae',
      link: '#5e637f',
      listMarker: '#85606f'
    }
  },
  {
    id: 'soft-white',
    name: '柔白 Soft White',
    dark: false,
    background: '#f7f7f3',
    sidebar: '#f1f2ee',
    toolbar: '#f4f5f1',
    elevated: '#fdfdfb',
    border: '#d9dad7',
    text: '#28312d',
    muted: '#626568',
    bright: '#202224',
    accent: '#376998',
    danger: '#984744',
    warning: '#815c31',
    success: '#496656',
    codeBackground: '#f0f0ee',
    code: {
      keyword: '#584e65',
      string: '#425e54',
      number: '#72533f',
      comment: '#65686b',
      func: '#40576c',
      type: '#615535',
      property: '#494e58',
      tag: '#644854',
      operator: '#44474a'
    }
  },
  {
    // A drafting table at night: grained warm charcoal, ruler-tick rules,
    // framed figures and grid-paper code (theme/looks.ts draftingCss).
    id: 'drafting',
    name: '制图 Drafting',
    dark: true,
    background: '#2b2c2a',
    sidebar: '#242523',
    toolbar: '#262725',
    elevated: '#353633',
    border: '#454641',
    text: '#e2dfd8',
    muted: '#a5a29a',
    bright: '#f5f3ee',
    accent: '#b3a7e4',
    danger: '#e8968a',
    warning: '#e3ad5c',
    success: '#9cc79a',
    codeBackground: '#252624',
    code: {
      keyword: '#c4b8f2',
      string: '#e5c286',
      number: '#eea990',
      comment: '#8f8c84',
      func: '#a5c6e6',
      type: '#dcc6a8',
      property: '#a9cfc1',
      tag: '#c4b8f2',
      operator: '#c9c6be'
    },
    selection: 'rgba(179, 167, 228, 0.26)',
    sidebarActive: '#3a3b38',
    rule: '#77786f',
    tableStyle: 'grid',
    codeStyle: 'grid',
    markdown: {
      heading: '#f3f1ec',
      bold: '#f7f5f0',
      italic: '#cdc8bd',
      strikethrough: '#a39f95',
      inlineCode: '#ebe6da',
      inlineCodeBackground: '#363733',
      inlineCodeBorder: '#4d4e48',
      link: '#bfb3ef',
      listMarker: '#e3a64f'
    }
  }
]

export function findTheme(id: string, dark: boolean): ThemeSpec {
  return (
    THEMES.find((theme) => theme.id === id && theme.dark === dark) ??
    THEMES.find((theme) => theme.dark === dark)!
  )
}
