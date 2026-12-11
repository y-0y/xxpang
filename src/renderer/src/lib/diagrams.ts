/**
 * Diagram code blocks -> SVG. Mermaid renders in this process (loaded on
 * first use, fully offline); PlantUML goes to the main process, which runs
 * the bundled jar with the local Java. Results are cached per theme.
 */
import { mix } from '../theme/color'
import type { ThemeSpec } from '../theme/themes'
import { call, errorMessage } from './api'

export type DiagramKind = 'mermaid' | 'plantuml'

export interface DiagramStyle {
  theme: ThemeSpec
  fontFamily: string
}

export type DiagramResult = { ok: true; svg: string } | { ok: false; error: string }

export function diagramKind(info: string): DiagramKind | null {
  const name = info.trim().split(/\s+/)[0]?.toLowerCase() ?? ''
  if (name === 'mermaid') return 'mermaid'
  if (name === 'plantuml' || name === 'puml' || name === 'uml') return 'plantuml'
  return null
}

export const DIAGRAM_LABEL: Record<DiagramKind, string> = { mermaid: 'Mermaid', plantuml: 'PlantUML' }

/** Mermaid colors derived from the app theme, so diagrams match the page. */
export function mermaidThemeVariables(style: DiagramStyle): Record<string, string | boolean> {
  const { theme } = style
  const bg = theme.background
  const node = mix(theme.accent, bg, theme.dark ? 0.22 : 0.12)
  const second = mix(theme.code.string ?? theme.accent, bg, theme.dark ? 0.2 : 0.1)
  const third = mix(theme.muted, bg, theme.dark ? 0.16 : 0.08)
  const border = mix(theme.accent, bg, theme.dark ? 0.7 : 0.55)
  return {
    darkMode: theme.dark,
    background: bg,
    fontFamily: style.fontFamily,
    fontSize: '14px',
    primaryColor: node,
    primaryTextColor: theme.text,
    primaryBorderColor: border,
    secondaryColor: second,
    secondaryTextColor: theme.text,
    secondaryBorderColor: mix(theme.code.string ?? theme.accent, bg, 0.55),
    tertiaryColor: third,
    tertiaryTextColor: theme.text,
    tertiaryBorderColor: theme.border,
    lineColor: mix(theme.text, bg, 0.55),
    textColor: theme.text,
    mainBkg: node,
    nodeBorder: border,
    clusterBkg: mix(theme.muted, bg, theme.dark ? 0.1 : 0.05),
    clusterBorder: theme.border,
    titleColor: theme.bright,
    edgeLabelBackground: bg,
    noteBkgColor: mix(theme.warning, bg, theme.dark ? 0.2 : 0.14),
    noteTextColor: theme.text,
    noteBorderColor: mix(theme.warning, bg, 0.6),
    actorBkg: node,
    actorBorder: border,
    actorTextColor: theme.text,
    signalColor: theme.text,
    signalTextColor: theme.text,
    labelBoxBkgColor: node,
    labelBoxBorderColor: border,
    labelTextColor: theme.text,
    activationBkgColor: second,
    activationBorderColor: border,
    sequenceNumberColor: theme.dark ? bg : '#ffffff'
  }
}

type Mermaid = (typeof import('mermaid'))['default']
let mermaidLoad: Promise<Mermaid> | null = null
/** mermaid.render shares global config, so renders run one at a time. */
let mermaidQueue: Promise<unknown> = Promise.resolve()
let mermaidCounter = 0

async function renderMermaid(code: string, style: DiagramStyle): Promise<DiagramResult> {
  mermaidLoad ??= import('mermaid').then((module) => module.default)
  const mermaid = await mermaidLoad
  const job = mermaidQueue.then(async (): Promise<DiagramResult> => {
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      theme: 'base',
      fontFamily: style.fontFamily,
      themeVariables: mermaidThemeVariables(style),
      flowchart: { curve: 'basis', padding: 12 },
      sequence: { mirrorActors: false }
    })
    const id = `xxpang-mermaid-${++mermaidCounter}`
    try {
      const { svg } = await mermaid.render(id, code)
      return { ok: true, svg }
    } catch (error) {
      return { ok: false, error: errorMessage(error).trim() || 'Mermaid 语法错误' }
    } finally {
      // A failed render can leave its scratch element in <body>.
      document.getElementById(id)?.remove()
      document.getElementById(`d${id}`)?.remove()
    }
  })
  mermaidQueue = job.catch(() => undefined)
  return job
}

async function renderPlantUml(code: string, style: DiagramStyle): Promise<DiagramResult> {
  try {
    return { ok: true, svg: await call('diagram:plantuml', code, style.theme.dark) }
  } catch (error) {
    return { ok: false, error: errorMessage(error) }
  }
}

const MAX_CACHE = 300
const pending = new Map<string, Promise<DiagramResult>>()
const settled = new Map<string, DiagramResult>()

export function diagramKey(kind: DiagramKind, code: string, style: DiagramStyle): string {
  // Mermaid bakes colors and font in; PlantUML only knows light or dark.
  const look = kind === 'mermaid' ? `${style.theme.id}|${style.fontFamily}` : style.theme.dark ? 'dark' : 'light'
  return `${kind}\n${look}\n${code}`
}

/** Finished result, if this diagram has already rendered. */
export function cachedDiagram(kind: DiagramKind, code: string, style: DiagramStyle): DiagramResult | undefined {
  return settled.get(diagramKey(kind, code, style))
}

export function renderDiagram(kind: DiagramKind, code: string, style: DiagramStyle): Promise<DiagramResult> {
  const key = diagramKey(kind, code, style)
  const done = settled.get(key)
  if (done) return Promise.resolve(done)
  let job = pending.get(key)
  if (!job) {
    job = (kind === 'mermaid' ? renderMermaid(code, style) : renderPlantUml(code, style)).then((result) => {
      pending.delete(key)
      // Missing Java is retried next time instead of being remembered.
      if (result.ok || kind === 'mermaid') {
        settled.set(key, result)
        while (settled.size > MAX_CACHE) settled.delete(settled.keys().next().value!)
      }
      return result
    })
    pending.set(key, job)
  }
  return job
}

/** PlantUML draws ~12px text; this brings it to reading size. */
const PLANTUML_SCALE = 1.3

/** Display width (px) for a PlantUML SVG, or null when it has none. */
export function plantumlWidth(svg: string): number | null {
  const match = /<svg\b[^>]*?\swidth="([\d.]+)(?:px)?"/.exec(svg)
  return match ? Math.round(Number(match[1]) * PLANTUML_SCALE) : null
}

/**
 * Diagrams shrink to fit the column, but never below this share of their
 * natural size: past that, text gets unreadable and the card scrolls instead.
 */
export const MIN_DIAGRAM_SCALE = 0.75

/** Natural display size of a rendered diagram, from its SVG viewBox. */
export function naturalSize(kind: DiagramKind, svg: string): { width: number; height: number } | null {
  const root = /<svg\b[^>]*>/.exec(svg)?.[0] ?? ''
  const box = /\sviewBox="\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)\s*"/.exec(root)
  if (!box) return null
  const scale = kind === 'plantuml' ? PLANTUML_SCALE : 1
  const width = Number(box[1]) * scale
  const height = Number(box[2]) * scale
  return width > 0 && height > 0 ? { width, height } : null
}

/** Height a diagram takes in a column `available` pixels wide (see MIN_DIAGRAM_SCALE). */
export function displayHeight(size: { width: number; height: number }, available: number): number {
  const width = Math.min(size.width, Math.max(available, size.width * MIN_DIAGRAM_SCALE))
  return (size.height * width) / size.width
}

/** A rough height before the first render, so the page does not jump much when it lands. */
export function estimateHeight(kind: DiagramKind, code: string): number {
  const lines = code.split('\n').filter((line) => line.trim() && !/^\s*%%/.test(line)).length
  if (kind === 'mermaid') {
    const first = code.trim().split(/\s+/)[0]?.toLowerCase() ?? ''
    // Sequence diagrams grow ~50px per message (participant lines add a header row).
    if (first === 'sequencediagram') {
      const messages = code.split('\n').filter((line) => /--?[>x)]|<<?--?>>/.test(line)).length
      return 150 + messages * 46
    }
    if (first === 'gantt') return 80 + lines * 30
    if (first === 'pie') return 360
    return Math.min(900, 160 + lines * 28)
  }
  return 120 + lines * 40
}

/** An <img> for an SVG string: isolated from the page, no scripts. */
export function svgImageSrc(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}
