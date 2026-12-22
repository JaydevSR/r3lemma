import { RichText } from './RichText'
import {
  ArrowUpRight,
  Check,
  CircleAlert,
  CircleDashed,
  Clock3,
  Pause,
  ShieldQuestionMark,
  Square,
  X,
} from 'lucide-react'
import type { Project } from './model'
import type { Simulation, WorkScope } from './platform/desktop'
import { displayTime } from './displayTime'
import { destination, isSimulated } from './model-picker/choices'
import { ResultEvidence } from './ResultEvidence'
import { TokenLine, Usage } from './Usage'

export type Attempt = Simulation['attempts'][number]
export function RunMark({ state }: { state: string }) {
  const Icon =
    state === 'Completed'
      ? Check
      : state === 'Stopped'
        ? Square
        : state === 'Interrupted'
          ? Pause
          : state === 'Failed'
            ? CircleAlert
            : state === 'Rejected'
              ? X
              : state === 'Needs review' || state === 'Awaiting approval'
                ? ShieldQuestionMark
                : state === 'Working'
                  ? Clock3
                  : CircleDashed
  return <Icon size={15} aria-hidden />
}

export function runName(r: Simulation) {
  const first = r.attempts[0]
  if (r.delegatedFrom) return 'Review · ' + destination(r.settings.model)
  if (r.chat) return 'Conversation · ' + first.title
  if (first.request.role === 'rework') return 'Rework · ' + first.title
  const n = r.attempts.filter((a) => a.request.role === 'worker').length
  return 'Batch · ' + n + (n === 1 ? ' task' : ' tasks')
}
export function openedAt(run: Simulation, index: number) {
  return index === 0 ? run.started : run.attempts[index]?.launchedAt
}
export function attemptRole(run: Simulation, a: Attempt) {
  if (run.delegatedFrom) return 'Independent review'
  return {
    worker: 'Worker',
    orchestrator: 'Orchestrator',
    rework: 'Rework',
    conversation: 'Conversation',
    context: 'Context',
  }[a.request.role]
}

export function RunRecord({
  run,
  attempt,
  runs,
  project,
  disabled,
  pending,
  view,
  review,
  open,
  go,
  promote,
}: {
  run: Simulation
  attempt: Attempt
  runs: Simulation[]
  project: Project
  disabled: boolean
  pending: boolean
  view: (id: string, task?: string) => void
  review: (scope: WorkScope) => void
  open: (id: string) => void
  go: (id: string, run: string) => void
  promote: (reviewedChanges: string | null) => Promise<void>
}) {
  const { request } = attempt
  const { itemId, taskId } = request
  const parent = run.delegatedFrom
  const original = parent && runs.find((r) => r.id === parent.runId)
  const reviews =
    taskId && !parent
      ? runs.filter((r) => r.delegatedFrom?.runId === run.id && r.delegatedFrom.taskId === taskId)
      : []
  const attempts =
    run.chat && taskId
      ? runs.filter((r) => r.chat && r.id !== run.id && r.attempts[0].request.taskId === taskId)
      : []
  const index = run.attempts.indexOf(attempt)
  const timestamp = openedAt(run, index)
  const planned = index >= run.calls
  const available = itemId && project.items.some((item) => item.id === itemId)
  const titleOf = (id: string) => project.items.find((i) => i.id === id)?.title ?? id
  const complete = attempt.state === 'Completed' && typeof attempt.response === 'string'
  const isWork = request.role === 'worker' || request.role === 'conversation'
  const batch = request.role === 'orchestrator' || (!parent && request.role === 'worker')
  return (
    <>
      <div className="sim-title">
        <div>
          <small>
            {attemptRole(run, attempt)} · {planned ? 'Request' : 'Attempt'} {index + 1} of {run.attempts.length}
          </small>
          <h3 tabIndex={-1}>
            <RichText compact>{attempt.title}</RichText>
          </h3>
        </div>
        {available ? (
          <button className="ws-btn quiet compact" onClick={() => open(itemId)}>
            View item <ArrowUpRight />
          </button>
        ) : itemId ? (
          <small>Item unavailable</small>
        ) : null}
      </div>
      <div className="sim-facts">
        <span>
          {[attempt.model ? destination(attempt.model) : 'Awaiting assignment', attempt.depth]
            .filter(Boolean)
            .join(' · ')}
        </span>
        <small>
          {planned ? (
            (attempt.state === 'Waiting' ? 'Queued · ' : '') + 'This call has not started.'
          ) : timestamp ? (
            <time dateTime={timestamp} title={timestamp}>
              Launched {displayTime(timestamp)}
            </time>
          ) : (
            'Launch time unknown'
          )}
          {taskId && run.settings.localOnly.includes(taskId) && ' · Local only'}
        </small>
      </div>
      {attempt.note && (
        <p className="sim-note" data-state={attempt.state}>
          {attempt.note}
        </p>
      )}
      {typeof attempt.response === 'string' && (
        <div className="sim-answer">
          <strong>{parent ? 'Review' : request.role === 'worker' ? 'Worker result' : 'Saved reply'}</strong>
          <div className="sim-result">
            <RichText>{attempt.response}</RichText>
          </div>
        </div>
      )}
      {attempt.response != null && request.role === 'rework' && (
        <details className="sim-document" open={attempt.state === 'Needs review'}>
          <summary>
            {attempt.state === 'Needs review'
              ? 'Unapplied suggestion'
              : isSimulated(attempt.model)
                ? 'Simulated reply'
                : 'Provider reply'}
          </summary>
          <pre tabIndex={0} role="region" aria-label="Rework result">
            {JSON.stringify(attempt.response, null, 2)}
          </pre>
        </details>
      )}
      {request.role === 'orchestrator' && attempt.response != null && (
        <details className="sim-document">
          <summary>Returned schedule</summary>
          <pre tabIndex={0} role="region" aria-label="Returned schedule">
            {JSON.stringify(attempt.response, null, 2)}
          </pre>
        </details>
      )}
      {(parent || run.chat || (!parent && isWork && taskId && complete)) && (
        <div className="sim-result-actions">
          {parent && original?.chat && (
            <button className="ws-btn" onClick={() => go(parent.taskId, parent.runId)}>
              Return to answer
            </button>
          )}
          {run.chat && taskId && (
            <button className="ws-btn" onClick={() => go(taskId, run.id)}>
              Open conversation
            </button>
          )}
          {parent && (
            <button className="ws-btn" onClick={() => view(parent.runId, parent.taskId)}>
              View original result <ArrowUpRight />
            </button>
          )}
          {!parent && isWork && taskId && complete && (
            <>
              <button
                className="ws-btn"
                disabled={disabled}
                onClick={() => review({ kind: 'delegate', runId: run.id, taskId })}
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
                revision={project.updated + ':' + pending}
                projectId={project.id}
                runId={run.id}
                taskId={taskId}
                findingId={attempt.findingId ?? undefined}
                open={open}
                disabled={disabled}
                promote={attempt.findingId ? undefined : promote}
              />
              {reviews.map((child) => (
                <button
                  key={child.id}
                  className="ws-btn"
                  onClick={() => view(child.id)}
                  title={displayTime(child.started)}
                >
                  View review
                  {reviews.length > 1
                    ? ' · ' + destination(child.settings.model) + ' · ' + child.id.slice(0, 8)
                    : ''}
                </button>
              ))}
              <small className="sim-delegate-help">Delegation opens a new request for your approval.</small>
            </>
          )}
        </div>
      )}
      {attempts.length > 0 && (
        <details className="sim-document">
          <summary>Other attempts at this question · {attempts.length}</summary>
          {attempts.map((other) => (
            <button key={other.id} className="ws-btn quiet" onClick={() => view(other.id, taskId ?? undefined)}>
              {displayTime(other.started)} · {destination(other.attempts[0].model)} · {other.state}
            </button>
          ))}
        </details>
      )}
      {!planned && <TokenLine attempt={attempt} />}
      <label className="ws-field sim-request">
        <span>
          {planned
            ? 'Prepared request'
            : request.role === 'rework'
              ? 'Recorded request · Rework instructions'
              : 'Recorded request'}
          <small>{new TextEncoder().encode(request.text).length.toLocaleString()} bytes · UTF-8</small>
        </span>
        <textarea
          className="ws-input"
          aria-label={planned ? 'Prepared request' : 'Recorded request'}
          rows={6}
          readOnly
          value={request.text}
        />
      </label>
      {!!request.sources.length && (
        <details className="sim-document">
          <summary>Input revisions · {request.sources.length}</summary>
          {request.sources.map((s, i) => (
            <div className="sim-source" key={i}>
              <strong>{titleOf(s.id)}</strong> <code>{s.revision}</code>
            </div>
          ))}
        </details>
      )}
      {batch && (run.settings.preferences || run.settings.instructions) && (
        <details className="sim-document">
          <summary>Planning instructions and preferences</summary>
          <small>
            {run.settings.mode === 'Manual'
              ? 'Local notes. No orchestrator was called.'
              : 'These were advisory. Only the launch limit was enforced.'}
          </small>
          {run.settings.instructions && <p>{run.settings.instructions}</p>}
          {run.settings.preferences && <p>{run.settings.preferences}</p>}
        </details>
      )}
      <Usage run={run} />
      <small className="sim-id">
        Run {run.id} · {run.skill}
      </small>
    </>
  )
}
