import { useState, useRef } from 'react'
import type { Project, Update } from './model'
import { Modal } from './Dialogs'
import { Decisions } from './DecisionPanel'
import { Routes } from './ImpactPanel'
import { progress } from './decisions'
import { root } from './workspace'
import type { Concern } from './impact'
import { filterNames, useInboxState } from './desktop/inboxState'

export type Reminder = {
  run: string
  task: string
  title: string
  finding?: string
  digest: string
  changes: string[]
}
type Props = {
  start?: string
  checklists: () => void
  revision: number
  problem: string
  project: Project
  update: Update
  pending: boolean
  list: Concern[]
  reminders: Reminder[]
  open: (id: string) => void
  runs: (id: string, task?: string) => void
  close: () => void
  refresh: () => void
  focus: string
  remember: (key: string) => void
}
export function ReviewInbox({
  start,
  checklists,
  revision,
  problem,
  project,
  update,
  pending,
  list,
  reminders,
  open,
  runs,
  close,
  refresh,
  focus,
  remember,
}: Props) {
  const rows = list.map((c) => ({ c, ...progress(project, c) }))
  const unresolved = rows.filter((r) => !r.resolved)
  const resolved = rows.filter((r) => r.resolved)
  const count = unresolved.length + reminders.length
  const prefs = useInboxState(project.id, focus, [
    ...unresolved.map(
      (r) =>
        [r.c.key, [r.c.after, r.targets.map((t) => [t.key, t.subject, t.item.updated, t.last?.id])]] as [
          string,
          unknown,
        ],
    ),
    ...reminders.map((r) => [r.digest, r.digest] as [string, unknown]),
  ])
  const { filter } = prefs
  const [editing, edit] = useState('')
  const [hint, report] = useState('')
  const listRef = useRef<HTMLDivElement>(null)
  const filtered = unresolved.filter(
    (r) =>
      !prefs.deferred(r.c.key) &&
      (filter === 'all' ||
        filter === (r.history.some((h) => h.record.action === 'Objection') ? 'objections' : 'evidence')),
  )
  const previousAnswers =
    filter === 'all' || filter === 'answers' ? reminders.filter((r) => !prefs.deferred(r.digest)) : []
  const later = unresolved.filter((r) => prefs.deferred(r.c.key))
  const deferredAnswers = reminders.filter((r) => prefs.deferred(r.digest))
  const deferred = later.length + deferredAnswers.length
  const keys = [...filtered.map((r) => r.c.key), ...previousAnswers.map((r) => r.digest)]
  const position = keys.indexOf(focus)
  const protectedNote = !!editing
  function visit(key: string) {
    if (!key) return
    remember(key)
    report('')
    requestAnimationFrame(() => {
      const el = Array.from(listRef.current?.querySelectorAll<HTMLElement>('[data-concern]') ?? []).find(
        (node) => node.dataset.concern === key,
      )
      el?.focus()
      el?.scrollIntoView({ block: 'nearest' })
    })
  }
  function canLeave() {
    if (protectedNote) report('Record the decision or discard the note before leaving this concern.')
    return !pending && !protectedNote
  }
  function defer(key: string) {
    const postponed = prefs.deferred(key)
    return (
      <button
        className="ws-btn"
        disabled={pending || protectedNote || !prefs.ready}
        onClick={() => {
          if (!canLeave() || !prefs.toggle(key, !postponed)) return
          if (postponed) {
            visit(key)
          } else {
            const index = keys.indexOf(key)
            const next = keys[index + 1] ?? keys[index - 1]
            if (next) visit(next)
            else {
              remember('')
              requestAnimationFrame(() =>
                listRef.current?.querySelector<HTMLElement>('.deferred > summary')?.focus(),
              )
            }
          }
        }}
      >
        {postponed ? 'Bring back' : 'Defer'}
      </button>
    )
  }
  function row({ c, targets, remaining, resolved }: (typeof rows)[number]) {
    const results = targets.filter((t) => t.item.kind === 'Result').length
    return (
      <details className="review-box" key={c.key} open={focus === c.key}>
        <summary
          data-focus={focus === c.key ? true : undefined}
          data-concern={c.key}
          onClick={(event) => {
            event.preventDefault()
            if (canLeave()) remember(focus === c.key ? '' : c.key)
          }}
        >
          {c.name} · {c.reason}
          <small>
            {results} {results === 1 ? 'finding' : 'findings'} · {targets.length - results}{' '}
            {targets.length - results === 1 ? 'passage' : 'passages'} ·{' '}
            {remaining
              ? remaining + ' awaiting decisions'
              : progress(project, c).resolved
                ? 'Signed off'
                : 'Ready for sign-off'}
          </small>
        </summary>
        {!resolved && defer(c.key)}
        <Routes
          initialCompare={start === 'compare' && focus === c.key}
          concern={c}
          project={project}
          update={update}
          pending={pending || protectedNote}
          open={(id) => {
            if (canLeave()) open(id)
          }}
        />
        <Decisions
          project={project}
          update={update}
          pending={pending}
          concern={c}
          inbox={{
            revision,
            editing: (key) => {
              edit(key)
              report('')
            },
            next:
              position >= 0 && focus === c.key && keys[position + 1]
                ? () => visit(keys[position + 1])
                : undefined,
          }}
        />
      </details>
    )
  }
  return (
    <Modal
      title="Review inbox"
      close={() => {
        if (canLeave()) close()
      }}
    >
      <div className="dialog-stack" ref={listRef} data-unsaved={protectedNote}>
        <div className="ws-row">
          <strong>
            {count ? count + (count === 1 ? ' open concern' : ' open concerns') : 'No open concerns'}
          </strong>
          <button
            className="ws-btn"
            data-focus={start === 'files' ? true : undefined}
            disabled={pending || protectedNote}
            onClick={refresh}
          >
            Check files
          </button>
          <button className="ws-btn" disabled={pending || protectedNote} onClick={checklists}>
            Review checklists
          </button>
        </div>
        <div className="review-controls">
          <select
            aria-label="Filter concerns"
            value={filter}
            disabled={pending || protectedNote}
            onChange={(e) => {
              prefs.apply(e.target.value as keyof typeof filterNames)
              remember('')
            }}
          >
            <option value="all">All open</option>
            <option value="evidence">Changed evidence</option>
            <option value="objections">Objections</option>
            <option value="answers">Earlier answers</option>
          </select>
          <button
            className="ws-btn"
            disabled={pending || protectedNote || position <= 0}
            onClick={() => visit(keys[position - 1])}
          >
            Previous
          </button>
          <small role="status">
            {position < 0 ? keys.length + ' shown' : position + 1 + ' of ' + keys.length}
          </small>
          <button
            className="ws-btn"
            disabled={pending || protectedNote || !keys[position + 1]}
            onClick={() => visit(keys[position + 1])}
          >
            Next
          </button>
        </div>
        <div className="ws-row">
          <label className="ws-choice">
            <input
              type="checkbox"
              checked={prefs.remembered}
              disabled={pending || protectedNote}
              onChange={(e) => prefs.remember(e.target.checked)}
            />
            Remember filters for this project
          </label>
          <button
            className="ws-btn"
            disabled={pending || protectedNote}
            onClick={() => {
              prefs.reset()
              remember('')
            }}
          >
            Reset filters
          </button>
          <small>
            {filterNames[filter]} · {count - keys.length - deferred} hidden by filters · {deferred} deferred
          </small>
        </div>
        {prefs.issue && <p role="alert">{prefs.issue}</p>}
        {hint && <p role="status">{hint}</p>}
        {!keys.length && count > 0 && (
          <p>No immediate concerns here. Reset filters or open Deferred to review postponed work.</p>
        )}
        {problem && <p role="alert">{problem}</p>}
        {filtered.map(row)}
        {previousAnswers.map(reminder)}
        {!!deferred && (
          <details
            className="deferred"
            open={later.some((r) => r.c.key === focus) || deferredAnswers.some((r) => r.digest === focus)}
          >
            <summary>Deferred · {deferred}</summary>
            <small>Still counted as open. A new revision returns to active review.</small>
            {later.map(row)}
            {deferredAnswers.map(reminder)}
          </details>
        )}
        {!!resolved.length && (
          <details open={resolved.some((r) => r.c.key === focus)}>
            <summary>Signed off · {resolved.length}</summary>
            {resolved.map(row)}
          </details>
        )}
      </div>
    </Modal>
  )
  function reminder(r: Reminder) {
    return (
      <details className="review-box" key={r.digest} open={focus === r.digest}>
        <summary
          data-concern={r.digest}
          data-focus={focus === r.digest ? true : undefined}
          onClick={(e) => {
            e.preventDefault()
            if (canLeave()) remember(focus === r.digest ? '' : r.digest)
          }}
        >
          {r.title} · Earlier evidence
        </summary>
        <p>{r.changes.join(' · ')}</p>
        {defer(r.digest)}
        <button className="ins-text" disabled={pending || protectedNote} onClick={() => runs(r.run, r.task)}>
          Compare original answer
        </button>
        {r.finding && project.items.some((i) => i.id === r.finding) && (
          <button className="ins-text" disabled={pending || protectedNote} onClick={() => open(r.finding!)}>
            Open finding
          </button>
        )}
        <button
          className="ins-button"
          disabled={pending || protectedNote}
          onClick={() =>
            update((p) => {
              const i = root(p)
              i.dismissedAnswers = [...(i.dismissedAnswers ?? []), r.digest]
            })
          }
        >
          Keep in Runs
        </button>
      </details>
    )
  }
}
