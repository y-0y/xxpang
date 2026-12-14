<script lang="ts">
  import { onMount, untrack } from 'svelte'
  import { fade } from 'svelte/transition'
  import type { GraphData } from '../../../shared/ipc'
  import { call, errorMessage } from '../lib/api'
  import {
    adjacency,
    fitTransform,
    neighborhood,
    nodeRadius,
    placeLabels,
    seedPosition,
    Simulation,
    type LabelBox,
    type SimNode
  } from '../lib/graph-layout'
  import { motion } from '../lib/motion'
  import { basename, dirname, isInside, relativeTo, samePath } from '../lib/paths'
  import { tooltip } from '../lib/tooltip'
  import { openFolderDialog } from '../state/actions'
  import { app } from '../state/app.svelte'
  import type { TabMeta } from '../state/tabs.svelte'
  import { tabs } from '../state/tabs.svelte'
  import { ui } from '../state/ui.svelte'
  import { workspace } from '../state/workspace.svelte'
  import '../styles/viewer-controls.css'
  import PluginGlyph from './PluginGlyph.svelte'
  import Icon from './Icon.svelte'

  /*
   * Graph view plugin: every note in the workspace as a node, every link as
   * a line, colored by top-level folder. Hovering a node lights up its
   * neighbors; clicking opens it. Drawn on a canvas in screen space (crisp
   * at any zoom); the layout and the animations run only while something
   * moves and the tab is in front.
   */
  // `tab` is passed like to every plugin view; the graph has no per-tab state.
  let { active }: { tab: TabMeta; active: boolean } = $props()

  interface VNode extends SimNode {
    path: string
    name: string
    /** Name without the note extension. */
    label: string
    kind: 'note' | 'file' | 'missing'
    radius: number
    group: number
  }

  interface Group {
    key: string
    name: string
    count: number
  }

  // ── Options, remembered per viewer (local, not settings) ─────────────────
  const OPTIONS_KEY = 'xxpang.graph.options'
  interface Options {
    showFiles: boolean
    showMissing: boolean
    showOrphans: boolean
    colorByFolder: boolean
    local: boolean
    depth: number
  }
  function loadOptions(): Options {
    const fallback: Options = { showFiles: true, showMissing: true, showOrphans: true, colorByFolder: true, local: false, depth: 1 }
    try {
      return { ...fallback, ...JSON.parse(localStorage.getItem(OPTIONS_KEY) ?? '{}') }
    } catch {
      return fallback
    }
  }
  let options = $state<Options>(loadOptions())
  $effect(() => {
    const json = JSON.stringify(options)
    try {
      localStorage.setItem(OPTIONS_KEY, json)
    } catch {
      // Remembering the options is a convenience only.
    }
  })

  let panelOpen = $state(false)
  let query = $state('')
  let status = $state<'idle' | 'loading' | 'ready' | 'error'>('idle')
  let failure = $state('')
  let data = $state.raw<GraphData | null>(null)
  /** Folder groups of the visible graph, largest first (legend). */
  let groups = $state.raw<Group[]>([])
  /** Legend selection: highlights one folder's notes. */
  let groupFocus = $state<number | null>(null)

  /** The note the local graph centers on: the last document shown in front. */
  let focusPath = $state<string | null>(null)
  $effect(() => {
    const current = tabs.active
    if (current?.path && current.markdown) focusPath = current.path
  })

  // ── Visible graph ────────────────────────────────────────────────────────
  let nodes: VNode[] = []
  let links: [number, number][] = []
  let adj: number[][] = []
  let sim: Simulation | null = null
  /** Positions survive rebuilds and filter changes, so the picture stays put. */
  const positions = new Map<string, { x: number; y: number }>()
  let counts = $state({ notes: 0, links: 0 })

  const pathKey = (path: string) => path.toLowerCase()
  const stripExt = (name: string) => name.replace(/\.(md|markdown|mdx|mdown|mkd)$/i, '')

  /** Top-level folder of a path inside the root ('' for notes at the top). */
  function folderOf(root: string, path: string): string {
    if (!isInside(path, root)) return ''
    const rel = relativeTo(root, path).replace(/\\/g, '/')
    const slash = rel.indexOf('/')
    return slash === -1 ? '' : rel.slice(0, slash)
  }

  function rebuildVisible() {
    const graph = data
    const hoveredPath = hovered >= 0 ? nodes[hovered]?.path : undefined
    for (const n of nodes) positions.set(pathKey(n.path), { x: n.x, y: n.y })
    if (!graph) {
      nodes = []
      links = []
      sim = null
      groups = []
      counts = { notes: 0, links: 0 }
      requestDraw()
      return
    }
    const keep = graph.nodes.map(
      (n) => n.kind === 'note' || (n.kind === 'file' && options.showFiles) || (n.kind === 'missing' && options.showMissing)
    )
    let pairs = graph.links.filter(([a, b]) => keep[a] && keep[b])
    if (options.local) {
      const focus = focusPath ? graph.nodes.findIndex((n) => samePath(n.path, focusPath)) : -1
      const near = focus >= 0 ? neighborhood(focus, options.depth, adjacency(graph.nodes.length, pairs)) : new Set<number>()
      graph.nodes.forEach((_, i) => (keep[i] = keep[i] && near.has(i)))
      pairs = pairs.filter(([a, b]) => keep[a] && keep[b])
    }
    if (!options.showOrphans) {
      const linked = new Set(pairs.flat())
      graph.nodes.forEach((n, i) => (keep[i] = keep[i] && (linked.has(i) || samePath(n.path, focusPath))))
    }

    // Folder groups, largest first; notes at the top level are group -1
    // (drawn in the theme's accent color, with no pull of their own).
    const sizes = new Map<string, number>()
    graph.nodes.forEach((n, i) => {
      if (!keep[i]) return
      const key = folderOf(graph.root, n.path)
      if (key) sizes.set(key, (sizes.get(key) ?? 0) + 1)
    })
    const order = [...sizes.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    const groupIndex = new Map(order.map(([key], i) => [key, i]))
    groups = order.map(([key, count]) => ({ key, name: key, count }))
    if (groupFocus !== null && groupFocus >= groups.length) groupFocus = null

    const remap = new Map<number, number>()
    const next: VNode[] = []
    graph.nodes.forEach((n, i) => {
      if (!keep[i]) return
      remap.set(i, next.length)
      const key = folderOf(graph.root, n.path)
      next.push({
        ...n,
        label: stripExt(n.name),
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        fx: null,
        fy: null,
        degree: 0,
        radius: 0,
        group: key ? groupIndex.get(key)! : -1
      })
    })
    links = pairs.map(([a, b]) => [remap.get(a)!, remap.get(b)!])
    adj = adjacency(next.length, links)
    let placed = 0
    next.forEach((n, i) => {
      n.degree = adj[i].length
      n.radius = n.kind === 'note' ? nodeRadius(n.degree) : n.kind === 'file' ? 3.6 : 3.2
      const known = positions.get(pathKey(n.path))
      if (known) {
        n.x = known.x
        n.y = known.y
        placed++
      }
    })
    // New nodes start next to a neighbor that already has a place.
    next.forEach((n, i) => {
      if (positions.has(pathKey(n.path))) return
      const anchor = adj[i].map((j) => next[j]).find((m) => positions.has(pathKey(m.path)))
      const seed = seedPosition(i)
      if (anchor) {
        n.x = anchor.x + seed.x * 0.3
        n.y = anchor.y + seed.y * 0.3
      } else {
        n.x = seed.x
        n.y = seed.y
      }
    })
    nodes = next
    sim = new Simulation(nodes, links)
    // Mostly known positions: settle gently instead of re-exploding.
    sim.alpha = placed > nodes.length * 0.8 ? 0.25 : 1
    counts = { notes: next.filter((n) => n.kind === 'note').length, links: links.length }
    if (placed === 0) {
      autoFit = true
      appear = 0
    }
    // The node under the pointer stays highlighted across a rebuild.
    hovered = hoveredPath ? nodes.findIndex((n) => samePath(n.path, hoveredPath)) : -1
    emphasis = hovered
    start()
  }

  // ── Loading ──────────────────────────────────────────────────────────────
  let buildSeq = 0
  let dataSignature = ''
  async function load() {
    const root = workspace.root
    const seq = ++buildSeq
    if (!root) {
      data = null
      dataSignature = ''
      status = 'idle'
      rebuildVisible()
      return
    }
    if (!data || !samePath(data.root, root)) status = 'loading'
    try {
      const graph = await call('graph:build', root)
      if (seq !== buildSeq) return
      // Reloads happen often (tab switches, the file index); when nothing
      // changed, leave the picture, the layout and the hover alone.
      const signature = graph.root + '\n' + graph.nodes.map((n) => n.kind + n.path).join('\n') + '\n' + graph.links.join(';')
      if (data && signature === dataSignature) {
        status = 'ready'
        return
      }
      dataSignature = signature
      if (data && !samePath(data.root, graph.root)) {
        positions.clear()
        autoFit = true
      }
      data = graph
      status = 'ready'
      rebuildVisible()
    } catch (error) {
      if (seq !== buildSeq) return
      failure = errorMessage(error)
      status = 'error'
    }
  }

  // Reload when the tab comes to the front, the folder changes or files come and go.
  $effect(() => {
    void workspace.root
    void workspace.files
    void workspace.linkRevision
    if (active) untrack(() => void load())
  })

  // Filters and the local graph's center rebuild the visible graph.
  $effect(() => {
    void options.showFiles
    void options.showMissing
    void options.showOrphans
    void options.local
    void options.depth
    if (options.local) void focusPath
    untrack(() => rebuildVisible())
  })

  // ── Canvas, view transform and drawing ───────────────────────────────────
  let host: HTMLDivElement
  let canvas: HTMLCanvasElement
  let width = 0
  let height = 0
  let view = { k: 1, x: 0, y: 0 }
  /** Keep fitting the picture while it first spreads out, until the user moves it. */
  let autoFit = true
  let hovered = -1
  /** Node whose neighborhood is highlighted; lingers while the highlight fades out. */
  let emphasis = -1
  /** 0 → 1: how far the rest of the graph has faded behind a highlight. */
  let dim = 0
  /** 0 → 1: the hovered node growing. */
  let grow = 0
  /** 0 → 1: the graph fading in after it first loads. */
  let appear = 0
  let frame = 0
  let lastTime = 0
  let colors = readColors()

  function readColors() {
    const css = getComputedStyle(document.documentElement)
    const v = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback
    return {
      bg: v('--bg-primary', '#ffffff'),
      accent: v('--accent', '#3478f6'),
      text: v('--text-primary', '#222222'),
      muted: v('--text-secondary', '#666666'),
      faint: v('--text-tertiary', '#999999'),
      line: v('--text-tertiary', '#999999'),
      font: v('--font-ui', 'sans-serif'),
      dark: app.theme.dark
    }
  }
  $effect(() => {
    void app.theme
    // Tokens are applied by App's effect; read them after it ran.
    requestAnimationFrame(() => {
      colors = readColors()
      requestDraw()
    })
  })

  /** Calm, evenly spaced hues for folders; lightness tuned per appearance. */
  const HUES = [252, 162, 32, 328, 98, 205, 8, 282, 62, 135]
  function groupColor(group: number, soft = false): string {
    if (group < 0 || !options.colorByFolder) return soft ? colors.muted : colors.accent
    const hue = HUES[group % HUES.length]
    if (soft) return colors.dark ? `oklch(0.66 0.045 ${hue})` : `oklch(0.72 0.05 ${hue})`
    return colors.dark ? `oklch(0.75 0.105 ${hue})` : `oklch(0.6 0.115 ${hue})`
  }
  const legendColor = (i: number) => groupColor(i)

  function start() {
    if (!frame) {
      lastTime = performance.now()
      frame = requestAnimationFrame(loop)
    }
  }
  function requestDraw() {
    start()
  }

  /** Moves `value` toward `target` at `perMs` per millisecond. */
  const approach = (value: number, target: number, dt: number, ms: number) =>
    target > value ? Math.min(target, value + dt / ms) : Math.max(target, value - dt / ms)

  function loop(time: number) {
    frame = 0
    if (!active || !canvas) return
    const dt = Math.min(64, time - lastTime)
    lastTime = time
    if (sim?.running) {
      // Several ticks per frame while it spreads out; less work later.
      const steps = sim.alpha > 0.3 ? 3 : 1
      for (let i = 0; i < steps; i++) sim.tick()
      if (autoFit) view = fitTransform(nodes, width, height, 80)
      // Fit only while the first layout spreads out; later updates (new
      // notes, filters) leave the user's view alone.
      if (!sim.running) autoFit = false
    }
    const fast = motion(1) === 0
    const highlighting = hovered >= 0 || highlightSet() !== null
    dim = fast ? (highlighting ? 1 : 0) : approach(dim, highlighting ? 1 : 0, dt, 160)
    grow = fast ? (hovered >= 0 ? 1 : 0) : approach(grow, hovered >= 0 ? 1 : 0, dt, 120)
    appear = fast ? 1 : approach(appear, 1, dt, 450)
    if (hovered >= 0) emphasis = hovered
    else if (dim === 0) emphasis = -1
    draw()
    const animating = dim !== (highlighting ? 1 : 0) || grow !== (hovered >= 0 ? 1 : 0) || appear < 1
    if (sim?.running || animating) frame = requestAnimationFrame(loop)
  }

  const searchHits = $derived.by(() => {
    void counts
    const q = query.trim().toLowerCase()
    if (!q) return null
    const hits = new Set<number>()
    nodes.forEach((n, i) => {
      if (n.label.toLowerCase().includes(q)) hits.add(i)
    })
    return hits
  })
  $effect(() => {
    void searchHits
    void groupFocus
    void options.colorByFolder
    requestDraw()
  })

  /** Nodes highlighted by the search or the legend (not by hover). */
  function highlightSet(): Set<number> | null {
    if (searchHits && searchHits.size > 0) return searchHits
    if (groupFocus !== null) {
      const set = new Set<number>()
      nodes.forEach((n, i) => n.group === groupFocus && set.add(i))
      return set
    }
    return null
  }

  const sx = (n: VNode) => view.x + n.x * view.k
  const sy = (n: VNode) => view.y + n.y * view.k
  /** Nodes grow more slowly than the zoom, so a zoomed-out graph stays legible. */
  const screenRadius = (n: VNode) => Math.max(1.6, n.radius * Math.pow(view.k, 0.6))

  const widths = new Map<string, number>()
  function textWidth(ctx: CanvasRenderingContext2D, font: string, text: string): number {
    const key = font + '\u0000' + text
    let w = widths.get(key)
    if (w === undefined) {
      ctx.font = font
      w = ctx.measureText(text).width
      if (widths.size > 5000) widths.clear()
      widths.set(key, w)
    }
    return w
  }

  function draw() {
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const dpr = window.devicePixelRatio || 1
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, width, height)
    if (nodes.length === 0) return

    const focusIndex = focusPath ? nodes.findIndex((n) => samePath(n.path, focusPath)) : -1
    const lit = new Set<number>()
    if (emphasis >= 0) {
      lit.add(emphasis)
      for (const j of adj[emphasis] ?? []) lit.add(j)
    }
    const marked = emphasis >= 0 ? lit : highlightSet()
    const isLit = (i: number) => !marked || marked.has(i)
    const fadeOut = 1 - 0.86 * dim
    const ease = appear * appear * (3 - 2 * appear)

    // Links: hairlines, fainter in dense graphs; the hovered node's links
    // take its color.
    const base = Math.max(0.16, Math.min(0.42, 0.5 - links.length / 4000)) * ease
    ctx.lineWidth = 0.8
    ctx.strokeStyle = colors.line
    ctx.globalAlpha = base * (marked ? fadeOut : 1)
    ctx.beginPath()
    for (const [a, b] of links) {
      if (emphasis >= 0 && (a === emphasis || b === emphasis)) continue
      ctx.moveTo(sx(nodes[a]), sy(nodes[a]))
      ctx.lineTo(sx(nodes[b]), sy(nodes[b]))
    }
    ctx.stroke()
    if (emphasis >= 0) {
      ctx.lineWidth = 1.4
      ctx.strokeStyle = groupColor(nodes[emphasis].group)
      ctx.globalAlpha = 0.25 + 0.6 * dim
      ctx.beginPath()
      for (const [a, b] of links) {
        if (a !== emphasis && b !== emphasis) continue
        ctx.moveTo(sx(nodes[a]), sy(nodes[a]))
        ctx.lineTo(sx(nodes[b]), sy(nodes[b]))
      }
      ctx.stroke()
    }

    // Nodes: faded ones first, highlighted ones on top, hovered last.
    const order = nodes.map((_, i) => i)
    order.sort((a, b) => Number(isLit(a)) - Number(isLit(b)) || (a === hovered ? 1 : b === hovered ? -1 : 0))
    for (const i of order) {
      const n = nodes[i]
      const x = sx(n)
      const y = sy(n)
      let r = screenRadius(n) * (0.6 + 0.4 * ease)
      if (i === hovered) r *= 1 + 0.22 * grow
      if (x < -r - 4 || y < -r - 4 || x > width + r + 4 || y > height + r + 4) continue
      ctx.globalAlpha = (isLit(i) ? 1 : fadeOut) * ease
      const color = groupColor(n.group, n.kind === 'file')
      if (i === hovered && grow > 0) {
        ctx.shadowColor = color
        ctx.shadowBlur = 14 * grow
      }
      ctx.beginPath()
      if (n.kind === 'missing') {
        ctx.arc(x, y, r, 0, Math.PI * 2)
        ctx.setLineDash([2, 2])
        ctx.lineWidth = 1.2
        ctx.strokeStyle = colors.faint
        ctx.stroke()
        ctx.setLineDash([])
      } else {
        if (n.kind === 'file') ctx.roundRect(x - r * 0.85, y - r * 0.85, r * 1.7, r * 1.7, r * 0.45)
        else ctx.arc(x, y, r, 0, Math.PI * 2)
        ctx.fillStyle = color
        ctx.fill()
        // A ring in the background color keeps touching nodes crisp.
        ctx.shadowBlur = 0
        ctx.lineWidth = 1.5
        ctx.strokeStyle = colors.bg
        ctx.stroke()
      }
      ctx.shadowBlur = 0
      if (i === focusIndex) {
        ctx.beginPath()
        ctx.arc(x, y, r + 3.5, 0, Math.PI * 2)
        ctx.lineWidth = 1.6
        ctx.strokeStyle = colors.text
        ctx.globalAlpha = 0.85 * ease
        ctx.stroke()
      }
    }

    // Labels: most important first, skipped where they would collide.
    const forcedSet = new Set<number>()
    if (emphasis >= 0) lit.forEach((i) => forcedSet.add(i))
    else if (marked) marked.forEach((i) => forcedSet.add(i))
    if (focusIndex >= 0) forcedSet.add(focusIndex)
    const showOthers = !marked && view.k >= 0.32
    const candidates = order
      .slice()
      .reverse()
      .filter((i) => forcedSet.has(i) || showOthers)
      .sort((a, b) => Number(forcedSet.has(b)) - Number(forcedSet.has(a)) || nodes[b].degree - nodes[a].degree)
      .slice(0, 600)
    const smallFont = `11px ${colors.font}`
    const boldFont = `600 11.5px ${colors.font}`
    const H = 15
    const entries = candidates.map((i) => {
      const n = nodes[i]
      const forced = forcedSet.has(i)
      const text = forced || n.label.length <= 18 ? n.label : n.label.slice(0, 17) + '…'
      const font = i === emphasis || i === focusIndex ? boldFont : smallFont
      const w = textWidth(ctx, font, text) + 4
      const x = sx(n)
      const y = sy(n)
      const r = screenRadius(n)
      // Below, above, right, left of the node: the first free one wins.
      const boxes: LabelBox[] = [
        { x: x - w / 2, y: y + r + 3, w, h: H },
        { x: x - w / 2, y: y - r - 3 - H, w, h: H },
        { x: x + r + 4, y: y - H / 2, w, h: H },
        { x: x - r - 4 - w, y: y - H / 2, w, h: H }
      ]
      return { i, text, font, forced, boxes }
    })
    // Other nodes' dots are obstacles too, so labels never cover a node.
    const obstacles = nodes.map((n, i) => {
      const r = screenRadius(n) + 1
      return { box: { x: sx(n) - r, y: sy(n) - r, w: r * 2, h: r * 2 }, owner: i }
    })
    const shown = placeLabels(
      entries.map((e) => ({ boxes: e.boxes, forced: e.forced, owner: e.i })),
      obstacles
    )
    ctx.textAlign = 'left'
    ctx.textBaseline = 'top'
    ctx.lineJoin = 'round'
    entries.forEach((e, idx) => {
      const pick = shown.get(idx)
      if (pick === undefined) return
      const box = e.boxes[pick]
      ctx.font = e.font
      // Zoomed out, ordinary labels fade instead of popping.
      const zoomFade = e.forced ? 1 : Math.min(1, (view.k - 0.32) / 0.3)
      ctx.globalAlpha = (e.forced ? 1 : 0.8 * zoomFade) * ease
      ctx.lineWidth = 3.5
      ctx.strokeStyle = colors.bg
      ctx.strokeText(e.text, box.x + 2, box.y + 1)
      ctx.fillStyle = e.forced ? colors.text : colors.muted
      ctx.fillText(e.text, box.x + 2, box.y + 1)
    })
    ctx.globalAlpha = 1
  }

  // ── Interaction ──────────────────────────────────────────────────────────
  function toWorld(clientX: number, clientY: number) {
    const box = canvas.getBoundingClientRect()
    return { x: (clientX - box.left - view.x) / view.k, y: (clientY - box.top - view.y) / view.k }
  }

  function hit(clientX: number, clientY: number): number {
    const box = canvas.getBoundingClientRect()
    const px = clientX - box.left
    const py = clientY - box.top
    let best = -1
    let bestD = Infinity
    nodes.forEach((n, i) => {
      const d = Math.hypot(sx(n) - px, sy(n) - py)
      if (d < screenRadius(n) + 5 && d < bestD) {
        best = i
        bestD = d
      }
    })
    return best
  }

  let pointer: { id: number; x: number; y: number; node: number; moved: boolean } | null = null

  function onPointerDown(event: PointerEvent) {
    if (event.button !== 0) return
    canvas.setPointerCapture(event.pointerId)
    pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, node: hit(event.clientX, event.clientY), moved: false }
  }

  function setHover(index: number) {
    if (index === hovered) return
    hovered = index
    canvas.style.cursor = index >= 0 ? 'pointer' : 'grab'
    requestDraw()
  }

  function onPointerMove(event: PointerEvent) {
    if (!pointer || pointer.id !== event.pointerId) {
      setHover(hit(event.clientX, event.clientY))
      return
    }
    const dx = event.clientX - pointer.x
    const dy = event.clientY - pointer.y
    if (!pointer.moved && Math.hypot(dx, dy) < 4) return
    pointer.moved = true
    autoFit = false
    if (pointer.node >= 0) {
      const n = nodes[pointer.node]
      const p = toWorld(event.clientX, event.clientY)
      // Under the pointer right away, not on the next layout step.
      n.fx = n.x = p.x
      n.fy = n.y = p.y
      setHover(pointer.node)
      if (sim) {
        sim.alphaTarget = 0.25
        sim.reheat(0.3)
      }
    } else {
      view = { ...view, x: view.x + dx, y: view.y + dy }
      pointer.x = event.clientX
      pointer.y = event.clientY
      canvas.style.cursor = 'grabbing'
    }
    requestDraw()
  }

  function onPointerUp(event: PointerEvent) {
    if (!pointer || pointer.id !== event.pointerId) return
    const { node, moved } = pointer
    pointer = null
    canvas.style.cursor = hovered >= 0 ? 'pointer' : 'grab'
    if (node >= 0) {
      const n = nodes[node]
      n.fx = null
      n.fy = null
      if (sim) sim.alphaTarget = 0
      if (!moved) void openNode(n)
    }
    requestDraw()
  }

  /** Ctrl+wheel (or a pinch) zooms around the pointer; the wheel alone pans. */
  function onWheel(event: WheelEvent) {
    event.preventDefault()
    autoFit = false
    if (!(event.ctrlKey || event.metaKey)) {
      const unit = event.deltaMode === 1 ? 33 : 1
      const sideways = event.shiftKey && !event.deltaX
      view = { ...view, x: view.x - (sideways ? event.deltaY : event.deltaX) * unit, y: view.y - (sideways ? 0 : event.deltaY) * unit }
      requestDraw()
      return
    }
    const box = canvas.getBoundingClientRect()
    const px = event.clientX - box.left
    const py = event.clientY - box.top
    const k = Math.min(6, Math.max(0.05, view.k * Math.exp(-event.deltaY * 0.0016)))
    view = { k, x: px - ((px - view.x) / view.k) * k, y: py - ((py - view.y) / view.k) * k }
    requestDraw()
  }

  function zoomBy(factor: number) {
    autoFit = false
    const k = Math.min(6, Math.max(0.05, view.k * factor))
    view = { k, x: width / 2 - ((width / 2 - view.x) / view.k) * k, y: height / 2 - ((height / 2 - view.y) / view.k) * k }
    requestDraw()
  }

  function fit() {
    view = fitTransform(nodes, width, height, 80)
    autoFit = false
    requestDraw()
  }

  function relayout() {
    positions.clear()
    nodes.forEach((n, i) => {
      const seed = seedPosition(i)
      n.x = seed.x
      n.y = seed.y
      n.vx = n.vy = 0
    })
    if (sim) sim.alpha = 1
    autoFit = true
    start()
  }

  async function openNode(n: VNode) {
    if (n.kind !== 'missing') {
      await tabs.openPath(n.path)
      return
    }
    const root = workspace.root
    const where = root && isInside(n.path, root) ? relativeTo(root, dirname(n.path)) || basename(root) : dirname(n.path)
    const ok = await ui.confirm({
      message: `创建笔记“${n.name}”？`,
      detail: `有笔记链接到它，但它还不存在。将创建在 ${where} 中。`,
      confirmLabel: '创建'
    })
    if (!ok) return
    try {
      const path = await call('fs:create-file', dirname(n.path), n.name)
      await workspace.refresh([dirname(path)])
      await tabs.openPath(path)
    } catch (error) {
      ui.toast(`没能创建“${n.name}”：${errorMessage(error)}`, 'error')
    }
  }

  function onContextMenu(event: MouseEvent) {
    event.preventDefault()
    const i = hit(event.clientX, event.clientY)
    if (i < 0) {
      ui.showMenu(event.clientX, event.clientY, [
        { label: '适应窗口', run: fit },
        { label: '重新布局', run: relayout },
        { label: '刷新', run: () => void load() }
      ])
      return
    }
    const n = nodes[i]
    ui.showMenu(event.clientX, event.clientY, [
      { label: n.kind === 'missing' ? '创建并打开' : '打开', run: () => void openNode(n) },
      ...(n.kind !== 'missing'
        ? [
            { label: '在侧栏中显示', run: () => void workspace.reveal(n.path) },
            {
              label: '以它为中心的本地图谱',
              run: () => {
                focusPath = n.path
                options.local = true
              }
            }
          ]
        : []),
      'separator',
      { label: '复制路径', run: () => void navigator.clipboard.writeText(n.path) }
    ])
  }

  /** Enter in the search box opens the best match. */
  function onSearchKey(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      query = ''
      event.stopPropagation()
      return
    }
    if (event.key !== 'Enter' || !searchHits?.size) return
    const q = query.trim().toLowerCase()
    const best = [...searchHits].sort((a, b) => {
      const sa = nodes[a].label.toLowerCase().startsWith(q) ? 0 : 1
      const sb = nodes[b].label.toLowerCase().startsWith(q) ? 0 : 1
      return sa - sb || nodes[b].degree - nodes[a].degree
    })[0]
    void openNode(nodes[best])
  }

  let pendingResize = false

  function syncSize(box: { width: number; height: number }) {
    if (!canvas) return
    const dpr = window.devicePixelRatio || 1
    const nextW = Math.max(1, Math.round(box.width * dpr))
    const nextH = Math.max(1, Math.round(box.height * dpr))
    if (box.width === width && box.height === height && canvas.width === nextW && canvas.height === nextH) {
      requestDraw()
      return
    }
    // Showing or hiding the sidebar resizes the view: keep what was in
    // the middle in the middle.
    if (width > 0 && height > 0 && box.width > 0 && box.height > 0) {
      view = { ...view, x: view.x + (box.width - width) / 2, y: view.y + (box.height - height) / 2 }
    }
    width = box.width
    height = box.height
    canvas.width = nextW
    canvas.height = nextH
    if (autoFit) view = fitTransform(nodes, width, height, 80)
    requestDraw()
  }

  // Back in front: apply any deferred resize, then resume drawing.
  $effect(() => {
    if (active) {
      untrack(() => {
        if (pendingResize && host) {
          pendingResize = false
          syncSize(host.getBoundingClientRect())
        } else {
          requestDraw()
        }
      })
    }
  })

  onMount(() => {
    const resize = new ResizeObserver(([entry]) => {
      if (!active) {
        pendingResize = true
        return
      }
      pendingResize = false
      syncSize(entry.contentRect)
    })
    resize.observe(host)
    canvas.addEventListener('wheel', onWheel, { passive: false })
    // Development builds expose node positions to end-to-end tests.
    if (app.info.isDev) {
      const w = window as unknown as Record<string, unknown>
      w.__xxpangGraph = () => {
        const box = canvas.getBoundingClientRect()
        return nodes.map((n) => ({
          name: n.name,
          path: n.path,
          kind: n.kind,
          degree: n.degree,
          group: n.group,
          x: box.left + sx(n),
          y: box.top + sy(n),
          r: screenRadius(n),
          hovered: nodes[hovered] === n
        }))
      }
      w.__xxpangGraphRunning = () => Boolean(sim?.running) || appear < 1
    }
    return () => {
      resize.disconnect()
      canvas.removeEventListener('wheel', onWheel)
      cancelAnimationFrame(frame)
    }
  })

  const focusName = $derived(focusPath ? basename(focusPath) : '')
  const noteCount = $derived(data ? data.nodes.filter((n) => n.kind === 'note').length : 0)
  const LEGEND_MAX = 7
</script>

<div class="graph viewer-instruments" class:hidden={!active} bind:this={host}>
  <canvas
    bind:this={canvas}
    class="canvas"
    aria-label="笔记关系图谱"
    onpointerdown={onPointerDown}
    onpointermove={onPointerMove}
    onpointerup={onPointerUp}
    onpointercancel={onPointerUp}
    onpointerleave={() => {
      if (!pointer) setHover(-1)
    }}
    ondblclick={(event) => {
      if (hit(event.clientX, event.clientY) < 0) fit()
    }}
    oncontextmenu={onContextMenu}
  ></canvas>

  {#if !workspace.root}
    <div class="empty instrument-empty" transition:fade={{ duration: motion(120) }}>
      <PluginGlyph id="graph" size={40} />
      <h2>关系图谱</h2>
      <p>打开一个文件夹后，这里会显示其中笔记之间的链接。</p>
      <button class="btn primary" onclick={openFolderDialog}>打开文件夹…</button>
    </div>
  {:else}
    <label class="search instrument-bank">
      <Icon name="search" size={14} />
      <input aria-label="搜索笔记" bind:value={query} placeholder="搜索笔记，Enter 打开" spellcheck="false" onkeydown={onSearchKey} />
      {#if searchHits}<span class="hits">{searchHits.size}</span>{/if}
    </label>

    <div class="controls instrument-bank">
      <button class="icon-btn" aria-label="放大" use:tooltip={{ text: '放大' }} onclick={() => zoomBy(1.3)}><Icon name="plus" size={15} /></button>
      <button class="icon-btn" aria-label="缩小" use:tooltip={{ text: '缩小' }} onclick={() => zoomBy(1 / 1.3)}><Icon name="minus" size={15} /></button>
      <button class="icon-btn" aria-label="适应窗口" use:tooltip={{ text: '适应窗口（双击空白处）' }} onclick={fit}><Icon name="fit-width" size={15} /></button>
      <button class="icon-btn" aria-label="重新布局" use:tooltip={{ text: '重新布局' }} onclick={relayout}><Icon name="refresh" size={15} /></button>
      <span class="sep"></span>
      <button
        class="icon-btn"
        class:on={panelOpen}
        aria-label="图谱选项"
        aria-expanded={panelOpen}
        use:tooltip={{ text: '图谱选项' }}
        onclick={() => (panelOpen = !panelOpen)}><Icon name="gear" size={15} /></button
      >
    </div>

    {#if panelOpen}
      <div class="panel material" transition:fade={{ duration: motion(100) }}>
        <div class="panel-title">图谱选项</div>
        <label class="option">
          <span>本地图谱<small>{focusName ? `只看“${focusName}”附近的笔记` : '先打开一篇笔记'}</small></span>
          <input type="checkbox" bind:checked={options.local} />
        </label>
        {#if options.local}
          <div class="depth" role="radiogroup" aria-label="深度">
            <span>深度</span>
            {#each [1, 2, 3] as d (d)}
              <button role="radio" aria-checked={options.depth === d} class:on={options.depth === d} onclick={() => (options.depth = d)}>{d}</button>
            {/each}
          </div>
        {/if}
        <div class="divider"></div>
        <label class="option"><span>按文件夹着色<small>顶层文件夹各用一种颜色</small></span><input type="checkbox" bind:checked={options.colorByFolder} /></label>
        <label class="option"><span>显示附件<small>PDF、图片等被链接的文件</small></span><input type="checkbox" bind:checked={options.showFiles} /></label>
        <label class="option"><span>显示未创建的笔记<small>虚线圆，点击可创建</small></span><input type="checkbox" bind:checked={options.showMissing} /></label>
        <label class="option"><span>显示孤立笔记<small>没有任何链接的笔记</small></span><input type="checkbox" bind:checked={options.showOrphans} /></label>
      </div>
    {/if}

    <div class="footer">
      {#if options.colorByFolder && groups.length > 0 && status === 'ready'}
        <div class="legend" role="group" aria-label="文件夹">
          {#each groups.slice(0, LEGEND_MAX) as group, i (group.key)}
            <button
              class="chip"
              class:on={groupFocus === i}
              class:off={groupFocus !== null && groupFocus !== i}
              aria-pressed={groupFocus === i}
              use:tooltip={{ text: `${group.name} · ${group.count} 项，点击突出显示` }}
              onclick={() => (groupFocus = groupFocus === i ? null : i)}
            >
              <span class="dot" style:background={legendColor(i)}></span>
              <span class="chip-name">{group.name}</span>
            </button>
          {/each}
          {#if groups.length > LEGEND_MAX}<span class="more">+{groups.length - LEGEND_MAX}</span>{/if}
        </div>
      {/if}
      <div class="stats">
        {#if status === 'loading'}
          正在读取笔记…
        {:else if status === 'error'}
          <span class="error">读取失败：{failure}</span> <button class="link" onclick={() => void load()}>重试</button>
        {:else if data}
          {counts.notes} 个笔记 · {counts.links} 条链接{options.local ? ` · 本地（共 ${noteCount} 个）` : ''}{data.truncated ? ' · 文件太多，只显示了一部分' : ''}
        {/if}
      </div>
    </div>

    {#if status === 'ready' && noteCount === 0}
      <div class="empty instrument-empty" transition:fade={{ duration: motion(120) }}>
        <PluginGlyph id="graph" size={40} />
        <p>这个文件夹里还没有 Markdown 笔记。</p>
      </div>
    {:else if status === 'ready' && options.local && !focusPath}
      <div class="empty small"><p>打开一篇笔记，本地图谱会以它为中心。</p></div>
    {/if}
  {/if}
</div>

<style>
  .graph {
    position: absolute;
    inset: 0;
    z-index: 2;
    overflow: hidden;
    contain: strict;
    container: graphview / inline-size;
    background: var(--bg-primary);
  }

  .graph.hidden {
    visibility: hidden;
    pointer-events: none;
  }

  .canvas {
    display: block;
    width: 100%;
    height: 100%;
    cursor: grab;
    touch-action: none;
  }

  .search {
    position: absolute;
    top: 12px;
    left: 12px;
    display: flex;
    align-items: center;
    gap: 6px;
    width: min(240px, calc(100% - 200px));
    height: 30px;
    padding: 0 10px;
    border-radius: 9px;
    color: var(--text-tertiary);
  }

  .search input {
    flex: 1;
    min-width: 0;
    border: none;
    outline: none;
    font: inherit;
    font-size: 12.5px;
    color: var(--text-primary);
    background: transparent;
  }

  .hits {
    font-size: 11px;
    font-variant-numeric: tabular-nums;
  }

  .controls {
    position: absolute;
    top: 12px;
    right: 12px;
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 3px;
    border-radius: 10px;
  }

  .controls .icon-btn {
    width: 26px;
    height: 26px;
  }

  .controls .icon-btn.on {
    color: var(--accent);
    background: var(--accent-soft);
  }

  .sep {
    width: 1px;
    height: 16px;
    margin: 0 3px;
    background: var(--border-subtle);
  }

  .panel {
    position: absolute;
    top: 52px;
    right: 12px;
    display: flex;
    flex-direction: column;
    gap: 2px;
    z-index: 1;
    width: min(250px, calc(100% - 24px));
    max-height: calc(100% - 64px);
    overflow: auto;
    padding: 8px;
    border-radius: 12px;
  }

  .panel-title {
    padding: 4px 6px 7px;
    font-size: 12px;
    font-weight: 650;
    color: var(--text-primary);
    border-bottom: 1px solid var(--separator);
  }
  .search:focus-within { outline: 2px solid var(--text-accent); outline-offset: -2px; }

  @container graphview (max-width: 370px) {
    .search { right: 12px; width: auto; }
    .controls { top: 48px; }
    .panel { top: 86px; max-height: calc(100% - 98px); }
  }

  .divider {
    height: 1px;
    margin: 4px 6px;
    background: var(--border-subtle);
  }

  .option {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 6px 6px;
    border-radius: 7px;
    font-size: 12.5px;
    color: var(--text-primary);
  }

  .option:hover {
    background: var(--bg-hover);
  }

  .option small {
    display: block;
    margin-top: 1px;
    font-size: 11px;
    color: var(--text-tertiary);
  }

  .option input {
    accent-color: var(--accent);
  }

  .depth {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 2px 6px 6px;
    font-size: 12px;
    color: var(--text-secondary);
  }

  .depth span {
    margin-right: auto;
  }

  .depth button {
    width: 28px;
    height: 22px;
    border: none;
    border-radius: 6px;
    font: inherit;
    font-size: 12px;
    color: var(--text-primary);
    background: var(--bg-hover);
  }

  .depth button.on {
    color: var(--text-on-accent);
    background: var(--accent);
  }

  .footer {
    position: absolute;
    left: 12px;
    right: 12px;
    bottom: 10px;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 6px;
    pointer-events: none;
  }

  .legend {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px;
    max-width: min(720px, 100%);
    pointer-events: auto;
  }

  .chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    max-width: 180px;
    height: 24px;
    padding: 0 9px 0 8px;
    border: none;
    border-radius: 6px;
    font: inherit;
    font-size: 11.5px;
    color: var(--text-secondary);
    background: color-mix(in srgb, var(--bg-hover) 70%, transparent);
    border: 1px solid var(--instrument-rule);
    cursor: default;
    transition:
      background-color var(--duration-fast) var(--ease),
      opacity var(--duration-fast) var(--ease);
  }

  .chip:hover {
    color: var(--text-primary);
    background: var(--bg-active);
  }

  .chip.on {
    color: var(--text-primary);
    background: var(--bg-active);
    box-shadow: 0 0 0 1px var(--border-control);
  }

  .chip.off {
    opacity: 0.55;
  }

  .dot {
    flex: none;
    width: 8px;
    height: 8px;
    border-radius: 50%;
  }

  .chip-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .more {
    padding: 0 4px;
    font-size: 11px;
    color: var(--text-tertiary);
  }

  .stats {
    padding-left: 2px;
    font-size: 11px;
    color: var(--text-tertiary);
    pointer-events: auto;
  }

  .stats .error {
    color: var(--danger);
  }

  .link {
    border: none;
    padding: 0;
    font: inherit;
    color: var(--accent);
    background: none;
    cursor: pointer;
  }

  .empty {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    color: var(--text-tertiary);
    pointer-events: none;
  }

  .empty.small {
    inset: auto 0 60px;
  }

  .empty h2 {
    margin: 4px 0 0;
    font-size: 16px;
    color: var(--text-primary);
  }

  .empty p {
    margin: 0;
    font-size: 13px;
  }

  .empty .btn {
    margin-top: 8px;
    pointer-events: auto;
  }
</style>
