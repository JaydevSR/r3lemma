import { entry, now, uid, type Item, type Project } from './model'
import { revision } from './review'
import { locateQuote, pathsByTarget, type Concern } from './impact'
import { decisionQuote, draftQuote } from './passageReview'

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
  wording?: string
  citation?: Citation
}
export function currentDecision(item: Item, record: ReviewRecord) {
  if (record.wording !== undefined) return record.wording === decisionQuote(item, record.passage)
  return record.subject === revision(item)
}

function wordingChanged(previous: string, current: string) {
  try {
    const a = JSON.parse(previous),
      b = JSON.parse(current)
    return [0, 1, 2, 3, 4, 8, 9, 10].some((index) => a[index] !== b[index])
  } catch {
    return false
  }
}
export function log(p: Project, c: Concern) {
  return p.items
    .flatMap((item) => (item.reviewLog ?? []).filter((r) => r.issue === c.key).map((record) => ({ record, item })))
    .sort((a, b) => a.record.created.localeCompare(b.record.created))
}
export function progress(p: Project, c: Concern) {
  // Group converging routes by the exact item and passage, never by display title.
  const history = log(p, c)
  const targets = [...pathsByTarget(c, p)].map(([key, paths]) => {
    const item = p.items.find((i) => i.id === paths[0].ids.at(-1))!
    const last = history.filter((h) => h.item === item && h.record.passage === key).at(-1)?.record
    const subject = revision(item)
    const stale = !!last && !currentDecision(item, last)
    const done = !!last && !stale && ['Keep wording', 'Keep historical', 'Confirm correction'].includes(last.action)
    const original = paths[0].quote
    const input = paths[0].steps?.at(-1)?.dependency
    const current = input ? draftQuote(item, input) : original
    const location = locateQuote(item, current)
    const wording = decisionQuote(item, key)
    const previous = last ?? item.reviewLog?.filter((r) => r.passage === key && r.wording).at(-1)
    const corrected = item.kind === 'Section' && original
      ? !!wording && wording !== (previous?.wording ?? original)
      : last?.action === 'Needs revision' && wordingChanged(last.subject, subject)
    return {
      key, item, last, done, stale, corrected, subject, paths, original, location,
      quote: location === 'Original quote no longer found' ? item.summary : current,
      locator: paths[0].locator,
    }
  })
  const remaining = targets.filter((t) => !t.done).length
  const sign = history.filter((h) => ['Sign off', 'Reopen'].includes(h.record.action)).at(-1)?.record
  const resolved =
    !remaining &&
    sign?.action === 'Sign off' &&
    sign.evidence === JSON.stringify(targets.map((t) => t.last?.id).sort())
  return { history, targets, remaining, resolved }
}
export type ReviewTarget = ReturnType<typeof progress>['targets'][number]

// This stamp is transient. Existing saved decisions keep their original issue,
// passage and material keys. An unrelated decision cannot stand in for one of them.
export function decisionContext(project: Project, concern: Concern) {
  const { targets, history } = progress(project, concern)
  return JSON.stringify([
    concern.key,
    concern.after,
    targets.map((t) => [t.key, t.subject, t.last?.id]),
    history.at(-1)?.record.id,
  ])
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
  id = uid(),
) {
  const event: ReviewRecord = {
    id,
    created: now(),
    action,
    issue: issue || id,
    subject: revision(i),
    wording: decisionQuote(i, passage),
    reason,
    passage,
    evidence,
    correction,
    citation,
  }
  ;(i.reviewLog ??= []).push(event)
  i.history.unshift(
    entry(
      [action, reason, evidence && action === 'Objection' ? evidence : '', correction].filter(Boolean).join('\n'),
    ),
  )
  return event
}
