import { entry, now, uid, type Item, type Project } from './model'
import { revision } from './review'
import { pathsByTarget, type Concern } from './impact'

export type Citation = { run: string; task: string; review: string; excerpt: string; answer: string }
export type Action =
  | 'Objection'
  | 'Keep wording'
  | 'Needs revision'
  | 'Confirm correction'
  | 'Keep historical'
  | 'Sign off'
  | 'Reopen'
export type ReviewRecord = {
  id: string
  created: string
  issue: string
  action: Action
  reason: string
  evidence: string
  correction: string
  subject: string
  passage: string
  citation?: Citation
}
export function log(p: Project, c: Concern) {
  return p.items
    .flatMap((item) =>
      (item.reviewLog ?? []).filter((r) => r.issue === c.key).map((record) => ({ record, item })),
    )
    .sort((a, b) => a.record.created.localeCompare(b.record.created))
}
export function progress(p: Project, c: Concern) {
  const history = log(p, c)
  const targets = [...pathsByTarget(c, p)].map(([key, paths]) => {
    const item = p.items.find((i) => i.id === paths[0].ids.at(-1))!
    const last = history.filter((h) => h.item === item && h.record.passage === key).at(-1)?.record
    const subject = revision(item)
    const done =
      !!last &&
      last.subject === subject &&
      ['Keep wording', 'Keep historical', 'Confirm correction'].includes(last.action)
    return { key, item, last, done, subject, quote: paths[0].quote, locator: paths[0].locator }
  })
  const remaining = targets.filter((t) => !t.done).length
  const sign = history.filter((h) => ['Sign off', 'Reopen'].includes(h.record.action)).at(-1)?.record
  const resolved =
    !remaining &&
    sign?.action === 'Sign off' &&
    sign.evidence === JSON.stringify(targets.map((t) => t.last?.id).sort())
  return { history, targets, remaining, resolved }
}
export function record(
  i: Item,
  action: Action,
  issue: string,
  reason: string,
  passage = '',
  evidence = '',
  correction = '',
  citation?: Citation,
) {
  const id = uid()
  const event: ReviewRecord = {
    id,
    created: now(),
    action,
    issue: issue || id,
    subject: revision(i),
    reason,
    passage,
    evidence,
    correction,
    citation,
  }
  ;(i.reviewLog ??= []).push(event)
  i.history.unshift(
    entry(
      [action, reason, evidence && action === 'Objection' ? evidence : '', correction]
        .filter(Boolean)
        .join('\n'),
    ),
  )
  return event
}
