import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, BarChart3, Columns2, History, ListOrdered, RefreshCw, Square } from 'lucide-react'
import { ProjectUsage } from './ProjectUsage'
import { initialUsage } from './usageReport'
import { AssignmentReview } from './Assignments'
import { Modal } from './Dialogs'
import { desktop, type Simulation, type WorkScope } from './platform/desktop'
import { destination } from './model-picker/choices'
import type { Project } from './model'
import { type Activity, simulatedRun } from './Simulation'
import { displayTime } from './displayTime'
import { RunRecord, RunMark, runName, openedAt, type Attempt } from './RunRecord'
import './simulation.css'

type Selection = { id: string; task?: string }
type Props = {
  pasted: number
  compare: () => void
  usage?: boolean
  project: Project
  activity: Activity
  go: (id: string, run: string) => void
  runId?: string
  taskId?: string
  pending: boolean
  review: (scope: WorkScope) => void
  open: (id: string, from: Selection, snapshot?: Project) => void
  close: () => void
}

function RunState({ state }: { state: string }) {
  return (
    <strong data-state={state}>
      <RunMark state={state} />
      {state}
    </strong>
  )
}
function scopeOf(run: Simulation) {
  if (run.chat) return 'Conversation'
  if (run.delegatedFrom) return 'Independent review'
  return run.attempts[0].request.role === 'rework' ? 'Rework' : run.settings.mode + ' batch'
}

// Keep the interruption itself distinct from progress on earlier tasks.
// An attempted call may already have incurred costs, even without a result.
function Recovery({ run, activity }: { run: Simulation; activity: Activity }) {
  const workers = run.attempts.filter((a) => a.request.role === 'worker' && !run.delegatedFrom)
  const done = workers.filter((a) => a.state === 'Completed').length
  const active = activity.latest?.id === run.id && activity.latest.projectId === run.projectId
  const partial = done > 0 && done < workers.length && run.state !== 'Working'
  const recovered = activity.recovered?.run === run.id ? activity.recovered.call : undefined
  const issue = active && activity.error
  if (issue) {
    return (
      <div className="sim-error" role="alert">
        <div>
          <strong>{activity.stopping ? 'Stop not saved' : 'Reply not saved'}</strong>
          <p>{issue}</p>
          <small>
            {activity.stopping
              ? 'Retry the stop before leaving.'
              : 'Retrying the local save makes no new request for this attempt.'}
          </small>
        </div>
        {!activity.stopping && (
          <button className="ws-btn primary" onClick={activity.retry}>
            Retry saving reply
          </button>
        )}
      </div>
    )
  }
  const interrupted = run.state === 'Interrupted'
  const working = active && run.state === 'Working'
  const info =
    working && activity.stopping
      ? 'Stopping…'
      : working && activity.settling
        ? 'Saving the response locally…'
        : working && activity.received
          ? 'Response received. Finish open edits to save it locally.'
          : interrupted
            ? 'A call may have finished before the app closed. Check its outcome before retrying. Nothing resumed.'
            : run.state === 'Stopped'
              ? 'Stopped by you. No further calls will start.'
              : run.state === 'Rejected'
                ? 'Assignments rejected. No workers started.'
                : run.state === 'Failed'
                  ? 'The attempt failed. Inspect its saved details before starting another request.'
                  : ''
  if (!info && !partial && !recovered) return null
  return (
    <div className="sim-recovery" role="status">
      {partial && (
        <strong>
          Partial result · {done} of {workers.length} worker replies saved.{' '}
        </strong>
      )}
      {info}
      {recovered && <span>Recovered the local save for call {recovered} without repeating it.</span>}
    </div>
  )
}

function Retry({
  tasks,
  run,
  chosen,
  change,
  disabled,
  review,
}: {
  tasks: Attempt[]
  run: Simulation
  chosen: string[]
  change: (ids: string[]) => void
  disabled: boolean
  review: Props['review']
}) {
  const available = tasks.map((a) => a.request.taskId!)
  const ids = chosen.filter((id) => available.includes(id))
  return (
    <section className="sim-retry" aria-label="Unfinished tasks">
      <small>Only selected tasks will enter a new preview. Starting the approved retry makes new calls.</small>
      {tasks.map(({ request, title }) => {
        const id = request.taskId!
        return (
          <label className="ws-choice" key={id}>
            <input
              type="checkbox"
              disabled={disabled}
              aria-label={'Retry ' + title}
              checked={ids.includes(id)}
              onChange={(e) => change(e.target.checked ? [...ids, id] : ids.filter((t) => t !== id))}
            />
            {title}
          </label>
        )
      })}
      <button
        className="ws-btn"
        disabled={disabled || !ids.length}
        onClick={() => review({ kind: 'retry', runId: run.id, taskIds: ids })}
      >
        Review retry
      </button>
    </section>
  )
}

export function RunHistory({
  compare,
  pasted,
  usage,
  project,
  go,
  activity,
  runId,
  taskId,
  pending,
  review,
  open,
  close,
}: Props) {
  const [history, setHistory] = useState<Simulation[]>([])
  const [report, showReport] = useState(!!usage)
  const [filters, setFilters] = useState(initialUsage)
  const [selected, select] = useState<Selection | undefined>(runId ? { id: runId, task: taskId } : undefined)
  const [historyError, setHistoryError] = useState('')
  const [saving, save] = useState(false)
  const [loading, load] = useState(true)
  const [collection, browse] = useState(false)
  const [refresh, tick] = useState(0)
  const [chosen, setChosen] = useState<string[]>([])
  const [assignments, choose] = useState<Record<string, Record<string, string>>>({})
  const [fromUsage, origin] = useState<{ run: string; index: number }>()
  const promoting = useRef(false)
  const selectedControl = useRef<HTMLButtonElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const output = useRef<HTMLDivElement>(null)
  const latest = activity.latest?.projectId === project.id ? activity.latest : undefined
  useEffect(() => {
    let active = true
    desktop
      .history(project.id)
      .then(
        (result) => {
          if (!active) return
          setHistory(result.filter((r) => r.projectId === project.id))
          setHistoryError('')
        },
        (reason) => {
          if (active) setHistoryError(String(reason))
        },
      )
      .finally(() => {
        if (active) load(false)
      })
    return () => {
      active = false
    }
  }, [project.id, latest, refresh])
  const runs = useMemo(() => {
    const recorded = latest ? [latest, ...history.filter((r) => r.id !== latest.id)] : [...history]
    return recorded.sort((a, b) => b.started.localeCompare(a.started))
  }, [latest, history])
  const run = selected ? runs.find((r) => r.id === selected.id) : runs[0]
  // Match a task by identity. The planner is allowed to change dispatch order.
  const attempt =
    run && (selected?.task ? run.attempts.find((a) => a.request.taskId === selected.task) : run.attempts[0])
  const working = activity.latest?.state === 'Working'
  const retryable =
    run?.attempts.filter(
      (a) =>
        !run.delegatedFrom &&
        a.request.role === 'worker' &&
        a.request.taskId &&
        ['Interrupted', 'Failed', 'Not started'].includes(a.state) &&
        project.items
          .find((i) => i.id === a.request.itemId)
          ?.tasks.some((t) => t.id === a.request.taskId && t.selected && !t.done),
    ) ?? []
  const canRetry = !!retryable.length && !working
  function viewRun(id: string, task?: string, move = true) {
    if (promoting.current) return
    if (run?.id !== id) setChosen([])
    select({ id, task })
    browse(false)
    showReport(false)
    if (move)
      requestAnimationFrame(() => {
        selectedControl.current?.focus({ preventScroll: true })
        selectedControl.current?.scrollIntoView({ block: 'nearest' })
      })
  }
  const identity = attempt?.request.taskId ?? ''
  useLayoutEffect(() => {
    if (report) return
    output.current?.scrollTo({ top: 0 })
    const node = selectedControl.current
    node?.scrollIntoView({ block: 'nearest' })
    // A changed status should never move focus out of a request or a retry.
    const modal = root.current?.closest('dialog')
    if (
      !modal?.contains(document.activeElement) ||
      document.activeElement?.matches('.sim-trigger,.dialog-top .ws-icon')
    )
      node?.focus({ preventScroll: true })
  }, [run?.id, identity, report])
  const focusRun = () =>
    requestAnimationFrame(() => {
      selectedControl.current?.focus({ preventScroll: true })
      selectedControl.current?.scrollIntoView({ block: 'nearest' })
    })
  function follow(id: string, snapshot?: Project) {
    if (run && attempt) open(id, { id: run.id, task: attempt.request.taskId ?? undefined }, snapshot)
  }
  async function promote(reviewedChanges: string | null) {
    if (!run || !attempt?.request.taskId || promoting.current || pending || working) return
    promoting.current = true
    save(true)
    try {
      const result = await desktop.promote(project.id, run.id, attempt.request.taskId, reviewedChanges)
      setHistory((previous) => previous.map((r) => (r.id === run.id ? result.run : r)))
      activity.promoted(result)
      const finding = result.run.attempts.find((a) => a.request.taskId === attempt.request.taskId)?.findingId
      if (finding) follow(finding, result.project.document)
    } finally {
      promoting.current = false
      save(false)
    }
  }
  const live = latest?.state === 'Working' ? latest : undefined
  const owner = live && run?.id === live.id
  const option = (r: Simulation) =>
    runName(r) + ' · ' + displayTime(r.started) + ' · ' + r.state + ' · ' + r.id.slice(0, 8)
  return (
    <Modal title={report ? 'Project usage' : 'Run history'} close={saving ? undefined : close}>
      <div ref={root} className="sim-history" data-busy={saving}>
        <div className="sim-header">
          <div className="sim-owner">
            <strong title={project.title}>{project.title}</strong>
            <small>
              {runs.length} {runs.length === 1 ? 'run' : 'runs'} · Local time
            </small>
          </div>
          <div className="sim-header-actions">
            {!report && (
              <button className="ws-btn quiet compact" disabled={saving} onClick={compare}>
                <Columns2 /> Compare saved answers
              </button>
            )}
            <button
              type="button"
              className="ws-btn compact"
              disabled={saving}
              onClick={() => {
                showReport(!report)
                if (report) focusRun()
              }}
            >
              {report ? (
                <>
                  <History />
                  Run history
                </>
              ) : (
                <>
                  <BarChart3 />
                  Project usage
                </>
              )}
            </button>
            {live && (!owner || report) && (
              <button
                className="ws-btn compact"
                disabled={saving}
                onClick={() => viewRun(live.id, live.attempts[live.calls - 1]?.request.taskId ?? undefined)}
              >
                Active run
              </button>
            )}
          </div>
        </div>
        {historyError && (
          <div className="sim-error" role="alert">
            <p>Could not read the run history. {historyError}</p>
            <button
              className="ws-btn"
              disabled={loading}
              onClick={() => {
                load(true)
                tick((n) => n + 1)
              }}
            >
              <RefreshCw />
              Retry loading history
            </button>
          </div>
        )}
        {report ? (
          loading ? (
            <p role="status">Reading history…</p>
          ) : (
            !historyError && (
              <ProjectUsage
                project={project.id}
                runs={runs}
                pasted={pasted}
                filters={filters}
                setFilters={setFilters}
                returning={fromUsage}
                open={(id, index) => {
                  const target = runs.find((r) => r.id === id)?.attempts[index]
                  if (!target) return
                  origin({ run: id, index })
                  viewRun(id, target.request.taskId ?? undefined)
                }}
              />
            )
          )
        ) : (
          <>
            {!!runs.length && (
              <div className="sim-current">
                <select
                  className="ws-input"
                  title={run ? option(run) : undefined}
                  aria-label={run && simulatedRun(run.settings) ? 'Simulation' : 'Run'}
                  value={run?.id ?? ''}
                  disabled={saving}
                  onChange={(e) => viewRun(e.target.value, undefined, false)}
                >
                  {!run && <option value="">Select a saved run</option>}
                  {runs.map((r) => (
                    <option key={r.id} value={r.id}>
                      {option(r)}
                    </option>
                  ))}
                </select>
                {run && (
                  <div className="sim-progress" aria-live="polite">
                    <RunState state={run.state} />
                    <span>
                      {run.calls} {run.calls === 1 ? 'call' : 'calls'}
                    </span>
                    <small>{run.settings.limit} maximum · Enforced</small>
                    {live && owner && (!activity.error || activity.stopping) && (
                      <button
                        className="ws-btn danger compact"
                        disabled={saving || activity.settling || (activity.stopping && !activity.error)}
                        onClick={(e) => {
                          if (e.detail <= 1) void activity.stop(live)
                        }}
                      >
                        <Square fill="currentColor" />
                        {activity.stopping ? (activity.error ? 'Retry stop' : 'Stopping…') : 'Stop run'}
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
            {run && <Recovery run={run} activity={activity} />}
            {!run || !attempt ? (
              <div className="sim-empty" role="status">
                <History size={26} aria-hidden />
                <h3>
                  {loading
                    ? 'Reading history…'
                    : historyError
                      ? 'History unavailable'
                      : selected
                        ? 'The source run is unavailable in this project.'
                        : 'No runs yet'}
                </h3>
                {!loading && !selected && !historyError && (
                  <p>
                    Questions sent to a model, rework and batch attempts will appear here. Pasted replies stay in
                    the conversation.
                  </p>
                )}
                {selected && !loading && runs.length > 0 && (
                  <button className="ws-btn" onClick={() => viewRun(runs[0].id)}>
                    Show latest run
                  </button>
                )}
              </div>
            ) : (
              <div className="sim-grid">
                <div className="sim-rail">
                  <button
                    className="ws-btn quiet sim-trigger"
                    aria-pressed={collection}
                    disabled={saving}
                    onClick={() => {
                      browse(!collection)
                      focusRun()
                    }}
                  >
                    {collection ? (
                      <>
                        <ArrowLeft /> Requests · {run.attempts.length}
                      </>
                    ) : (
                      <>
                        <ListOrdered /> All runs · {runs.length}
                      </>
                    )}
                  </button>
                  {collection ? (
                    <div className="sim-runs" role="group" aria-label="All runs, newest first">
                      {runs.map((r) => (
                        <button
                          type="button"
                          key={r.id}
                          ref={r === run ? selectedControl : undefined}
                          disabled={saving}
                          aria-pressed={r === run}
                          onClick={() => viewRun(r.id)}
                        >
                          <small title={r.started}>{displayTime(r.started)}</small>
                          <strong>{runName(r)}</strong>
                          <span data-state={r.state}>
                            <RunMark state={r.state} />
                            {r.state}
                          </span>
                          <span>Run {r.id.slice(0, 8)}</span>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="sim-entries" role="group" aria-label="Requests in dispatch order">
                      {run.attempts.map((a, i) => {
                        const time = openedAt(run, i)
                        return (
                          <button
                            type="button"
                            key={a.request.taskId ?? 'lead'}
                            ref={a === attempt ? selectedControl : undefined}
                            disabled={saving}
                            aria-pressed={a === attempt}
                            onClick={() => viewRun(run.id, a.request.taskId ?? undefined, false)}
                          >
                            <div className="sim-worker">
                              <span>{String(i + 1).padStart(2, '0')}</span>
                              <small>{a.model ? destination(a.model) : 'Awaiting assignment'}</small>
                            </div>
                            <strong>{a.title}</strong>
                            <span data-state={a.state}>
                              <RunMark state={a.state} />
                              {a.state}
                            </span>
                            {time && (
                              <time dateTime={time} title={time}>
                                {displayTime(time)}
                              </time>
                            )}
                          </button>
                        )
                      })}
                    </div>
                  )}
                </div>
                <div
                  className="sim-output"
                  tabIndex={0}
                  role="region"
                  aria-label="Selected request and outcome"
                  ref={output}
                >
                  <div className="sim-stage">
                    <strong>{scopeOf(run)}</strong>
                    <time dateTime={run.started} title={run.started}>
                      {displayTime(run.started)}
                    </time>
                  </div>
                  {run.state === 'Awaiting approval' ? (
                    <details
                      className="sim-document sim-decision"
                      key={run.id + ':' + identity + ':plan'}
                      open={attempt === run.attempts[0]}
                    >
                      <summary>Review assignments · {run.attempts.length - 1}</summary>
                      <AssignmentReview
                        run={run}
                        overrides={assignments[run.id]}
                        change={(next) => choose((previous) => ({ ...previous, [run.id]: next }))}
                        saving={save}
                        started={activity.started}
                        disabled={pending || working || saving}
                      />
                    </details>
                  ) : (
                    canRetry && (
                      <details
                        className="sim-document sim-decision"
                        key={run.id + ':' + identity + ':retry'}
                        open={attempt === run.attempts[0]}
                      >
                        <summary>Choose unfinished tasks to retry · {retryable.length}</summary>
                        <Retry
                          run={run}
                          tasks={retryable}
                          chosen={chosen}
                          change={setChosen}
                          disabled={pending || saving}
                          review={review}
                        />
                      </details>
                    )
                  )}
                  <div className="sim-record ws-disclosure" key={run.id + ':' + identity}>
                    <RunRecord
                      run={run}
                      attempt={attempt}
                      project={project}
                      pending={pending}
                      runs={runs}
                      disabled={saving || pending || working}
                      view={viewRun}
                      review={review}
                      promote={promote}
                      go={go}
                      open={follow}
                    />
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  )
}
