import type { Project } from './model'
import type { Concern } from './impact'
import type { Filter } from './desktop/inboxState'
import { progress } from './decisions'
import { displayTime } from './displayTime'

export type Reminder = {
  run: string
  started: string
  itemId: string
  task: string
  title: string
  finding?: string
  digest: string
  changes: string[]
}

export type ReviewRow = {
  key: string
  kind: Exclude<Filter, 'all'>
  title: string
  reason: string
  summary: string
  stale: boolean
  resolved: boolean
  stamp: unknown
  legacy?: unknown
  excerpt?: string
  concern?: Concern
  reminder?: Reminder
}

export function reviewQueue(project: Project, list: Concern[], reminders: Reminder[]) {
  const rows: ReviewRow[] = list.map((c) => {
    const { targets, history, remaining, resolved } = progress(project, c)
    const findings = targets.filter((t) => t.item.kind === 'Result').length
    const passages = targets.length - findings
    const stale = targets.some((t) => t.last && t.last.subject !== t.subject)
    const state = remaining
      ? remaining + (remaining === 1 ? ' awaiting decision' : ' awaiting decisions')
      : resolved
        ? 'Signed off'
        : 'Ready for sign-off'
    const objection = history.find((h) => h.record.action === 'Objection')?.record
    return {
      key: c.key,
      kind: objection ? 'objections' : 'evidence',
      excerpt: objection?.evidence,
      title: c.name,
      reason: c.reason,
      summary: [
        findings ? findings + (findings === 1 ? ' finding' : ' findings') : '',
        passages ? passages + (passages === 1 ? ' passage' : ' passages') : '',
        state,
      ]
        .filter(Boolean)
        .join(' · '),
      stale,
      resolved,
      // An unrelated decision on the same item also bumps item.updated.
      // Scope new reminders to this concern and accept existing device stamps.
      stamp: [c.after, targets.map((t) => [t.key, t.subject, t.last?.id]), history.at(-1)?.record.id],
      legacy: [c.after, targets.map((t) => [t.key, t.subject, t.item.updated, t.last?.id])],
      concern: c,
    }
  })
  for (const reminder of reminders) {
    const section = project.items.find((item) => item.id === reminder.itemId)
    rows.push({
      key: reminder.digest,
      kind: 'answers',
      title: reminder.title,
      reason: 'Earlier evidence',
      summary:
        (section?.title ?? 'Original section unavailable') +
        ' · ' +
        displayTime(reminder.started) +
        ' · Run ' +
        reminder.run.slice(0, 8),
      stale: false,
      resolved: false,
      stamp: reminder.digest,
      reminder,
    })
  }
  return rows
}
