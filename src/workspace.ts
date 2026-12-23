import { entry, now, type Item, type Project } from './model'
import type { Run } from './platform/contract'
import { trackPassageEdits } from './passageReview'

export function root(p: Project) {
  return p.items.find((i) => i.kind === 'Section' && !i.parentId)!
}
export function related(p: Project, n: Item) {
  const direct = new Set(p.links.flatMap((l) => (l.from === n.id ? [l.to] : l.to === n.id ? [l.from] : [])))
  const ids = new Set([...direct, ...p.links.filter((l) => direct.has(l.from)).map((l) => l.to)])
  return p.items.filter((i) => i.id !== n.id && (ids.has(i.id) || i.parentId === n.id))
}
export function contextIds(p: Project, n: Item) {
  return n.contextIds ?? p.links.filter((l) => l.from === n.id).map((l) => l.to)
}
export function buildContext(p: Project, n: Item, include = contextIds(p, n)) {
  const ancestors: Item[] = []
  for (
    let parent = p.items.find((i) => i.id === n.parentId);
    parent;
    parent = p.items.find((i) => i.id === parent?.parentId)
  ) {
    if (ancestors.includes(parent)) break
    ancestors.unshift(parent)
  }
  if (n.kind !== 'Section') ancestors.unshift(root(p))
  const lines = ancestors.flatMap((a) => [
    a.title,
    a.objective,
    a.guidance && 'Guidance — ' + a.guidance,
    ' ',
  ])
  lines.push(
    n.kind + ' — ' + n.title,
    n.objective && 'Objective — ' + n.objective,
    n.summary && 'Summary — ' + n.summary,
    n.guidance && 'Guidance — ' + n.guidance,
    n.citation || '',
    n.year || '',
    n.url || '',
  )
  for (const item of related(p, n).filter((i) => include.includes(i.id))) {
    const links = p.links.filter(
      (l) =>
        (l.to === item.id && (l.from === n.id || include.includes(l.from))) ||
        (l.from === item.id && l.to === n.id),
    )
    lines.push(
      ' ',
      item.kind + ' — ' + item.title,
      item.summary,
      item.citation || '',
      item.year || '',
      item.url || '',
    )
    for (const l of links)
      lines.push(
        [
          p.items.find((i) => i.id === l.from)?.title,
          l.label,
          p.items.find((i) => i.id === l.to)?.title,
          l.locator,
        ]
          .filter(Boolean)
          .join(' · '),
      )
  }
  return lines.filter(Boolean).join('\n')
}
export function marked(p: Project) {
  return p.items.flatMap((item) =>
    item.tasks.filter((t) => t.selected && !t.done).map((task) => ({ item, task })),
  )
}

// Apply one completed job only once, keeping the previous text and any competing changes.
export function applyRun(p: Project, run: Run) {
  if (p.lastRunId === run.id) return
  p.lastRunId = run.id
  for (const r of run.results) {
    const n = p.items.find((i) => i.id === r.itemId)
    if (!n) continue
    if (n.updated !== run.versions[n.id]) {
      n.history.unshift(
        entry(
          'Newer edits preserved. Unapplied result from ' +
            r.model +
            '\n' +
            [
              n.tasks.find((t) => t.id === r.taskId)?.title,
              r.title,
              r.objective,
              r.summary,
              r.guidance,
              r.reviewNote,
              ...(r.tasks ?? []).map((t) => t.title + ' — ' + t.details),
            ]
              .filter(Boolean)
              .join('\n'),
        ),
      )
      continue
    }
    if (run.type === 'rework') {
      const changed: string[] = []
      for (const field of ['title', 'objective', 'summary', 'guidance'] as const) {
        const value = r[field]
        if (value != null && value !== n[field]) {
          changed.push('Previous ' + field + ' — ' + (n[field] || '(empty)'))
          n[field] = value
        }
      }
      for (const edit of r.tasks ?? []) {
        const task = n.tasks.find((t) => t.id === edit.id)
        if (task && (task.title !== edit.title || task.details !== edit.details)) {
          changed.push('Previous task — ' + task.title + '\n' + task.details)
          task.title = edit.title
          task.details = edit.details
        }
      }
      if (changed.length) {
        n.comments
          .filter((c) => c.kind === 'instruction' && r.addressedCommentIds?.includes(c.id))
          .forEach((c) => (c.resolved = true))
        n.history.unshift(
          entry(['Reworked by ' + r.model, r.reviewNote, ...changed].filter(Boolean).join('\n')),
        )
      } else
        n.history.unshift(
          entry(
            ['Rework returned no changes. Instructions remain open.', r.reviewNote]
              .filter(Boolean)
              .join('\n'),
          ),
        )
    } else {
      const t = n.tasks.find((t) => t.id === r.taskId)
      if (!t) continue
      n.history.unshift(entry('Result for “' + t.title + '” · ' + r.model + '\n' + r.summary))
      t.result = r.summary
      t.selected = false
      if (n.status !== 'Complete') n.status = 'In review'
    }
  }
}

export function amend(original: Project, fn: (draft: Project) => void): Project {
  const p = structuredClone(original)
  fn(p)
  p.updated = now()
  const old = new Map(original.items.map((i) => [i.id, i]))
  for (const item of p.items) {
    const previous = old.get(item.id)
    if (previous) trackPassageEdits(previous, item)
    if (JSON.stringify(previous) !== JSON.stringify(item)) item.updated = p.updated
  }
  p.title = root(p).title
  return p
}
