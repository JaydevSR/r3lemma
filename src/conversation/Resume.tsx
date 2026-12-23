import { RichText } from '../RichText'
import { useState } from 'react'
import { History, ChevronRight, Bookmark, MessageCircle, CircleHelp, ListTodo, CircleDashed } from 'lucide-react'
import { Modal } from '../Dialogs'
import type { Project, Simulation } from '../platform/desktop'
import type { Item } from '../model'
import type { DiscussionHit } from '../ProjectSearch'
import { progress } from '../decisions'
import { readable } from '../impact'
import { kept } from './passages'
import { draftQuote } from '../passageReview'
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
}: {
  project: Project
  navigation: Navigation
  history: Simulation[]
}) {
  const [shown, show] = useState(false)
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
    .find((t) => t.externalAnswer || history.some((run) => t.runs.includes(run.id) && run.state === 'Completed'))
  if (!passage && !task && !change && !unanswered && !recent) return null
  function visit(action: () => void) {
    show(false)
    action()
  }
  function scope(id: string, question: string) {
    const thread = project.journal.threads.find((t) => t.id === id)
    const name = project.journal.organization.names[id] ?? thread?.title
    const base = thread?.fork
      ? 'Side discussion'
      : project.journal.threads[0] === thread
        ? 'Main discussion'
        : 'Conversation'
    return base + (name && name !== question && name !== project.title ? ' · ' + name : '')
  }
  return (
    <>
      <button
        className="ws-btn quiet compact resume-trigger"
        type="button"
        aria-haspopup="dialog"
        title="Where you left off"
        onClick={() => show(true)}
      >
        <History size={16} aria-hidden />
        <span>Where you left off</span>
      </button>
      {shown && (
        <Modal title="Where you left off" close={() => show(false)}>
          <div className="resume">
            {project.title !== recent?.question && project.title !== unanswered?.question && (
              <p>
                <RichText compact>{project.title}</RichText>
              </p>
            )}
            {passage && (
              <button
                className="ws-option"
                data-focus
                onClick={() => visit(() => navigation.open(passage.item.id))}
              >
                <Bookmark aria-hidden />
                <span>
                  <strong>Kept in {passage.item.title}</strong>
                  <small>
                    <RichText compact>{draftQuote(passage.item, passage.passage).slice(0, 160)}</RichText>
                  </small>
                </span>
                <ChevronRight aria-hidden />
              </button>
            )}
            {recent && (
              <button
                className="ws-option"
                data-focus={!passage || undefined}
                onClick={() => visit(() => navigation.go(recent.id))}
              >
                <MessageCircle aria-hidden />
                <span>
                  <strong>
                    Latest answer · <RichText compact>{recent.question.slice(0, 110)}</RichText>
                  </strong>
                  <small>{scope(recent.threadId, recent.question)}</small>
                </span>
                <ChevronRight aria-hidden />
              </button>
            )}
            {unanswered && (
              <button
                className="ws-option"
                onClick={() => visit(() => navigation.go(unanswered.id, '', undefined, true))}
              >
                <CircleHelp aria-hidden />
                <span>
                  <strong>
                    Open question · <RichText compact>{unanswered.question.slice(0, 110)}</RichText>
                  </strong>
                  <small>{scope(unanswered.threadId, unanswered.question)}</small>
                </span>
                <ChevronRight aria-hidden />
              </button>
            )}
            {task && (
              <button className="ws-option" onClick={() => visit(() => navigation.open(task.item.id))}>
                <ListTodo aria-hidden />
                <span>
                  <strong>Unfinished · {task.task.title.slice(0, 110)}</strong>
                  <small>{task.item.title}</small>
                </span>
                <ChevronRight aria-hidden />
              </button>
            )}
            {change && (
              <button className="ws-option" onClick={() => visit(() => navigation.inbox(change.key))}>
                <CircleDashed aria-hidden />
                <span>
                  <strong>Review · {change.name}</strong>
                  <small>{change.reason}</small>
                </span>
                <ChevronRight aria-hidden />
              </button>
            )}
          </div>
        </Modal>
      )}
    </>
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
      <p>Recorded changes to this item and its confirmed inputs. Earlier edits without history are unavailable.</p>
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
          <div className="ws-quote">
            <RichText>{d.quote}</RichText>
          </div>
          <div className="ws-quote">{readable(d.recorded)}</div>
        </details>
      ))}
      {records.map((r) => (
        <details key={r.id}>
          <summary>
            {new Date(r.created).toLocaleString()} · {r.title} · {r.body.split('\n')[0].slice(0, 72)}
          </summary>
          <div className="ws-quote">
            <RichText>{r.body}</RichText>
          </div>
        </details>
      ))}
      {!records.length && <p>No dated changes recorded.</p>}
    </details>
  )
}
