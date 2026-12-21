import { deviceSetting, record } from './device'
import { uid, type Project } from '../model'
import { comparisonIdentity, type Concern, type Files } from '../impact'
import type { Simulation } from '../platform/desktop'

export const stepNames = {
  files: 'Check files',
  compare: 'Compare revisions',
  inspect: 'Inspect affected passage',
  challenge: 'Open Challenge',
}
export type Kind = keyof typeof stepNames
export const kinds = Object.keys(stepNames) as Kind[]
export type ReviewStep = {
  id: string
  kind: Kind
  target: string
  mark?: { stamp: string; revision: number; skipped: boolean }
}
export type Checklist = {
  id: string
  project: string
  name: string
  steps: ReviewStep[]
  finished: boolean
  current?: string
}
export type Target = { id: string; name: string; stamp: string; action: string; task?: string }
export type Targets = Record<Kind, Target[]>

// Never persist the concern key itself. It can contain the evidence text.
export async function reviewKey(value: unknown) {
  const bytes = new TextEncoder().encode(JSON.stringify(value))
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, '0')).join('')
}

export const lists = deviceSetting<Checklist[]>('review-lists', [], (data) => {
  if (!Array.isArray(data)) return []
  const valid = (item: unknown) => {
    const step = record(item),
      m = record(step.mark)
    return (
      typeof step.id === 'string' &&
      kinds.includes(step.kind as Kind) &&
      typeof step.target === 'string' &&
      (!step.mark ||
        (typeof m.stamp === 'string' && typeof m.skipped === 'boolean' && Number.isInteger(m.revision)))
    )
  }
  return data.filter((item) => {
    const row = record(item)
    return (
      typeof row.id === 'string' &&
      typeof row.project === 'string' &&
      typeof row.name === 'string' &&
      typeof row.finished === 'boolean' &&
      Array.isArray(row.steps) &&
      row.steps.length &&
      row.steps.every(valid)
    )
  })
})

export async function reviewTargets(
  project: Project,
  concerns: Concern[],
  files: Files,
  runs: Simulation[],
): Promise<Targets> {
  const items = project.items
  const filesStamp = await reviewKey([
    items.flatMap((i) => [...(i.inputVersions ?? []), ...(i.versions ?? [])]),
    Array.from(files),
  ])
  const targets: Targets = {
    files: [{ id: project.id, action: project.id, name: 'Project file checks', stamp: filesStamp }],
    inspect: await Promise.all(
      items.map(async (i) => ({ id: i.id, name: i.title, stamp: await reviewKey(i), action: i.id })),
    ),
    compare: await Promise.all(
      concerns.map(async (c) => {
        return {
          id: await reviewKey(comparisonIdentity(c.key)),
          name: c.name + ' · ' + c.reason,
          // Path display metadata is not part of an existing device checklist.
          stamp: await reviewKey([
            c.key,
            c.after,
            c.paths.map(({ ids, quote, locator, edge }) => ({ ids, quote, locator, edge })),
          ]),
          action: c.key,
        }
      }),
    ),
    challenge: runs.flatMap((r) => {
      const a = r.attempts[0]
      if (
        r.projectId !== project.id ||
        !r.chat ||
        r.delegatedFrom ||
        r.state !== 'Completed' ||
        typeof a?.response !== 'string' ||
        !a.request.taskId
      )
        return []
      return [
        {
          id: r.id,
          name: a.title + ' · ' + r.id.slice(0, 6),
          stamp: r.id,
          action: r.id,
          task: a.request.taskId,
        },
      ]
    }),
  }
  for (const options of Object.values(targets)) {
    const counts = new Map<string, number>()
    for (const choice of options) counts.set(choice.name, (counts.get(choice.name) ?? 0) + 1)
    const seen = new Map<string, number>()
    for (const choice of options) {
      const n = counts.get(choice.name)!
      if (n === 1) continue
      const ordinal = (seen.get(choice.name) ?? 0) + 1
      seen.set(choice.name, ordinal)
      choice.name += ' · ' + ordinal + ' of ' + n
    }
  }
  return targets
}
export function stepFor(kind: Kind, targets: Targets): ReviewStep {
  return { id: uid(), kind, target: targets[kind][0]?.id ?? '' }
}
export function reviewState(step: ReviewStep, targets: Targets) {
  const target = targets[step.kind].find((t) => step.target === t.id)
  const mark = step.mark
  const skipped = !!mark?.skipped
  const current = !!target && mark?.stamp === target.stamp
  return {
    step,
    target,
    complete: current && !skipped,
    skipped,
    changedAfterSkip: skipped && !!target && !current,
    remaining: !skipped && !current,
    label: skipped ? 'Skipped' : !target ? 'Target missing' : current ? 'Completed' : mark ? 'Stale' : 'Remaining',
  }
}
