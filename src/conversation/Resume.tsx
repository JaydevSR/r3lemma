import type { Project, Simulation } from '../platform/desktop'
import type { Item } from '../model'
import type { DiscussionHit } from '../ProjectSearch'
import { progress } from '../decisions'
import { readable } from '../impact'
import { kept } from './passages'
import type { Navigation } from './types'

export function discussionHits(p: Project, history: Simulation[], search: string): DiscussionHit[] {
  const query = search.trim().toLowerCase()
  if (!query) return []
  const matches: DiscussionHit[] = []
  const { organization, threads, turns } = p.journal
  const byRun = new Map(history.filter((run) => run.projectId === p.id && run.chat).map((r) => [r.id, r]))
  for (const t of [...turns].reverse()) {
    const attempt = byRun.get(t.runs.at(-1) ?? '')?.attempts[0]
    const answer = t.externalAnswer ?? (typeof attempt?.response === 'string' ? attempt.response : '')
    const thread = threads.find((d) => d.id === t.threadId)
    const title = organization.names[t.threadId] ?? thread?.title ?? t.question.slice(0, 70)
    const topics = organization.topics
      .filter((g) => g.turns.includes(t.id))
      .map((g) => organization.names[g.id] ?? g.title)
    const notes = organization.notes.filter((n) => n.turnId === t.id).map((n) => n.text)
    const fields = [
      answer,
      t.question,
      ...t.excerpts.flatMap((e) => [e.title, e.locator, e.text]),
      ...notes,
      ...topics,
      title,
    ]
    const field = fields.find((value) => value.toLowerCase().includes(query))
    if (!field) continue
    const index = field.toLowerCase().indexOf(query)
    matches.push({
      id: t.id,
      turnId: t.id,
      kind: thread?.fork ? 'Side discussion' : 'Conversation',
      title,
      excerpt: field.slice(Math.max(0, index - 54), index + query.length + 85),
      quote: field === answer ? field.slice(index, index + query.length) : '',
    })
    if (matches.length >= 50) break
  }
  return matches
}

export function Resume({
  project,
  navigation,
  history,
  outline,
  reading,
  toggleReading,
}: {
  project: Project
  navigation: Navigation
  history: Simulation[]
  outline?: () => void
  reading: boolean
  toggleReading: () => void
}) {
  const doc = project.document
  const passage = kept(doc)
    .sort((a, b) => a.passage.created.localeCompare(b.passage.created))
    .at(-1)
  const unanswered = [...project.journal.turns]
    .reverse()
    .find(
      (t) =>
        !t.imported &&
        !t.externalAnswer &&
        !t.runs.some((id) => history.some((r) => r.id === id && r.state === 'Completed')),
    )
  const task = doc.items
    .flatMap((item) => item.tasks.filter((task) => !task.done).map((task) => ({ task, item })))
    .at(-1)
  const change = navigation.concerns.find((issue) => !progress(doc, issue).resolved)
  const recent = [...project.journal.turns]
    .reverse()
    .find(
      (t) => t.externalAnswer || history.some((run) => t.runs.includes(run.id) && run.state === 'Completed'),
    )
  if (!passage && !task && !change && !unanswered && !recent) return null
  return (
    <details className="resume">
      <summary>Where you left off</summary>
      <div>
        {outline && (
          <>
            <button
              onClick={(e) => {
                e.currentTarget.closest('details')!.open = false
                outline()
              }}
            >
              Question outline
            </button>
            <button
              onClick={(e) => {
                e.currentTarget.closest('details')!.open = false
                toggleReading()
              }}
            >
              {reading ? 'Exit reading view' : 'Reading view'}
            </button>
          </>
        )}
        {passage ? (
          <button onClick={() => navigation.open(passage.item.id)}>
            Kept in {passage.item.title} · {passage.passage.quote.slice(0, 110)}
          </button>
        ) : (
          recent && (
            <button onClick={() => navigation.go(recent.id)}>
              Latest answer · {recent.question.slice(0, 110)}
            </button>
          )
        )}
        {unanswered && (
          <button onClick={() => navigation.go(unanswered.id)}>
            Open question · {unanswered.question.slice(0, 110)}
          </button>
        )}
        {task && (
          <button onClick={() => navigation.open(task.item.id)}>
            Unfinished · {task.task.title.slice(0, 110)}
          </button>
        )}
        {change && (
          <button onClick={() => navigation.inbox(change.key)}>
            Review · {change.name} · {change.reason}
          </button>
        )}
      </div>
    </details>
  )
}

export function Timeline({
  item,
  project,
  go,
}: {
  item: Item
  project: Project
  go: (id: string, quote?: string) => void
}) {
  const doc = project.document
  const ids = new Set(item.assessment?.inputs.map((i) => i.source))
  const records = doc.items
    .filter((i) => i.id === item.id || ids.has(i.id))
    .flatMap((i) => [
      ...i.history.map((h) => ({ id: h.id, created: h.created, body: h.body, title: i.title })),
      ...(i.reviewLog ?? [])
        .filter((r) => !i.history.some((h) => h.created === r.created && h.body.startsWith(r.action)))
        .map((r) => ({
          id: r.id,
          created: r.created,
          title: i.title,
          body: [r.action, r.reason, r.evidence, r.correction].filter(Boolean).join('\n'),
        })),
    ])
    .sort((a, b) => a.created.localeCompare(b.created))
  const origin = project.journal.turns.find(
    (t) => t.id === item.origin?.taskId && t.runs.includes(item.origin.runId),
  )
  return (
    <details className="review-box">
      <summary>What changed?</summary>
      <p>
        Recorded changes to this item and its confirmed inputs. Earlier edits without history are unavailable.
      </p>
      {origin && (
        <button className="ins-text" onClick={() => go(origin.id)}>
          Original conversation answer
        </button>
      )}
      {item.assessment?.inputs.map((d) => (
        <details key={d.id}>
          <summary>
            {d.title} · {d.revision} {d.locator}
          </summary>
          <div className="ws-quote">{d.quote}</div>
          <div className="ws-quote">{readable(d.recorded)}</div>
        </details>
      ))}
      {records.map((r) => (
        <details key={r.id}>
          <summary>
            {new Date(r.created).toLocaleString()} · {r.title} · {r.body.split('\n')[0].slice(0, 72)}
          </summary>
          <div className="ws-quote">{r.body}</div>
        </details>
      ))}
      {!records.length && <p>No dated changes recorded.</p>}
    </details>
  )
}
