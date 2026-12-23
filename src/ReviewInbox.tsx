import { usePaneFocus } from './usePaneFocus'
import { RichText } from './RichText'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleDashed,
  ListChecks,
  RotateCcw,
} from 'lucide-react'
import type { Project, Update } from './model'
import { Modal } from './Dialogs'
import { Routes, type ReviewPosition, type ReviewStop } from './ImpactPanel'
import { root } from './workspace'
import type { Concern } from './impact'
import { filterNames, reminderDay, useInboxState, type Filter } from './desktop/inboxState'
import { reviewQueue, type Reminder, type ReviewRow } from './reviewQueue'
import './inbox.css'

export type { Reminder } from './reviewQueue'

// A visit to an item or a run temporarily unmounts the inbox. Preserve the
// session on that route only. No raw concern keys go to device storage.
export type InboxMemory = {
  filter?: Filter
  positions?: Map<string, ReviewStop>
  scroll?: number
  resume?: string
}
type Props = ReviewPosition & {
  memory: InboxMemory
  start?: string
  checklists: () => void
  revision: number
  problem: string
  fileCoverage: string
  project: Project
  projectLabel?: string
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

function FollowUp({
  date,
  today,
  locked,
  change,
}: {
  date?: string
  today: string
  locked: boolean
  change: (postpone: boolean, until?: string) => void
}) {
  const [until, set] = useState('')
  const postponed = !!date && date > today
  return (
    <details className="inbox-date">
      <summary>
        <Bell aria-hidden size={14} /> {postponed ? 'Change date' : 'Set reminder'}
      </summary>
      <div className="ws-row">
        <label className="ws-field">
          Remind me on
          <input type="date" disabled={locked} min={today} value={until} onChange={(e) => set(e.target.value)} />
        </label>
        <button className="ws-btn" disabled={locked || until <= today} onClick={() => change(true, until)}>
          Defer until date
        </button>
      </div>
      <small>
        Choose a future day. The concern stays open and returns to this inbox then or when the evidence changes.
        Only on this device.
      </small>
    </details>
  )
}

export function ReviewInbox({
  returning,
  rememberStop,
  memory,
  start,
  checklists,
  problem,
  fileCoverage,
  project,
  projectLabel = project.title,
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
  const [origin, clearReturn] = useState(returning)
  const [editing, edit] = useState('')
  const [hint, report] = useState('')
  const [discard, ask] = useState(false)
  const focusPane = usePaneFocus()
  const [positions] = useState(() => memory.positions ?? new Map<string, ReviewStop>())
  const listRef = useRef<HTMLDivElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const selector = useRef<HTMLSelectElement>(null)
  const [last, mark] = useState('')
  const queue = useMemo(() => reviewQueue(project, list, reminders), [project, list, reminders])
  // A local optimistic save can move a row to Signed off, then fail. Hold the
  // checked document and row order until the native write actually succeeds.
  const confirmed = useRef({ project, queue })
  const lostNote = !!editing && !queue.some((r) => r.key === editing)
  const frozen = pending || lostNote
  useLayoutEffect(() => {
    if (!frozen) confirmed.current = { project, queue }
  }, [frozen, project, queue])
  const rows = frozen ? confirmed.current.queue : queue
  const checked = frozen ? confirmed.current.project : project
  const unresolved = rows.filter((r) => !r.resolved)
  const signed = rows.filter((r) => r.resolved)
  const count = unresolved.length
  const prefs = useInboxState(
    project.id,
    memory.filter ?? (focus ? 'all' : undefined),
    unresolved.map((r) => [r.key, r.stamp, r.legacy]),
  )
  const { filter } = prefs
  const later = unresolved.filter((r) => prefs.deferred(r.key))
  const visible = unresolved.filter((r) => !prefs.deferred(r.key) && (filter === 'all' || filter === r.kind))
  const current = rows.find((r) => r.key === focus)
  const deferred = !!current && prefs.deferred(current.key)
  const position = visible.findIndex((r) => r.key === focus)
  const protectedNote = !!editing
  const locked = pending || protectedNote
  const blocked = locked || prefs.loading
  const after = useRef<{ key: string; previous?: string; next?: string }>({ key: '' })
  const previous =
    position > 0
      ? visible[position - 1]?.key
      : current?.resolved && after.current.key === focus
        ? after.current.previous
        : undefined
  const next =
    position >= 0
      ? visible[position + 1]?.key
      : ((current?.resolved && after.current.key === focus ? after.current.next : undefined) ?? visible[0]?.key)
  const dismissal = useRef<{ key: string; next?: string } | undefined>(undefined)
  useLayoutEffect(() => {
    memory.filter = filter
    memory.positions = positions
    if (position >= 0) after.current = { key: focus, previous, next }
  }, [memory, filter, positions, position, focus, previous, next])
  useLayoutEffect(() => {
    if (listRef.current && memory.scroll) listRef.current.scrollTop = memory.scroll
    if (memory.resume) {
      const control = memory.resume
      memory.resume = undefined
      requestAnimationFrame(() =>
        document.querySelector<HTMLElement>('.inbox-detail [data-return="' + control + '"]')?.focus(),
      )
    }
  }, [])
  function locate(key: string) {
    requestAnimationFrame(() => {
      const el = Array.from(listRef.current?.querySelectorAll<HTMLElement>('[data-concern]') ?? []).find(
        (n) => n.dataset.concern === key,
      )
      if (el && el.getClientRects().length) {
        el.focus()
        el.scrollIntoView({ block: 'nearest' })
      } else selector.current?.focus()
    })
  }
  function visit(key: string, message = '') {
    clearReturn(undefined)
    remember(key)
    mark(key)
    report(message)
    if (key)
      requestAnimationFrame(() => {
        heading.current?.focus({ preventScroll: true })
        heading.current?.parentElement?.scrollTo({ top: 0 })
        const active = listRef.current?.querySelector('.inbox-row[aria-current=true]')
        active?.scrollIntoView({ block: 'nearest' })
      })
  }
  useLayoutEffect(() => {
    if (pending) return
    const saved = dismissal.current
    if (saved) {
      dismissal.current = undefined
      if (!rows.some((r) => r.key === saved.key)) {
        const key = visible.find((r) => r.key === saved.next)?.key ?? visible[0]?.key ?? ''
        visit(key, 'Kept in Runs. The original answer is still available there.')
        if (!key) locate('')
      }
    } else if (focus && !current && !protectedNote) {
      visit('', 'This concern is no longer current. Check the updated queue.')
      locate('')
    }
  }, [pending, focus, current, protectedNote])
  function toggle(postpone: boolean, until?: string) {
    if (!current || blocked || !prefs.toggle(focus, postpone, until)) return
    const neighbor = next ?? previous
    const key = postpone ? (neighbor ?? '') : focus
    visit(
      key,
      postpone
        ? (until ? 'Deferred until ' + reminderDay(until) + '.' : 'Deferred on this device.') +
            ' Still counted as open.'
        : 'Returned to active review.',
    )
    if (!key)
      requestAnimationFrame(() => listRef.current?.querySelector<HTMLElement>('.deferred > summary')?.focus())
  }
  function back() {
    if (locked) return
    const key = focus
    visit('')
    mark(key)
    locate(key)
  }
  function row(r: ReviewRow) {
    const due = prefs.date(r.key)
    const number = rows.indexOf(r) + 1
    return (
      <button
        key={r.key}
        className="inbox-row"
        data-concern={r.key}
        aria-current={r === current ? 'true' : undefined}
        disabled={locked}
        onClick={() => visit(r.key)}
      >
        <span className="inbox-tag">
          <span>{String(number).padStart(2, '0')}</span>
          {due ? (due > prefs.day ? 'Deferred to ' : 'Due ') + reminderDay(due) : r.reason}
        </span>
        <strong>{r.title}</strong>
        {r.excerpt && <span className="inbox-excerpt">{r.excerpt}</span>}
        {due && <span>{r.reason}</span>}
        <small>
          {r.stale && <b>Stale decision · </b>}
          {r.summary}
        </small>
      </button>
    )
  }
  const date = prefs.date(focus)
  const reminder = current?.reminder
  const openCount = count
    ? count + (count === 1 ? ' open concern' : ' open concerns')
    : fileCoverage
      ? 'File checks incomplete'
      : 'No open concerns'
  const hidden = count - visible.length - later.length
  const empty = !count
    ? fileCoverage
      ? 'No other concerns to review'
      : signed.length
        ? 'All concerns signed off'
        : 'No concerns to review'
    : hidden
      ? 'No matching concerns'
      : 'All open concerns are deferred'
  const explain = !count
    ? signed.length
      ? 'Open a signed decision to review its history or reopen the concern.'
      : 'Changes to confirmed evidence, objections and earlier answers appear here.'
    : hidden
      ? 'Reset filters to see the other open concerns.'
      : 'Open Deferred to review them now. They still count as open.'
  return (
    <Modal
      title="Review inbox"
      close={() => {
        if (pending) return
        if (protectedNote) ask(true)
        else close()
      }}
    >
      <div className="inbox" data-unsaved={protectedNote} data-detail={!!current}>
        <header className="inbox-bar">
          <div className="inbox-count">
            <strong>{openCount}</strong>
            <small title={projectLabel}><RichText compact>{projectLabel}</RichText></small>
          </div>
          <div className="inbox-tools">
            <button
              className="ws-btn quiet"
              data-focus={start === 'files' ? true : undefined}
              disabled={locked}
              onClick={refresh}
            >
              <RotateCcw />
              Check files
            </button>
            <button className="ws-btn" disabled={locked} onClick={checklists}>
              <ListChecks /> Review checklists
            </button>
          </div>
        </header>
        <div className="review-controls">
          {current && (
            <button className="ws-btn quiet compact inbox-back" disabled={locked} onClick={back}>
              <ArrowLeft /> Back
            </button>
          )}
          <select
            ref={selector}
            aria-label="Filter concerns"
            value={filter}
            disabled={locked}
            data-focus={!focus && start !== 'files' ? true : undefined}
            onChange={(e) => {
              if (prefs.apply(e.target.value as Filter)) visit('')
            }}
          >
            {Object.entries(filterNames).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
          <button
            className="ws-btn quiet compact"
            disabled={blocked || !previous}
            onClick={() => previous && visit(previous)}
          >
            <ChevronLeft />
            Previous
          </button>
          <small role="status">
            {prefs.loading
              ? 'Checking…'
              : position < 0
                ? visible.length + ' shown'
                : position + 1 + ' of ' + visible.length}
          </small>
          <button className="ws-btn quiet compact" disabled={blocked || !next} onClick={() => next && visit(next)}>
            Next
            <ChevronRight />
          </button>
        </div>
        {(prefs.issue || problem || hint || fileCoverage) && (
          <div className="inbox-notice">
            {(prefs.issue || problem) && <p role="alert">{prefs.issue || problem}</p>}
            {fileCoverage && <p role="status">{fileCoverage}</p>}
            {hint && <p role="status">{hint}</p>}
          </div>
        )}
        <div className="inbox-body">
          <section className="inbox-list" aria-label="Review queue">
            <div
              className="inbox-rows"
              ref={listRef}
              onScroll={(e) => {
                memory.scroll = e.currentTarget.scrollTop
              }}
            >
              {prefs.loading ? (
                <p role="status">Checking reminders…</p>
              ) : (
                <>
                  {!visible.length && (
                    <div className="inbox-empty">
                      <strong>{empty}</strong>
                      <p>{explain}</p>
                    </div>
                  )}
                  {visible.map(row)}
                  {!!later.length && (
                    <details className="deferred" open={deferred || later.some((r) => r.key === last)}>
                      <summary>Deferred · {later.length}</summary>
                      <small>Still open. A new revision brings a concern back.</small>
                      {later.map(row)}
                    </details>
                  )}
                  {!!signed.length && (
                    <details open={current?.resolved || signed.some((r) => r.key === last)}>
                      <summary>Signed off · {signed.length}</summary>
                      {signed.map(row)}
                    </details>
                  )}
                </>
              )}
            </div>
            <footer className="inbox-prefs">
              <label className="ws-choice">
                <input
                  type="checkbox"
                  checked={prefs.remembered}
                  disabled={locked}
                  onChange={(e) => prefs.remember(e.target.checked)}
                />
                Remember filters for this project
              </label>
              <div>
                <small>{prefs.loading ? 'Checking…' : hidden + ' hidden · ' + later.length + ' deferred'}</small>
                <button
                  className="ws-btn quiet compact"
                  disabled={locked}
                  onClick={() => {
                    if (prefs.reset()) {
                      // Reset explicitly starts again at the first outstanding target.
                      positions.clear()
                      visit('')
                      selector.current?.focus()
                    }
                  }}
                >
                  Reset filters
                </button>
              </div>
            </footer>
          </section>
          {current ? (
            <section key={focus} className="inbox-detail review-box ws-disclosure" aria-label="Current concern">
              <h3 ref={heading} data-focus={start !== 'files' ? true : undefined} tabIndex={-1}>
                <span className="inbox-tag">
                  {String(rows.indexOf(current) + 1).padStart(2, '0')} · {current.reason}
                </span>
                {current.title}
              </h3>
              <div className="inbox-scope">
                <small>
                  {current.stale && <b>Stale decision · </b>}
                  {current.summary}
                </small>
                {date && (
                  <strong>
                    {deferred ? 'Deferred to ' : 'Due '}
                    {reminderDay(date)}
                  </strong>
                )}
                {!current.resolved && (
                  <button
                    className="ws-btn compact"
                    disabled={blocked || !prefs.ready}
                    onClick={() => toggle(!deferred)}
                  >
                    {deferred ? 'Bring back' : 'Defer'}
                  </button>
                )}
              </div>
              {!current.resolved && (
                <FollowUp
                  key={date ?? ''}
                  locked={blocked || !prefs.ready}
                  today={prefs.day}
                  date={date}
                  change={toggle}
                />
              )}
              {current.resolved && (
                <p className="inbox-resolved">
                  <Check size={16} aria-hidden />{' '}
                  {visible.length
                    ? visible.length + ' left in this view.'
                    : count
                      ? 'Last match signed off. ' + count + ' other concerns remain open.'
                      : fileCoverage
                        ? 'Known concerns signed off. File checks are incomplete.'
                        : 'All concerns signed off.'}
                </p>
              )}
              {current.concern && (
                <Routes
                  initialCompare={start === 'compare' && !last}
                  concern={current.concern}
                  project={checked}
                  update={update}
                  returning={origin?.concern === focus ? origin : positions.get(focus)}
                  rememberStop={rememberStop}
                  superseded={lostNote}
                  pending={pending}
                  open={(id) => {
                    if (!locked) open(id)
                  }}
                  inbox={{
                    editing: (key) => {
                      edit(key)
                      report('')
                    },
                    position: (stop) => positions.set(focus, stop),
                    next:
                      position >= 0 && next
                        ? () => visit(next, 'Decision recorded. Moved to the next concern.')
                        : undefined,
                    completed: (action) => {
                      if (action === 'Sign off' || action === 'Reopen') {
                        mark(focus)
                        requestAnimationFrame(() =>
                          listRef.current
                            ?.querySelector('.inbox-row[aria-current=true]')
                            ?.scrollIntoView({ block: 'nearest' }),
                        )
                      }
                    },
                  }}
                />
              )}
              {reminder && (
                <div className="inbox-answer">
                  <strong>Changed since this answer</strong>
                  <ul>
                    {reminder.changes.map((text, i) => (
                      <li key={i}>{text}</li>
                    ))}
                  </ul>
                  <div className="ws-row">
                    <button
                      className="ws-btn primary"
                      data-return="run"
                      disabled={locked}
                      onClick={() => {
                        memory.resume = 'run'
                        runs(reminder.run, reminder.task)
                      }}
                    >
                      Compare original answer
                    </button>
                    {reminder.finding && checked.items.some((i) => i.id === reminder.finding) && (
                      <button
                        className="ws-btn"
                        data-return="finding"
                        disabled={locked}
                        onClick={() => {
                          memory.resume = 'finding'
                          open(reminder.finding!)
                        }}
                      >
                        Open finding
                      </button>
                    )}
                  </div>
                  <p>
                    Remove this reminder from the project inbox. The answer remains in Runs. This records no
                    decision.
                  </p>
                  <button
                    className="ws-btn"
                    disabled={blocked}
                    onClick={() => {
                      if (dismissal.current) return
                      dismissal.current = { key: focus, next: next ?? previous }
                      update((p) => {
                        const item = root(p)
                        item.dismissedAnswers = [...(item.dismissedAnswers ?? []), reminder.digest]
                      })
                    }}
                  >
                    Keep in Runs
                  </button>
                </div>
              )}
            </section>
          ) : (
            <section className="inbox-welcome">
              <CircleDashed aria-hidden size={28} />
              <h3>{prefs.loading ? 'Checking reminders…' : visible.length ? 'Choose a concern' : empty}</h3>
              {!prefs.loading &&
                (visible.length ? (
                  <>
                    <p>Follow the evidence to each affected passage, then record a decision for that revision.</p>
                    <button className="ws-btn primary" disabled={locked} onClick={() => visit(visible[0].key)}>
                      Review first concern <ArrowRight />
                    </button>
                  </>
                ) : (
                  <p>{explain}</p>
                ))}
            </section>
          )}
        </div>
        {discard && (
          <Modal title="Discard review note?" close={() => ask(false)}>
            <div className="dialog-stack">
              <p>Closing the inbox discards your note. Recorded decisions stay in the project.</p>
              <div className="ws-row">
                <button
                  data-focus
                  className="ws-btn primary"
                  onClick={() => {
                    ask(false)
                    focusPane(() =>
                      document
                        .querySelector<HTMLTextAreaElement>('.inbox-detail .review-decision textarea')
                        ?.focus(),
                    )
                  }}
                >
                  Keep editing
                </button>
                <button className="ws-btn danger" onClick={close}>
                  Discard note and close
                </button>
              </div>
            </div>
          </Modal>
        )}
      </div>
    </Modal>
  )
}
