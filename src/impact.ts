import type { FileVersion, InputPin, Item, Project } from './model'
import { assessment, evidenceRevision, revision, type Dependency } from './review'
import { draftQuote, targetKey } from './passageReview'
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
  comparison?: 'text' | 'file' | 'wording' | 'link'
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
  const items = new Map(project.items.map((i) => [i.id, i]))
  for (const item of project.items) {
    for (const d of assessment(item).inputs) {
      if (d.quote && draftQuote(item, d) === '') continue
      const edge: Edge = { source: d.source, target: item.id, dependency: d }
      if (item.kind === 'Section') {
        // A passage can precede its first file recording. Keep that first
        // baseline stable when someone later records new versions of it.
        const first = items.get(d.source)?.versions?.[0]
        const versionId = d.fileVersion ?? first?.id
        if (versionId)
          edge.pin = { itemId: d.source, versionId, pinned: d.fileVersion ? d.revision : first!.recorded }
      }
      edges.push(edge)
    }
    for (const pin of item.inputVersions ?? []) {
      const confirmed = edges.filter((e) => e.source === pin.itemId && e.target === item.id && !e.pin)
      if (confirmed.length) for (const edge of confirmed) edge.pin = pin
      else edges.push({ source: pin.itemId, target: item.id, pin })
    }
  }
  return edges
}
export function fileEvidence(project: Project) {
  const items = new Map(project.items.map((i) => [i.id, i]))
  const snapshots = new Set<string>()
  const versions = new Map<string, FileVersion>()
  for (const { source, pin } of graph(project)) {
    const item = items.get(source)
    if (pin) {
      const v = item?.versions?.find((v) => v.id === pin.versionId)
      if (v) versions.set(JSON.stringify([source, v.id]), v)
    } else if (item?.excerptOrigin && !item.versions?.length && /^Lines \d+–\d+$/.test(item.locator ?? '')) {
      snapshots.add(source)
    }
  }
  return { versions: [...versions.values()], snapshots: snapshots.size }
}

// A reviewed file may now be moving back to the originally pinned bytes.
// The path still comes from the pin, even when the previous digest does not.
export function comparisonFiles(project: Project, concern: Concern) {
  if (concern.comparison !== 'file') return []
  const source = project.items.find((i) => i.id === concern.source)
  const paths = new Set<string>()
  for (const path of concern.paths) {
    const pin = path.steps?.[0]?.pin
    const version = pin && source?.versions?.find((v) => v.id === pin.versionId)
    if (version) paths.add(version.path)
  }
  return [...paths]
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
    const item = project.items.find((i) => i.id === target)
    const key = item ? targetKey(item, path.quote, path.locator, path.edge) : JSON.stringify([target, ''])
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

// Read the last accepted comparison from the append-only log. Keep the
// original comparison while its result is current (including reopen/sign-off).
// Later changes start at the reviewed revision, even if the input returns to
// its initial value. A cycle number prevents reuse of an old A → B sign-off.
function reviewedComparison(item: Item, d: Dependency, kind: string) {
  const key = targetKey(item, d.quote, d.locator, d.id)
  const records = item.reviewLog ?? []
  for (let i = records.length - 1; i >= 0; i--) {
    const r = records[i]
    if (r.passage !== key || !['Keep wording', 'Confirm correction'].includes(r.action)) continue
    try {
      const parts = JSON.parse(r.issue)
      if (
        Array.isArray(parts) &&
        parts[0] === kind && parts[1] === d.source &&
        typeof parts[2] === 'string' && typeof parts[3] === 'string'
      ) {
        return { before: parts[2], after: parts[3], cycle: Number.isSafeInteger(parts[4]) ? parts[4] : 0 }
      }
    } catch {
      // An objection ID is not a comparison.
    }
  }
}

export function concerns(p: Project, files: Files) {
  const edges = graph(p)
  const items = new Map(p.items.map((i) => [i.id, i]))
  const groups = new Map<string, { c: Concern; seeds: Edge[] }>()
  function add(e: Edge, kind: string, reason: string, before: string, after: string) {
    let cycle = 0
    const owner = items.get(e.target)
    if ((kind === 'text' || kind === 'file' || kind === 'wording') && owner && e.dependency) {
      const previous = reviewedComparison(owner, e.dependency, kind)
      if (previous) {
        const same = previous.after === after
        before = same ? previous.before : previous.after
        cycle = previous.cycle + (same ? 0 : 1)
      }
    }
    if (before === after) return
    const key = JSON.stringify([kind, e.source, before, after, ...(cycle ? [cycle] : [])])
    const group: { c: Concern; seeds: Edge[] } = groups.get(key) ?? {
      c: {
        key,
        source: e.source,
        name: items.get(e.source)?.title ?? e.dependency?.title ?? 'Missing input',
        reason,
        before,
        after,
        comparison: kind === 'text' || kind === 'file' || kind === 'wording' ? kind : 'link',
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
    const current = source ? evidenceRevision(source, d) : ''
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
  for (const edge of edges) {
    const { pin } = edge
    if (!pin) continue
    const v = items.get(pin.itemId)?.versions?.find((v) => v.id === pin.versionId)
    const state = v && files.get(v.path)
    if (v && (!state || state.state === 'unchecked')) continue
    add(
      edge,
      'file',
      !v ? 'Recorded version unavailable' : state?.state === 'missing' ? 'File unavailable' : 'File changed',
      v?.sha256 ?? pin.versionId,
      state?.sha256 ?? 'unavailable',
    )
  }
  // An input can return to its original value after the researcher rewrites
  // a sentence, but before confirming that correction. Keep the new wording
  // reviewable even if there is no longer an input difference to show.
  const covered = new Set([...groups.values()].flatMap(({ seeds }) => seeds.map((e) => e.dependency)))
  for (const edge of edges) {
    const d = edge.dependency
    const item = items.get(edge.target)
    if (!d?.quote || !item?.passages?.length || covered.has(d)) continue
    if (!item.passages.some((p) => p.dependencies.includes(d.id))) continue
    add(edge, 'wording', 'Draft wording changed', d.quote, draftQuote(item, d))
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
