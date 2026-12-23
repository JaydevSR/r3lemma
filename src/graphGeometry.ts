import type { Item, Link, Project } from './model'
import { graph } from './impact'

// Draw confirmed evidence even when nobody created a general project link.
// Derived edges are view-only. They never add sources to a model request.
export function knowledgeLinks(project: Project): Link[] {
  const links = [...project.links]
  const present = new Set(project.items.map((item) => item.id))
  const recorded = new Map(links.map((link) => [link.id, link]))
  for (const { source, target, dependency, pin } of graph(project)) {
    if (!present.has(source)) continue
    const origin = dependency?.link
    const link = origin && recorded.get(origin.id)
    if (origin && link && link.from === origin.from && link.to === origin.to) continue
    links.push({
      from: source,
      to: target,
      id: JSON.stringify(['evidence', target, dependency?.id, pin?.versionId]),
      label: dependency ? 'Evidence' : 'Pinned input',
      locator: dependency?.locator,
    })
  }
  return links
}

export type Point = { x: number; y: number }

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)

// Put hubs near the center, then choose the nearest free place to the neighbors
// already placed. A staggered grid reserves space for the label under every icon.
export function graphLayout(items: Item[], edges: Link[], aspect: number) {
  const adj = new Map(items.map((item) => [item.id, new Set<string>()]))
  for (const { from, to } of edges) {
    adj.get(from)?.add(to)
    adj.get(to)?.add(from)
  }
  const positions = new Map<string, Point>()
  const slots: Point[] = []
  const radius = Math.ceil(Math.sqrt(items.length))
  const score = (p: Point) => Math.hypot(p.x / aspect, p.y)
  for (let i = -radius; i <= radius; i++) {
    for (let j = -radius; j <= radius; j++) slots.push({ x: (j + (i % 2) / 2) * 168, y: i * 113 })
  }
  slots.sort((a, b) => score(a) - score(b))
  slots.length = items.length
  const unplaced = new Set(adj.keys())
  while (unplaced.size) {
    let best = -1,
      next = ''
    for (const id of unplaced) {
      const links = adj.get(id)!
      const weight = links.size + Array.from(links).filter((n) => positions.has(n)).length * 2
      if (weight > best) {
        best = weight
        next = id
      }
    }
    const anchors = Array.from(adj.get(next)!).flatMap((id) => (positions.has(id) ? [positions.get(id)!] : []))
    let min = Infinity,
      chosen = 0
    slots.forEach((point, index) => {
      const cost = anchors.reduce((sum, neighbor) => sum + distance(point, neighbor), score(point) * 0.15)
      if (cost < min) {
        min = cost
        chosen = index
      }
    })
    positions.set(next, slots.splice(chosen, 1)[0])
    unplaced.delete(next)
  }
  return { positions, adj }
}

// Quadratic curves meet the circumference along their tangent. Opposing
// and parallel records get separate lanes, even when their labels match.
const mix = (a: Point, b: Point, t: number) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })
const rim = (node: Point, bend: Point) => mix(node, bend, 23 / (distance(node, bend) || 1))
function linkCurve(a: Point, b: Point, bend: number) {
  const length = distance(a, b) || 1
  const control = {
    x: (a.x + b.x) / 2 - ((b.y - a.y) * bend) / length,
    y: (a.y + b.y) / 2 + ((b.x - a.x) * bend) / length,
  }
  const start = rim(a, control),
    end = rim(b, control)
  return {
    path: 'M' + start.x + ' ' + start.y + ' Q' + control.x + ' ' + control.y + ' ' + end.x + ' ' + end.y,
    at(t: number) {
      const p = mix(start, control, t),
        q = mix(control, end, t)
      return { ...mix(p, q, t), angle: (Math.atan2(q.y - p.y, q.x - p.x) * 180) / Math.PI }
    },
  }
}

type Box = Point & { w: number; h: number }
const overlaps = (a: Box, b: Box) => Math.abs(a.x - b.x) < a.w + b.w && Math.abs(a.y - b.y) < a.h + b.h
// Keep a conservative box for an unmeasured, potentially two-line title.
const width = (text: string) => Math.min(74, text.length * 3.9 + 6)

// Test local obstructions only. A long edge is sampled at short intervals to
// keep the selected verbs and arrows clear of crossings without measuring DOM.
function obstacles() {
  const buckets = new Map<string, (Box & { edge?: string })[]>()
  function cells({ x, y, w, h }: Box) {
    const keys = []
    for (let i = Math.floor((x - w) / 80); i <= Math.floor((x + w) / 80); i++)
      for (let j = Math.floor((y - h) / 80); j <= Math.floor((y + h) / 80); j++) keys.push(i + ':' + j)
    return keys
  }
  return {
    add(box: Box, edge?: string) {
      const record = { ...box, edge }
      for (const key of cells(box)) {
        if (!buckets.has(key)) buckets.set(key, [])
        buckets.get(key)!.push(record)
      }
    },
    blocked(box: Box, edge: string, marksOnly = false) {
      return cells(box).some((key) =>
        buckets.get(key)?.some((b) => b.edge !== edge && (!marksOnly || !b.edge) && overlaps(box, b)),
      )
    },
  }
}

export function connections(items: Item[], links: Link[], positions: Map<string, Point>) {
  const occupied = obstacles(),
    nodes = obstacles()
  for (const item of items) {
    const p = positions.get(item.id)!
    const circle = { ...p, w: 24, h: 24 }
    const two = width(item.title) === 74
    const caption = { x: p.x, y: p.y + (two ? 46 : 36), w: width(item.title), h: two ? 21 : 11 }
    for (const index of [nodes, occupied]) {
      index.add(circle)
      index.add(caption)
    }
  }
  const key = (a: string, b: string) => JSON.stringify([a, b])
  const order = new Map<string, number>(),
    totals = new Map<string, number>()
  for (const { from, to } of links) {
    const k = key(from, to)
    totals.set(k, (totals.get(k) ?? 0) + 1)
  }
  const routes = links.map((link) => {
    const { from, to } = link,
      a = positions.get(from)!,
      b = positions.get(to)!
    const k = key(from, to),
      idx = order.get(k) ?? 0
    order.set(k, idx + 1)
    const lane = totals.has(key(to, from)) ? idx + 0.5 : idx - (totals.get(k)! - 1) / 2
    const base = distance(a, b) > 265 ? 65 : 0
    const route = linkCurve(a, b, lane ? lane * 64 + Math.sign(lane) * base : base)
    const parts = Math.ceil((distance(a, b) + Math.abs(lane) * 64) / 8)
    for (let i = 1; i < parts; i++) occupied.add({ ...route.at(i / parts), w: 4, h: 4 }, link.id)
    return { link, route }
  })
  const arrows = routes.map(({ route, link }) => {
    // Prefer a point towards the destination. Fall back to the largest
    // opening between caption and icon when several links share that space.
    const candidates = [
      0.76,
      0.67,
      0.84,
      0.59,
      0.9,
      0.51,
      0.42,
      0.33,
      0.24,
      0.15,
      ...Array.from({ length: 43 }, (_, i) => (46 - i) / 50),
    ].map((t) => route.at(t))
    const clear = (p: Point, marksOnly = false) => !occupied.blocked({ ...p, w: 9, h: 9 }, link.id, marksOnly)
    const gap = (pad: number) => candidates.find((p) => !nodes.blocked({ ...p, w: pad, h: pad }, link.id))
    const point =
      candidates.find((p) => clear(p)) ??
      candidates.find((p) => clear(p, true)) ??
      gap(8) ??
      gap(6) ??
      gap(2) ??
      candidates[0]
    occupied.add({ ...point, w: 10, h: 9 })
    return point
  })
  return routes.map(({ route, link }, index) => {
    const arrow = arrows[index]
    const w = width(link.label)
    const label =
      link.label.length <= 20
        ? [0.42, 0.5, 0.33, 0.6, 0.25, 0.7, 0.8]
            .map((t) => route.at(t))
            .find((p) => !occupied.blocked({ ...p, w, h: 11 }, link.id))
        : undefined
    if (label) occupied.add({ ...label, w, h: 11 })
    return { link, arrow, path: route.path, label }
  })
}
