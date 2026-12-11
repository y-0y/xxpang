import { describe, expect, it } from 'vitest'
import { adjacency, DEFAULT_LAYOUT, fitTransform, neighborhood, nodeRadius, placeLabels, seedPosition, Simulation, type SimNode } from './graph-layout'

function nodes(count: number, links: [number, number][]): SimNode[] {
  const adj = adjacency(count, links)
  return Array.from({ length: count }, (_, i) => ({ ...seedPosition(i), vx: 0, vy: 0, fx: null, fy: null, degree: adj[i].length }))
}

const dist = (a: SimNode, b: SimNode) => Math.hypot(a.x - b.x, a.y - b.y)

describe('Simulation', () => {
  it('settles: linked nodes end up close, unlinked ones apart, and it stops', () => {
    // Two triangles joined by nothing.
    const links: [number, number][] = [
      [0, 1],
      [1, 2],
      [2, 0],
      [3, 4],
      [4, 5],
      [5, 3]
    ]
    const ns = nodes(6, links)
    const sim = new Simulation(ns, links)
    let ticks = 0
    while (sim.running && ticks < 1000) {
      sim.tick()
      ticks++
    }
    expect(sim.running).toBe(false)
    expect(ticks).toBeLessThan(400)
    for (const n of ns) expect(Number.isFinite(n.x) && Number.isFinite(n.y)).toBe(true)
    const linked = (dist(ns[0], ns[1]) + dist(ns[3], ns[4])) / 2
    const across = Math.min(...[0, 1, 2].flatMap((i) => [3, 4, 5].map((j) => dist(ns[i], ns[j]))))
    expect(linked).toBeLessThan(across)
  })

  it('keeps a pinned node where it is held', () => {
    const ns = nodes(3, [[0, 1]])
    ns[0].fx = 100
    ns[0].fy = -50
    const sim = new Simulation(ns, [[0, 1]])
    for (let i = 0; i < 50; i++) sim.tick()
    expect(ns[0]).toMatchObject({ x: 100, y: -50 })
  })

  it('survives many nodes at the same spot', () => {
    const ns: SimNode[] = Array.from({ length: 50 }, () => ({ x: 0, y: 0, vx: 0, vy: 0, fx: null, fy: null, degree: 0 }))
    const sim = new Simulation(ns, [])
    for (let i = 0; i < 20; i++) sim.tick()
    expect(ns.every((n) => Number.isFinite(n.x))).toBe(true)
  })
})

describe('neighborhood', () => {
  it('collects nodes up to the given depth', () => {
    const adj = adjacency(5, [
      [0, 1],
      [1, 2],
      [2, 3]
    ])
    expect([...neighborhood(1, 1, adj)].sort()).toEqual([0, 1, 2])
    expect([...neighborhood(0, 2, adj)].sort()).toEqual([0, 1, 2])
    expect([...neighborhood(4, 3, adj)]).toEqual([4])
  })
})

describe('fitTransform', () => {
  it('centers the bounding box in the view', () => {
    const t = fitTransform(
      [
        { x: -100, y: 0 },
        { x: 100, y: 50 }
      ],
      800,
      600,
      50
    )
    // 3.5 would fit; small graphs are capped so nodes do not balloon.
    expect(t.k).toBeCloseTo(2)
    expect(-100 * t.k + t.x + (100 * t.k + t.x)).toBeCloseTo(800)
    expect(0 * t.k + t.y + (50 * t.k + t.y)).toBeCloseTo(600)
  })
})

describe('collision and grouping', () => {
  it('keeps nodes from overlapping', () => {
    // A star: many leaves around one hub would pile up without collision.
    const links: [number, number][] = Array.from({ length: 30 }, (_, i) => [0, i + 1])
    const ns = nodes(31, links).map((n) => ({ ...n, radius: nodeRadius(n.degree) }))
    const sim = new Simulation(ns, links)
    for (let i = 0; i < 400 && sim.running; i++) sim.tick()
    let closest = Infinity
    for (let i = 0; i < ns.length; i++)
      for (let j = i + 1; j < ns.length; j++) closest = Math.min(closest, dist(ns[i], ns[j]) - ns[i].radius! - ns[j].radius!)
    expect(closest).toBeGreaterThan(0)
  })

  it('around a hub, notes of the same folder sit together', () => {
    // Hub 0 links to 20 leaves, alternating between two folders.
    const links: [number, number][] = Array.from({ length: 20 }, (_, i) => [0, i + 1])
    const spread = (groupPull: number) => {
      const ns = nodes(21, links).map((n, i) => ({ ...n, radius: nodeRadius(n.degree), group: i === 0 ? -1 : i % 2 }))
      const sim = new Simulation(ns, links, { ...DEFAULT_LAYOUT, groupPull })
      for (let i = 0; i < 600 && sim.running; i++) sim.tick()
      let same = 0
      let other = 0
      let ns_ = 0
      let no = 0
      for (let i = 1; i < ns.length; i++)
        for (let j = i + 1; j < ns.length; j++) {
          if (ns[i].group === ns[j].group) {
            same += dist(ns[i], ns[j])
            ns_++
          } else {
            other += dist(ns[i], ns[j])
            no++
          }
        }
      return same / ns_ / (other / no)
    }
    expect(spread(DEFAULT_LAYOUT.groupPull)).toBeLessThan(spread(0) * 0.9)
  })
})

describe('nodeRadius', () => {
  it('grows slowly with links and is capped', () => {
    expect(nodeRadius(0)).toBeCloseTo(3.6)
    expect(nodeRadius(1)).toBeLessThan(nodeRadius(10))
    expect(nodeRadius(70)).toBeLessThanOrEqual(15)
    expect(nodeRadius(70) / nodeRadius(1)).toBeLessThan(3)
  })
})

describe('placeLabels', () => {
  const box = (x: number, y = 0) => ({ x, y, w: 50, h: 12 })
  const at = (x: number, forced = false, owner = -1) => ({ boxes: [box(x), box(x, -20)], forced, owner })

  it('moves a label to its next position, then skips it when nothing is free', () => {
    const shown = placeLabels([at(0), at(20), at(25)])
    expect([...shown]).toEqual([
      [0, 0],
      [1, 1]
    ])
  })

  it('always shows forced labels', () => {
    expect(placeLabels([at(0), at(20), at(25, true)]).get(2)).toBe(0)
  })

  it('avoids other nodes but not the label’s own node', () => {
    const dot = { box: { x: 10, y: 2, w: 8, h: 8 }, owner: 7 }
    expect(placeLabels([at(0, false, 7)], [dot]).get(0)).toBe(0)
    expect(placeLabels([at(0, false, 3)], [dot]).get(0)).toBe(1)
  })
})
