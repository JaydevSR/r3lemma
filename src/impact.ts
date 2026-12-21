import type { InputPin, Item, Project } from './model'
import { assessment, revision, type Dependency } from './review'
import type { FileState } from './platform/desktop'

export type Edge = { source: string; target: string; dependency?: Dependency; pin?: InputPin }
export type Path = { ids: string[]; quote: string; locator: string; edge?: string; steps?: Edge[] }
export type Concern = {
  key: string
  source: string
  name: string
  reason: string
  before: string
  after: string
  paths: Path[]
}
export type Files = Map<string, FileState>

// A replacement comparison has the same source, relationship and earlier
// revision. Objections use distinct IDs, even if they quote identical words.
export function comparisonIdentity(key: string) {
  try {
    const parts = JSON.parse(key)
    if (Array.isArray(parts)) return JSON.stringify(parts.slice(0, 3))
  } catch {
    // An objection ID is already stable.
  }
  return key
}
export function graph(project: Project) {
  const edges: Edge[] = []
  for (const item of project.items) {
    for (const d of assessment(item).inputs) edges.push({ source: d.source, target: item.id, dependency: d })
    for (const pin of item.inputVersions ?? []) {
      const confirmed = edges.filter((e) => e.source === pin.itemId && e.target === item.id && !e.pin)
      if (confirmed.length) for (const edge of confirmed) edge.pin = pin
      else edges.push({ source: pin.itemId, target: item.id, pin })
    }
  }
  return edges
}
export function reach(edges: Edge[], start: string, seeds?: Edge[]): Path[] {
  const result: Path[] = []
  // Visit once per route, not once per graph. Two proofs can meet at the
  // same finding and still lead to a single passage decision.
  const queue: { ids: string[]; steps: Edge[]; options: Edge[] }[] = [
    { ids: [start], steps: [], options: seeds ?? edges },
  ]
  while (queue.length) {
    const { ids, steps, options } = queue.pop()!
    for (const e of options) {
      if (e.source !== ids.at(-1) || ids.includes(e.target)) continue
      const next = [...ids, e.target]
      const chain = [...steps, e]
      result.push({
        ids: next,
        steps: chain,
        quote: e.dependency?.quote ?? '',
        locator: e.dependency?.locator ?? '',
        edge: e.dependency?.id,
      })
      queue.push({ ids: next, steps: chain, options: edges })
    }
  }
  return result
}
export function pathsByTarget(c: Concern, project: Project) {
  const result = new Map<string, Path[]>()
  for (const path of c.paths) {
    const target = path.ids.at(-1)!
    const passage = project.items.find((i) => i.id === target)?.kind === 'Section'
    const key = JSON.stringify([target, passage ? [path.quote, path.locator || path.edge] : ''])
    result.set(key, [...(result.get(key) ?? []), path])
  }
  return result
}
export function locateQuote(item: Item, quote: string) {
  if (!quote) return ''
  const text = [
    item.title,
    item.objective,
    item.summary,
    item.guidance,
    assessment(item).claim === item.summary ? '' : assessment(item).claim,
  ].join('\n')
  const index = text.indexOf(quote) // Include overlapping repeats, e.g. AA in AAA.
  if (index < 0) return 'Original quote no longer found'
  return text.indexOf(quote, index + 1) >= 0 ? 'Ambiguous quote · multiple matches' : 'Exact quote'
}

export function concerns(p: Project, files: Files) {
  const edges = graph(p)
  const items = new Map(p.items.map((i) => [i.id, i]))
  const groups = new Map<string, { c: Concern; seeds: Edge[] }>()
  function add(e: Edge, kind: string, reason: string, before: string, after: string) {
    const key = JSON.stringify([kind, e.source, before, after])
    const group = groups.get(key) ?? {
      c: {
        key,
        source: e.source,
        name: items.get(e.source)?.title ?? e.dependency?.title ?? 'Missing input',
        reason,
        before,
        after,
        paths: [],
      },
      seeds: [] as Edge[],
    }
    group.seeds.push(e)
    groups.set(key, group)
  }
  for (const edge of edges) {
    const d = edge.dependency
    if (!d) continue
    const source = items.get(d.source)
    const current = source ? revision(source) : ''
    if (current !== d.recorded)
      add(edge, 'text', source ? 'Evidence changed' : 'Source removed', d.recorded, current)
    if (d.link) {
      const link = p.links.find((l) => l.id === d.link!.id)
      const describe = (l: Dependency['link']) =>
        l ? JSON.stringify([l.from, l.label, l.to, l.locator ?? '']) : ''
      if (describe(link) !== describe(d.link))
        add(
          edge,
          'link:' + d.link.id,
          link ? 'Relationship or locator changed' : 'Relationship removed',
          describe(d.link),
          describe(link),
        )
    }
  }
  for (const owner of p.items) {
    for (const pin of owner.inputVersions ?? []) {
      const v = items.get(pin.itemId)?.versions?.find((v) => v.id === pin.versionId)
      const state = v && files.get(v.path)
      if (v && (!state || state.state === 'unchecked' || state.sha256 === v.sha256)) continue
      const edge = { source: pin.itemId, target: owner.id, pin }
      add(
        edge,
        'file',
        !v ? 'Recorded version unavailable' : state?.state === 'missing' ? 'File unavailable' : 'File changed',
        v?.sha256 ?? pin.versionId,
        state?.sha256 ?? 'unavailable',
      )
    }
  }
  const list: Concern[] = []
  // The graph describes confirmed material only. Ordinary project links never seed a concern.
  for (const { c, seeds } of groups.values()) {
    c.paths = reach(edges, c.source, seeds)
    list.push(c)
  }
  for (const i of p.items) {
    for (const r of i.reviewLog ?? [])
      if (r.action === 'Objection') {
        list.push({
          key: r.issue,
          source: i.id,
          name: i.title,
          reason: r.reason,
          before: r.subject,
          after: revision(i),
          paths: [{ ids: [i.id], locator: '', quote: '' }, ...reach(edges, i.id)],
        })
      }
  }
  return list
}

export function readable(raw: string) {
  if (!raw) return 'Unavailable'
  try {
    const fields = JSON.parse(raw)
    if (Array.isArray(fields)) return fields.flat(2).filter(Boolean).join('\n')
  } catch {
    /* Text or file digest */
  }
  return raw
}
