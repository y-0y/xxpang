/**
 * Force-directed layout for the graph view: springs along links, many-body
 * repulsion (Barnes–Hut, so thousands of notes stay smooth), collision so
 * nodes never overlap, a loose pull that gathers each folder's notes, and a
 * gentle pull to the center. Modeled on d3-force's velocity Verlet scheme;
 * pure, no DOM.
 */

export interface SimNode {
  x: number
  y: number
  vx: number
  vy: number
  /** Pinned position while the node is dragged. */
  fx: number | null
  fy: number | null
  degree: number
  /** Drawn radius; collision keeps this much room (plus padding). */
  radius?: number
  /** Folder group, for the gathering pull; -1 or undefined for none. */
  group?: number
}

export interface LayoutOptions {
  linkDistance: number
  /** Negative: nodes push each other apart. Hubs push harder. */
  charge: number
  center: number
  /** Pull toward the node's folder group's center. */
  groupPull: number
  /** Empty space kept around each node. */
  collidePadding: number
}

export const DEFAULT_LAYOUT: LayoutOptions = {
  linkDistance: 42,
  charge: -95,
  center: 0.04,
  groupPull: 0.05,
  collidePadding: 5
}

const THETA2 = 0.81
const DISTANCE_MIN2 = 1
const DISTANCE_MAX2 = 700 * 700

interface Quad {
  x0: number
  y0: number
  size: number
  /** Sum of the charges inside and their (charge-weighted) center. */
  weight: number
  cx: number
  cy: number
  node: SimNode | null
  children: (Quad | null)[] | null
}

function quad(x0: number, y0: number, size: number): Quad {
  return { x0, y0, size, weight: 0, cx: 0, cy: 0, node: null, children: null }
}

function insert(q: Quad, n: SimNode, depth = 0): void {
  if (!q.children && !q.node) {
    q.node = n
    return
  }
  if (!q.children) {
    const old = q.node!
    // Coincident points would recurse forever; keep them in one leaf.
    if (depth > 24) return
    q.node = null
    q.children = [null, null, null, null]
    insertChild(q, old, depth)
  }
  insertChild(q, n, depth)
}

function insertChild(q: Quad, n: SimNode, depth: number): void {
  const half = q.size / 2
  const right = n.x >= q.x0 + half ? 1 : 0
  const bottom = n.y >= q.y0 + half ? 1 : 0
  const i = right + bottom * 2
  q.children![i] ??= quad(q.x0 + right * half, q.y0 + bottom * half, half)
  insert(q.children![i]!, n, depth + 1)
}

function accumulate(q: Quad, strengthOf: (n: SimNode) => number): void {
  if (q.node) {
    q.weight = strengthOf(q.node)
    q.cx = q.node.x
    q.cy = q.node.y
    return
  }
  let w = 0
  let x = 0
  let y = 0
  for (const c of q.children ?? []) {
    if (!c) continue
    accumulate(c, strengthOf)
    w += c.weight
    x += c.cx * c.weight
    y += c.cy * c.weight
  }
  q.weight = w
  q.cx = w ? x / w : 0
  q.cy = w ? y / w : 0
}

function repel(q: Quad, n: SimNode, alpha: number): void {
  if (!q.weight) return
  let dx = q.cx - n.x
  let dy = q.cy - n.y
  let d2 = dx * dx + dy * dy
  const leaf = Boolean(q.node)
  // Far enough away: treat the whole cell as one body.
  if (!leaf && (q.size * q.size) / THETA2 < d2) {
    if (d2 < DISTANCE_MAX2) {
      if (d2 < DISTANCE_MIN2) d2 = Math.sqrt(DISTANCE_MIN2 * d2)
      n.vx += (dx * q.weight * alpha) / d2
      n.vy += (dy * q.weight * alpha) / d2
    }
    return
  }
  if (leaf) {
    if (q.node === n || d2 >= DISTANCE_MAX2) return
    if (dx === 0 && dy === 0) {
      // Same spot: nudge apart deterministically.
      dx = (((n.degree * 7919) % 13) - 6) * 1e-3 || 1e-3
      dy = 1e-3
      d2 = dx * dx + dy * dy
    }
    if (d2 < DISTANCE_MIN2) d2 = Math.sqrt(DISTANCE_MIN2 * d2)
    n.vx += (dx * q.weight * alpha) / d2
    n.vy += (dy * q.weight * alpha) / d2
    return
  }
  for (const c of q.children ?? []) if (c) repel(c, n, alpha)
}

export class Simulation {
  alpha = 1
  alphaTarget = 0
  readonly alphaMin = 0.003
  readonly alphaDecay = 1 - Math.pow(0.003, 1 / 300)
  readonly velocityDecay = 0.42
  private linkBias: number[] = []
  private linkStrength: number[] = []
  private linkLength: number[] = []

  constructor(
    public nodes: SimNode[],
    public links: [number, number][],
    public options: LayoutOptions = DEFAULT_LAYOUT
  ) {
    for (const [a, b] of links) {
      const na = nodes[a]
      const nb = nodes[b]
      const da = na.degree || 1
      const db = nb.degree || 1
      this.linkBias.push(da / (da + db))
      this.linkStrength.push(1 / Math.min(da, db))
      // Big nodes need longer springs, or their neighbors pile onto them.
      this.linkLength.push(options.linkDistance + (na.radius ?? 0) + (nb.radius ?? 0))
    }
  }

  get running(): boolean {
    return this.alpha >= this.alphaMin || this.alphaTarget > 0
  }

  /** Restarts the layout with some energy (after a drag, a filter change…). */
  reheat(alpha = 0.6): void {
    this.alpha = Math.max(this.alpha, alpha)
  }

  /** Hubs push harder, so their many neighbors get room around them. */
  private chargeOf = (n: SimNode): number => this.options.charge * (1 + Math.sqrt(n.degree) * 0.35)

  tick(): void {
    const { nodes, links, options } = this
    this.alpha += (this.alphaTarget - this.alpha) * this.alphaDecay
    const alpha = this.alpha

    links.forEach(([ia, ib], i) => {
      const a = nodes[ia]
      const b = nodes[ib]
      let dx = b.x + b.vx - a.x - a.vx || 1e-6
      let dy = b.y + b.vy - a.y - a.vy || 1e-6
      let l = Math.sqrt(dx * dx + dy * dy)
      l = ((l - this.linkLength[i]) / l) * alpha * this.linkStrength[i]
      dx *= l
      dy *= l
      const bias = this.linkBias[i]
      b.vx -= dx * bias
      b.vy -= dy * bias
      a.vx += dx * (1 - bias)
      a.vy += dy * (1 - bias)
    })

    if (nodes.length > 1) {
      let x0 = Infinity
      let y0 = Infinity
      let x1 = -Infinity
      let y1 = -Infinity
      for (const n of nodes) {
        x0 = Math.min(x0, n.x)
        y0 = Math.min(y0, n.y)
        x1 = Math.max(x1, n.x)
        y1 = Math.max(y1, n.y)
      }
      const root = quad(x0 - 1, y0 - 1, Math.max(x1 - x0, y1 - y0) + 2)
      for (const n of nodes) insert(root, n)
      accumulate(root, this.chargeOf)
      for (const n of nodes) repel(root, n, alpha)
    }

    this.gather(alpha)
    this.collide()

    for (const n of nodes) {
      // Unlinked notes have no springs holding them: pull them in harder so
      // they ring the cluster instead of drifting off.
      const pull = options.center * (n.degree === 0 ? 4 : 1) * alpha
      n.vx -= n.x * pull
      n.vy -= n.y * pull
      if (n.fx !== null && n.fy !== null) {
        n.x = n.fx
        n.y = n.fy
        n.vx = 0
        n.vy = 0
      } else {
        n.vx *= 1 - this.velocityDecay
        n.vy *= 1 - this.velocityDecay
        n.x += n.vx
        n.y += n.vy
      }
    }
  }

  /**
   * Loosely gathers each folder group in its own direction from the center,
   * so folders settle into sectors (a pull toward each group's own centroid
   * does nothing when groups start interleaved around a hub).
   */
  private gather(alpha: number): void {
    const strength = this.options.groupPull * alpha
    if (!strength) return
    let groups = 0
    for (const n of this.nodes) if (n.group !== undefined && n.group >= 0) groups = Math.max(groups, n.group + 1)
    if (groups < 2) return
    const reach = 14 * Math.sqrt(this.nodes.length) + 30
    for (const n of this.nodes) {
      if (n.group === undefined || n.group < 0) continue
      const angle = (n.group / groups) * Math.PI * 2 - Math.PI / 2
      n.vx += (Math.cos(angle) * reach - n.x) * strength
      n.vy += (Math.sin(angle) * reach - n.y) * strength
    }
  }

  /** Pushes overlapping nodes apart (grid buckets keep it near linear). */
  private collide(): void {
    const pad = this.options.collidePadding
    let maxR = 0
    for (const n of this.nodes) maxR = Math.max(maxR, n.radius ?? 0)
    const cell = (maxR + pad) * 2 || 1
    const grid = new Map<string, SimNode[]>()
    for (const n of this.nodes) {
      const k = `${Math.floor((n.x + n.vx) / cell)},${Math.floor((n.y + n.vy) / cell)}`
      const list = grid.get(k)
      if (list) list.push(n)
      else grid.set(k, [n])
    }
    for (const n of this.nodes) {
      const cx = Math.floor((n.x + n.vx) / cell)
      const cy = Math.floor((n.y + n.vy) / cell)
      const rn = (n.radius ?? 0) + pad
      for (let gx = cx - 1; gx <= cx + 1; gx++) {
        for (let gy = cy - 1; gy <= cy + 1; gy++) {
          for (const m of grid.get(`${gx},${gy}`) ?? []) {
            if (m === n) continue
            let dx = n.x + n.vx - (m.x + m.vx)
            let dy = n.y + n.vy - (m.y + m.vy)
            const min = rn + (m.radius ?? 0) + pad
            let d2 = dx * dx + dy * dy
            if (d2 >= min * min) continue
            if (d2 === 0) {
              dx = 0.01
              dy = 0.01
              d2 = 0.0002
            }
            const d = Math.sqrt(d2)
            const push = ((min - d) / d) * 0.35
            n.vx += dx * push
            n.vy += dy * push
          }
        }
      }
    }
  }
}

/** Phyllotaxis spiral: a deterministic, evenly spread starting position. */
export function seedPosition(i: number): { x: number; y: number } {
  const radius = 10 * Math.sqrt(0.5 + i)
  const angle = i * Math.PI * (3 - Math.sqrt(5))
  return { x: radius * Math.cos(angle), y: radius * Math.sin(angle) }
}

/** Adjacency lists for undirected links. */
export function adjacency(count: number, links: [number, number][]): number[][] {
  const out: number[][] = Array.from({ length: count }, () => [])
  for (const [a, b] of links) {
    out[a].push(b)
    out[b].push(a)
  }
  return out
}

/** Nodes within `depth` links of `start` (the local graph). */
export function neighborhood(start: number, depth: number, adj: number[][]): Set<number> {
  const seen = new Set([start])
  let frontier = [start]
  for (let d = 0; d < depth; d++) {
    const next: number[] = []
    for (const n of frontier) {
      for (const m of adj[n]) {
        if (!seen.has(m)) {
          seen.add(m)
          next.push(m)
        }
      }
    }
    frontier = next
  }
  return seen
}

/** Node radius from its number of links: grows slowly so hubs stay in proportion. */
export function nodeRadius(degree: number): number {
  return Math.min(15, 3.6 + 2.3 * Math.log2(1 + degree))
}

/** Scale and offset that fit the nodes into a width × height view. */
export function fitTransform(
  nodes: { x: number; y: number }[],
  width: number,
  height: number,
  padding = 60
): { k: number; x: number; y: number } {
  if (nodes.length === 0) return { k: 1, x: width / 2, y: height / 2 }
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const n of nodes) {
    x0 = Math.min(x0, n.x)
    y0 = Math.min(y0, n.y)
    x1 = Math.max(x1, n.x)
    y1 = Math.max(y1, n.y)
  }
  const w = Math.max(x1 - x0, 1)
  const h = Math.max(y1 - y0, 1)
  const k = Math.min(2, Math.max(0.05, Math.min((width - padding * 2) / w, (height - padding * 2) / h)))
  return { k, x: width / 2 - ((x0 + x1) / 2) * k, y: height / 2 - ((y0 + y1) / 2) * k }
}

export interface LabelBox {
  x: number
  y: number
  w: number
  h: number
}

/** Owner of placed labels: never matches a node index. */
const LABEL = -3

/** Rectangles bucketed on a coarse grid, for fast overlap tests. */
class BoxGrid {
  private cells = new Map<string, { box: LabelBox; owner: number }[]>()
  constructor(private size = 48) {}

  private keys(b: LabelBox): string[] {
    const out: string[] = []
    for (let x = Math.floor(b.x / this.size); x <= Math.floor((b.x + b.w) / this.size); x++)
      for (let y = Math.floor(b.y / this.size); y <= Math.floor((b.y + b.h) / this.size); y++) out.push(`${x},${y}`)
    return out
  }

  add(box: LabelBox, owner = -1): void {
    for (const k of this.keys(box)) {
      const list = this.cells.get(k)
      if (list) list.push({ box, owner })
      else this.cells.set(k, [{ box, owner }])
    }
  }

  /** True when `a` overlaps anything except entries owned by `ignore`. */
  hits(a: LabelBox, ignore = -2): boolean {
    for (const k of this.keys(a)) {
      for (const { box: b, owner } of this.cells.get(k) ?? []) {
        // Only a node's own dot is skipped; placed labels always count.
        if (ignore >= 0 && owner === ignore) continue
        if (a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y) return true
      }
    }
    return false
  }
}

export interface LabelCandidate {
  /** Positions to try, best first (below, above, right, left of the node). */
  boxes: LabelBox[]
  forced: boolean
  /** Node the label belongs to: its own dot is not an obstacle. */
  owner: number
}

/**
 * Greedy label placement. Labels are tried in priority order; each takes
 * the first of its positions that overlaps neither a placed label nor
 * another node's dot. Unforced labels with no free position are skipped;
 * forced ones (the hovered note, its neighbors, the current note) fall
 * back to their first position. Returns candidate index → chosen position.
 */
export function placeLabels(candidates: LabelCandidate[], obstacles: { box: LabelBox; owner: number }[] = []): Map<number, number> {
  const grid = new BoxGrid()
  for (const o of obstacles) grid.add(o.box, o.owner)
  const chosen = new Map<number, number>()
  candidates.forEach((c, i) => {
    let pick = c.boxes.findIndex((box) => !grid.hits(box, c.owner))
    if (pick < 0 && c.forced) pick = 0
    if (pick < 0) return
    grid.add(c.boxes[pick], LABEL)
    chosen.set(i, pick)
  })
  return chosen
}
