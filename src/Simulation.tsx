import { useEffect, useState } from 'react'
import { ArrowUpRight, Check, History, Plus, X } from 'lucide-react'
import { Usage } from './Usage'
import { ProjectUsage } from './ProjectUsage'
import { initialUsage } from './usageReport'
import { AssignmentReview } from './Assignments'
import { ResultEvidence } from './ResultEvidence'
import { Modal } from './Dialogs'
import {
  desktop,
  type Progress,
  type ProviderStatus,
  type RunSettings,
  type Simulation,
  type WorkScope,
} from './platform/desktop'
import { ProviderChoice, destination, isSimulated } from './ProviderChoice'
import type { Project } from './model'
import './simulation.css'

const scenarios = {
  normal: 'Normal reply',
  delayed: 'Delayed reply (8 seconds)',
  failure: 'Second worker fails',
  partial: 'Partial revision',
  noop: 'No changes',
  malformed: 'Malformed reply',
  missing: 'Missing assignment',
  duplicate: 'Duplicate assignment',
  extra: 'Extra assignment',
  wrongDepth: 'Wrong depth',
  unapproved: 'Unapproved worker',
}

export function simulatedRun(settings: RunSettings) {
  return (settings.mode === 'Manual' || isSimulated(settings.model)) && settings.workers.every(isSimulated)
}

export function Destinations({
  settings,
  batch,
  delegate,
}: {
  settings: RunSettings
  batch: boolean
  delegate: boolean
}) {
  const manual = batch && settings.mode === 'Manual'
  const choices = manual ? settings.workers : [settings.model, ...settings.workers]
  const local = choices.some((m) => m.startsWith('local:'))
  const remote = choices.some((m) => m.startsWith('codex:') || m.startsWith('claude:'))
  return (
    <div className="provider-destinations">
      <div>
        <strong>{manual ? 'Manual' : batch ? 'Orchestrator' : delegate ? 'Reviewer' : 'Rework'}</strong>
        <span>{manual ? 'No planner' : destination(settings.model)}</span>
      </div>
      {batch && (
        <div>
          <strong>Eligible workers</strong>
          <span>{settings.workers.map(destination).join(', ') || 'None selected'}</span>
        </div>
      )}
      <small>
        Reviewed text only. No tools or file access.{' '}
        {batch && 'Task pins and local-only restrictions apply. '}
        {batch
          ? 'Up to ' + settings.limit + (manual ? ' worker launches.' : ' launches including planning.')
          : 'One launch.'}
        {remote && ' Hosted CLIs can make multiple requests and consume credits. Model access is unverified.'}
        {local &&
          ' Choose a trusted local server with structured output. The app sends local requests only to the loopback address shown.'}
      </small>
    </div>
  )
}

export function RunOptions({
  settings: s,
  providers,
  batch,
  delegate,
  needed,
  change,
}: {
  settings: RunSettings
  providers: ProviderStatus[] | undefined
  batch: boolean
  delegate: boolean
  needed: number
  change: (value: RunSettings) => void
}) {
  const update = (patch: Partial<RunSettings>) => {
    const next = { ...s, ...patch }
    if (patch.model !== undefined) next.inheritModel = false
    if (patch.workers) next.inheritWorkers = false
    if (!simulatedRun(next)) next.scenario = 'normal'
    change(next)
  }
  const simulated = simulatedRun(s)
  const lead = (
    <ProviderChoice
      label={batch ? 'Orchestrator' : delegate ? 'Reviewer' : 'Rework'}
      value={s.model}
      onChange={(model) => update({ model })}
      simulated={
        batch
          ? ['Sim Planner', 'Sim Coordinator']
          : delegate
            ? ['Sim Reviewer', 'Sim Analyst']
            : ['Sim Editor']
      }
      providers={providers}
    />
  )
  const modes = batch
    ? (['normal', 'delayed', 'failure', 'missing', 'duplicate', 'extra', 'wrongDepth', 'unapproved'] as const)
    : delegate
      ? (['normal', 'delayed'] as const)
      : (['normal', 'partial', 'noop', 'malformed', 'delayed'] as const)
  const picker = simulated && (
    <select
      className="sim-scenario"
      aria-label="Simulated response"
      value={s.scenario}
      onChange={(e) => update({ scenario: e.target.value })}
    >
      {modes.map((m) => (
        <option key={m} value={m}>
          {scenarios[m]}
        </option>
      ))}
    </select>
  )
  if (!batch)
    return (
      <div className="sim-settings">
        <div className="sim-editor">
          <span>{delegate ? 'Reviewer' : 'Rework model'}</span>
          {lead}
          {picker}
        </div>
        {delegate && (
          <label className="ws-field">
            Review instructions
            <textarea
              maxLength={4000}
              value={s.instructions}
              rows={2}
              placeholder="Find a counterexample. Which assumption does this answer rely on?"
              onChange={(e) => update({ instructions: e.target.value })}
            />
          </label>
        )}
      </div>
    )
  const workers = s.workers
    .map((value, index) => ({ value, index }))
    .filter(({ value }) => !isSimulated(value))
  return (
    <details className="sim-options">
      <summary>
        Models{' '}
        <small>
          {' '}
          · {s.workers.length} {s.workers.length === 1 ? 'worker' : 'workers'} · {needed} calls
        </small>
      </summary>
      <div className="sim-settings">
        <div className="sim-editor">
          {s.mode !== 'Manual' && (
            <>
              <span>Orchestrator</span>
              {lead}
            </>
          )}
          {picker}
          <label className="sim-limit">
            Call limit
            <input
              aria-label="Call limit (enforced)"
              type="number"
              min={needed}
              max={50}
              value={s.limit || ''}
              onChange={(e) => update({ limit: Math.max(0, Math.floor(Number(e.target.value))) })}
            />
          </label>
        </div>
        <div className="provider-workers">
          <div className="sim-workers">
            <span>Workers</span>
            {['Sim Analyst', 'Sim Reviewer'].map((name) => (
              <label key={name} className="ws-choice">
                <input
                  type="checkbox"
                  checked={s.workers.includes(name)}
                  onChange={(e) =>
                    update({
                      workers: e.target.checked ? [...s.workers, name] : s.workers.filter((w) => w !== name),
                    })
                  }
                />
                {name}
              </label>
            ))}
            <button
              type="button"
              className="ws-btn"
              disabled={!providers || s.workers.length >= 49}
              onClick={() => {
                const port = providers?.find((p) => p.provider === 'local')?.port ?? 11434
                update({ workers: [...s.workers, 'local:' + port + ':'] })
              }}
            >
              <Plus /> Add worker
            </button>
          </div>
          {workers.map(({ value, index }, row) => (
            <div className="provider-worker" key={row}>
              <ProviderChoice
                label={'Worker ' + (row + 1)}
                value={value}
                onChange={(choice) =>
                  update({ workers: s.workers.map((w, i) => (i === index ? choice : w)) })
                }
                providers={providers}
              />
              <button
                type="button"
                className="ws-icon"
                aria-label={'Remove worker ' + (row + 1)}
                title={'Remove worker ' + (row + 1)}
                onClick={() => update({ workers: s.workers.filter((_, i) => i !== index) })}
              >
                <X />
              </button>
            </div>
          ))}
        </div>
        <details className="sim-extra">
          <summary>Instructions and preferences</summary>
          <div>
            <label className="ws-field">
              Model, spending and quota preferences (advisory)
              <textarea
                maxLength={4000}
                value={s.preferences}
                rows={2}
                onChange={(e) => update({ preferences: e.target.value })}
              />
            </label>
            <label className="ws-field">
              Additional instructions for the orchestrator
              <textarea
                maxLength={4000}
                value={s.instructions}
                rows={2}
                onChange={(e) => update({ instructions: e.target.value })}
              />
            </label>
          </div>
        </details>
      </div>
    </details>
  )
}

export type Activity = {
  latest?: Simulation
  started: (run: Simulation) => void
  promoted: (result: Progress) => void
  error: string
  retry: () => void
  stop: (run: Simulation) => Promise<void>
  stopping: boolean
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
}: {
  pasted: number
  compare: () => void
  usage?: boolean
  project: Project
  activity: Activity
  go: (id: string) => void
  runId?: string
  taskId?: string
  pending: boolean
  review: (scope: WorkScope) => void
  open: (id: string, snapshot?: Project) => void
  close: () => void
}) {
  const [history, setHistory] = useState<Simulation[]>([])
  const [report, showReport] = useState(!!usage)
  const [filters, setFilters] = useState(initialUsage)
  const [position, setPosition] = useState<number>()
  const [historyError, setHistoryError] = useState('')
  const [selected, select] = useState(runId)
  const [task, choose] = useState(taskId)
  const [error, fail] = useState('')
  const [saving, save] = useState(false)
  const [loading, load] = useState(true)
  const [chosen, setChosen] = useState<string[]>([])
  const latest = activity.latest?.projectId === project.id ? activity.latest : undefined
  useEffect(() => {
    let active = true
    desktop
      .history(project.id)
      .then(
        (result) => {
          if (active) {
            setHistory(result)
            setHistoryError('')
          }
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
  }, [project.id, latest])
  const runs = latest ? [latest, ...history.filter((r) => r.id !== latest.id)] : history
  const run = selected ? runs.find((r) => r.id === selected) : runs[0]
  const attempt =
    position != null
      ? run?.attempts[position]
      : (run?.attempts.find((a) => (a.request.taskId ?? undefined) === task) ?? run?.attempts[0])
  const working = activity.latest?.state === 'Working'
  function viewRun(id: string, taskId?: string) {
    setPosition(undefined)
    select(id)
    choose(taskId)
    setChosen([])
  }
  const parent = run?.delegatedFrom
  const reviews =
    run && attempt?.request.taskId && !parent
      ? runs.filter(
          (r) => r.delegatedFrom?.runId === run.id && r.delegatedFrom.taskId === attempt.request.taskId,
        )
      : []
  const retryable =
    run?.attempts.filter(
      (a) =>
        !parent &&
        a.request.taskId &&
        ['Interrupted', 'Failed', 'Not started'].includes(a.state) &&
        project.items
          .find((i) => i.id === a.request.itemId)
          ?.tasks.some((t) => t.id === a.request.taskId && t.selected && !t.done),
    ) ?? []
  const titleOf = (id: string) => project.items.find((i) => i.id === id)?.title ?? id
  async function promote(reviewedChanges: string | null) {
    if (!run || !attempt?.request.taskId || saving || pending || working) return
    fail('')
    save(true)
    try {
      const result = await desktop.promote(project.id, run.id, attempt.request.taskId, reviewedChanges)
      setHistory((previous) => previous.map((r) => (r.id === run.id ? result.run : r)))
      activity.promoted(result)
      const finding = result.run.attempts.find((a) => a.request.taskId === attempt.request.taskId)?.findingId
      if (finding) open(finding, result.project.document)
    } finally {
      save(false)
    }
  }
  return (
    <Modal title={report ? 'Project usage' : 'Run history'} close={saving ? undefined : close}>
      <div className="dialog-stack sim-history" data-busy={saving}>
        <div className="ws-row">
          <button type="button" className="ws-btn" disabled={saving} onClick={() => showReport(!report)}>
            {report ? 'Run history' : 'Project usage'}
          </button>
          {!report && (
            <button className="ws-btn" disabled={saving} onClick={compare}>
              Compare saved answers
            </button>
          )}
        </div>
        {historyError && <p role="alert">{historyError}</p>}
        {report ? (
          loading ? (
            <p>Reading history…</p>
          ) : (
            !historyError && (
              <ProjectUsage
                project={project.id}
                runs={runs}
                pasted={pasted}
                filters={filters}
                setFilters={setFilters}
                open={(id, index) => {
                  viewRun(id)
                  setPosition(index)
                  showReport(false)
                }}
              />
            )
          )
        ) : (
          <>
            {error && <p role="alert">{error}</p>}
            {activity.error && run?.id === latest?.id && (
              <div role="alert">
                {activity.error}
                {!activity.stopping && (
                  <button className="ws-btn" onClick={activity.retry}>
                    Retry saving reply
                  </button>
                )}
              </div>
            )}
            {!!runs.length && (
              <label className="ws-field">
                {run && simulatedRun(run.settings) ? 'Simulation' : 'Run'}
                <select value={run?.id ?? ''} onChange={(e) => viewRun(e.target.value)}>
                  {!run && <option value="">Select a saved run</option>}
                  {runs.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.delegatedFrom
                        ? 'Review · ' + destination(r.settings.model)
                        : r.chat
                          ? 'Conversation · ' + r.attempts[0].title
                          : r.attempts[0].request.role === 'rework'
                            ? 'Rework · ' + r.attempts[0].title
                            : 'Batch · ' +
                              r.attempts.filter((a) => a.request.role === 'worker').length +
                              ' tasks'}{' '}
                      · {new Date(r.started).toLocaleString()} · {r.id.slice(0, 6)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {!run || !attempt ? (
              <p>
                {loading
                  ? 'Reading history…'
                  : selected
                    ? 'The source run is unavailable in this project.'
                    : 'No runs yet. Save a rework or batch preview to begin.'}
              </p>
            ) : (
              <>
                <div className="ws-row sim-progress" aria-live="polite">
                  <strong data-state={run.state}>{run.state}</strong>
                  <span>
                    {run.calls} {run.calls === 1 ? 'call' : 'calls'}
                  </span>
                  <small>
                    {run.settings.limit} maximum · {run.skill}
                  </small>
                  {run.state === 'Working' && run.id === latest?.id && (
                    <button
                      className="ws-btn"
                      disabled={saving}
                      onClick={async () => {
                        save(true)
                        try {
                          await activity.stop(run)
                        } finally {
                          save(false)
                        }
                      }}
                    >
                      {activity.stopping && activity.error ? 'Retry stop' : 'Stop run'}
                    </button>
                  )}
                </div>
                {run.state === 'Interrupted' && (
                  <p role="status">
                    A call may have finished before the app closed. Check its outcome before retrying. Nothing
                    resumed.
                  </p>
                )}
                <Usage run={run} />
                {run.state === 'Awaiting approval' && (
                  <AssignmentReview
                    key={run.id}
                    run={run}
                    started={activity.started}
                    disabled={pending || working || saving}
                  />
                )}
                {!!retryable.length && !working && (
                  <div className="sim-retry">
                    <strong>Choose unfinished tasks to retry</strong>
                    {retryable.map(({ request, title }) => {
                      const id = request.taskId!
                      return (
                        <label className="ws-choice" key={id}>
                          <input
                            type="checkbox"
                            aria-label={'Retry ' + title}
                            checked={chosen.includes(id)}
                            onChange={(e) =>
                              setChosen(e.target.checked ? [...chosen, id] : chosen.filter((t) => t !== id))
                            }
                          />
                          {title}
                        </label>
                      )
                    })}
                    <button
                      className="ws-btn"
                      disabled={pending || saving || !chosen.length}
                      onClick={() => review({ kind: 'retry', runId: run.id, taskIds: chosen })}
                    >
                      Review retry
                    </button>
                  </div>
                )}
                <div className="sim-grid">
                  <div className="sim-entries">
                    {run.attempts.map((a) => (
                      <button
                        key={a.request.taskId ?? 'lead'}
                        aria-pressed={a === attempt}
                        onClick={() => viewRun(run.id, a.request.taskId ?? undefined)}
                      >
                        <small>{a.model ? destination(a.model) : 'Awaiting assignment'}</small>
                        <strong>{a.title}</strong>
                        <span data-state={a.state}>{a.state}</span>
                      </button>
                    ))}
                  </div>
                  <div
                    className="dialog-stack sim-output"
                    key={run.id + ':' + (attempt.request.taskId ?? '')}
                  >
                    <div className="ws-row">
                      <strong>{attempt.title}</strong>
                      {attempt.request.itemId && (
                        <button className="ws-btn" onClick={() => open(attempt.request.itemId!)}>
                          View item <ArrowUpRight />
                        </button>
                      )}
                    </div>
                    <small>
                      {[attempt.model && destination(attempt.model), attempt.depth]
                        .filter(Boolean)
                        .join(' · ')}
                    </small>
                    {attempt.note && <p className="sim-note">{attempt.note}</p>}
                    {typeof attempt.response === 'string' && (
                      <div className="sim-result">{attempt.response}</div>
                    )}
                    {attempt.response != null && attempt.request.role === 'rework' && (
                      <details open={attempt.state === 'Needs review'}>
                        <summary>
                          {attempt.state === 'Needs review'
                            ? 'Unapplied suggestion'
                            : isSimulated(attempt.model)
                              ? 'Simulated reply'
                              : 'Provider reply'}
                        </summary>
                        <pre>{JSON.stringify(attempt.response, null, 2)}</pre>
                      </details>
                    )}
                    {parent && runs.some((r) => r.id === parent.runId && r.chat) && (
                      <button className="ws-btn" onClick={() => go(parent.taskId)}>
                        Return to answer
                      </button>
                    )}
                    {run.chat && attempt.request.taskId && (
                      <button className="ws-btn" onClick={() => go(attempt.request.taskId!)}>
                        Open conversation
                      </button>
                    )}
                    {parent && (
                      <button className="ws-btn" onClick={() => viewRun(parent.runId, parent.taskId)}>
                        View original result <ArrowUpRight />
                      </button>
                    )}
                    {!parent &&
                      (attempt.request.role === 'worker' || attempt.request.role === 'conversation') &&
                      attempt.request.taskId &&
                      attempt.state === 'Completed' &&
                      typeof attempt.response === 'string' && (
                        <div className="sim-result-actions">
                          <button
                            className="ws-btn"
                            disabled={saving || pending || working}
                            onClick={() =>
                              review({ kind: 'delegate', runId: run.id, taskId: attempt.request.taskId! })
                            }
                          >
                            <ArrowUpRight /> Delegate review
                          </button>
                          {attempt.findingId && (
                            <button className="ws-btn" onClick={() => open(attempt.findingId!)}>
                              <Check /> Open linked finding
                            </button>
                          )}
                          <ResultEvidence
                            conversation={!!run.chat}
                            key={project.updated + ':' + pending}
                            projectId={project.id}
                            runId={run.id}
                            taskId={attempt.request.taskId}
                            findingId={attempt.findingId ?? undefined}
                            open={open}
                            disabled={saving || pending || working}
                            promote={attempt.findingId ? undefined : promote}
                          />
                          {reviews.map((child) => (
                            <button
                              key={child.id}
                              className="ws-btn"
                              onClick={() => viewRun(child.id)}
                              aria-label={reviews.length === 1 ? 'View review' : undefined}
                              title={new Date(child.started).toLocaleString()}
                            >
                              View review · {destination(child.settings.model)} · {child.state}
                            </button>
                          ))}
                        </div>
                      )}
                    <label className="ws-field">
                      Recorded request
                      {attempt.state === 'Not started' || attempt.state === 'Waiting' ? (
                        <small>This call has not started.</small>
                      ) : (
                        <textarea
                          aria-label="Recorded request"
                          rows={6}
                          readOnly
                          value={attempt.request.text}
                        />
                      )}
                    </label>
                    {!!attempt.request.sources.length && (
                      <details>
                        <summary>Input revisions · {attempt.request.sources.length}</summary>
                        {attempt.request.sources.map((s, i) => (
                          <div className="sim-source" key={i}>
                            <b>{titleOf(s.id)}</b> <code>{s.revision}</code>
                          </div>
                        ))}
                      </details>
                    )}
                    {attempt.request.role === 'orchestrator' && attempt.response != null && (
                      <details>
                        <summary>Returned schedule</summary>
                        <pre>{JSON.stringify(attempt.response, null, 2)}</pre>
                      </details>
                    )}
                  </div>
                </div>
              </>
            )}
          </>
        )}
      </div>
    </Modal>
  )
}

export function HistoryButton({
  latest,
  alert,
  open,
}: {
  latest?: Simulation
  alert?: string
  open: () => void
}) {
  return (
    <button
      className="ws-btn sim-history-btn"
      aria-label="Run history"
      title={alert || 'Run history'}
      data-alert={!!alert}
      onClick={open}
    >
      <History />
      <span>{alert || (latest?.state === 'Working' ? 'Running · ' + latest.calls : 'Runs')}</span>
    </button>
  )
}
