import { RichText } from '../RichText'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { LoaderCircle, Pause, Square } from 'lucide-react'
import { Modal } from '../Dialogs'
import { choiceError, destination, isSimulated, ProviderChoice, useProviders } from '../ProviderChoice'
import { Usage } from '../Usage'
import { desktop, type Project, type Simulation } from '../platform/desktop'
import { CompareAnswers } from './CompareAnswers'
import { OmissionNote } from './OmissionNote'
import { releasePassages } from './pdfPassages'
import { requestSummary } from './Request'
import type { ComparisonDraft, ComparisonPreview, Session } from './types'

type Stage =
  | { kind: 'choose' }
  | { kind: 'review'; ticket: ComparisonPreview; first?: Simulation }
  | { kind: 'sent'; run: Simulation; first?: Simulation }

function label(model: string) {
  return isSimulated(model) ? 'Simulation only · No provider call' : destination(model)
}

function comparisonCost(first: string, second: string) {
  if (isSimulated(first)) {
    if (!second) return 'Only a real second call may be billed.'
    return isSimulated(second) ? 'Both answers are simulated locally.' : 'Only the second call may be billed.'
  }
  return isSimulated(second) ? 'Only the first call may be billed.' : 'Up to two calls may be billed.'
}

function secondCost(model: string) {
  return isSimulated(model) ? 'The second answer is simulated locally.' : 'A second call may be billed.'
}

function Inputs({
  ticket,
  second,
  draft,
  project,
}: {
  ticket: ComparisonPreview
  second: boolean
  draft: ComparisonDraft
  project?: Project
}) {
  const { preview } = ticket
  const { materials, history, guidance, omissions } = preview.record
  const exchanges = new Map(project?.journal.turns.map((t) => [t.id, t.question]))
  const excerpts = new Map(draft.request.input.excerpts.map((e) => [e.id, e.title]))
  return (
    <div className="dialog-stack reviewed-pair">
      <strong>{second ? 'Review the second request' : 'Review the first request'}</strong>
      <div className="comparison-question" tabIndex={0}>
        <RichText>{draft.request.input.question}</RichText>
      </div>
      <small>
        {requestSummary(preview.record)} · {new TextEncoder().encode(preview.text).length.toLocaleString()} of{' '}
        {preview.limit.toLocaleString()} bytes
      </small>
      {(materials.length > 0 || history.length > 0 || guidance.length > 0) && (
        <details>
          <summary>Included sources, guidance and history</summary>
          {materials.map((m) => (
            <p key={m.id}>
              {m.title}
              {m.locator && ' · ' + m.locator}
              {m.revision && ' · revision ' + m.revision}
            </p>
          ))}
          {guidance.map((text, index) => (
            <p key={index}>Guidance · {text}</p>
          ))}
          {history.map((id) => (
            <p key={id}>Exchange · {exchanges.get(id)?.slice(0, 120) ?? id}</p>
          ))}
        </details>
      )}
      {!!omissions?.length && (
        <details>
          <summary>Omitted material · {omissions.length}</summary>
          {omissions.map((row) => (
            <div key={row.kind + row.id}>
              {row.kind === 'exchange' ? 'Exchange' : row.kind === 'earlierSource' ? 'Earlier source' : 'Excerpt'} ·{' '}
              {row.title ?? (row.kind === 'exchange' ? exchanges : excerpts).get(row.id)?.slice(0, 120) ?? row.id.slice(0, 8)}{' '}
              <OmissionNote row={row} recorded />
            </div>
          ))}
        </details>
      )}
      <pre className="ws-quote" tabIndex={0} role="region" aria-label="Exact request">
        {preview.text}
      </pre>
      <small>
        {second
          ? 'The first reply and its suggestions are excluded. This request uses the same reviewed text. ' +
            secondCost(ticket.secondModel)
          : 'Only the first request will start. Review the second separately after the first answer is saved.'}
      </small>
    </div>
  )
}

export function FreshComparison({
  draft,
  project,
  session,
  close,
  paused,
  pause,
}: {
  paused: boolean
  pause: (value: { project: string; first: string }) => void
  draft: ComparisonDraft
  project?: Project
  session: Session
  close: () => void
}) {
  const { activity } = session
  const providers = useProviders()
  const [model, choose] = useState('')
  const [stage, change] = useState<Stage>({ kind: 'choose' })
  const [busy, wait] = useState(false)
  const [problem, warn] = useState('')
  const [skipped, skip] = useState(false)
  const submitting = useRef(false)
  const owned = useRef<{ id?: string; passages?: boolean }>({})
  const focus = useRef<HTMLDivElement>(null)
  const ticket = stage.kind === 'review' ? stage.ticket : undefined
  const sent = stage.kind === 'sent' ? stage.run : undefined
  const current = sent && activity.latest?.id === sent.id ? activity.latest : sent
  const first = stage.kind !== 'choose' && stage.first ? stage.first : current
  const second = current && first?.id !== current.id ? current : undefined
  const working = current?.state === 'Working'
  const finished = first && !working && (second || skipped || problem || first.state !== 'Completed')
  const invalid = stage.kind === 'choose' && model && choiceError(model, providers)

  // Cleanup only owns PDF grants after the first question was committed.
  // Cancelling before launch returns the intact draft to the composer.
  function release() {
    const { id, passages } = owned.current
    owned.current = {}
    if (id) void desktop.cancelComparison(id).catch(() => {})
    if (passages) releasePassages(draft.request.pdfs)
  }
  useEffect(() => release, [draft])
  useLayoutEffect(() => {
    if (paused) return
    const node = focus.current
    if (node) {
      node.scrollTop = 0
      node.focus({ preventScroll: true })
    }
  }, [stage, working, problem, paused])

  async function commit(operation: () => Promise<void>) {
    if (submitting.current) return
    submitting.current = true
    wait(true)
    session.lock(true)
    try {
      await operation()
    } catch (reason) {
      release()
      if (!first) draft.refresh()
      warn(String(reason))
    } finally {
      submitting.current = false
      session.lock(false)
      wait(false)
    }
  }

  function review() {
    void commit(async () => {
      const id = owned.current.id
      if (first && !id) throw new Error('This review has expired.')
      const preview =
        first && id
          ? await desktop.reviewSecond(id)
          : await desktop.prepareComparison(draft.request, draft.digest, model)
      owned.current.id = preview.comparisonId
      change({ kind: 'review', ticket: preview, first })
    })
  }
  function approve() {
    if (!ticket) return
    void commit(async () => {
      const { project: saved, run } = await desktop.approveComparison(ticket)
      if (!first) {
        owned.current.passages = true
        draft.saved(saved)
      } else {
        release()
        session.display(saved)
      }
      activity.started(run)
      change({ kind: 'sent', run, first })
    })
  }
  function dismiss() {
    if (submitting.current) return
    release()
    close()
  }
  // A paused review holds the in-memory plan while its original grant lasts.
  // Resume always starts before review, including when a preview was open.
  function pauseReview() {
    if (!first || working || finished || first.state !== 'Completed') return
    void commit(async () => {
      if (ticket) await desktop.withdrawSecond(ticket)
      change({ kind: 'sent', run: first })
      pause({ project: first.projectId, first: first.id })
    })
  }
  if (paused) return null
  if (finished && project) {
    return (
      <CompareAnswers
        project={project}
        runs={second ? [first, second] : [first]}
        firstRun={first.id}
        problem={problem}
        close={dismiss}
      />
    )
  }

  return (
    <Modal title="Compare new answers" close={busy ? undefined : first && !working ? pauseReview : dismiss}>
      <div className="dialog-stack material-box fresh-comparison" data-busy={busy}>
        <div className="dialog-stack material-scroll" ref={focus} tabIndex={-1}>
          <div role="status">
            {working ? (
              <strong>
                <LoaderCircle className="spin" size={14} /> Waiting for the {second ? 'second' : 'first'} answer…
              </strong>
            ) : first ? (
              <strong>First answer saved. The second call needs its own approval.</strong>
            ) : (
              <p>
                {comparisonCost(draft.request.model, model)} Approve each separately. Both destinations receive the
                same reviewed inputs. Challenge shares the original reply for critique.
              </p>
            )}
          </div>
          <div className="comparison-destinations">
            <div data-current={!first || (working && !second)}>
              <strong>A · First</strong>
              <span>{label(ticket?.firstModel ?? draft.request.model)}</span>
              <small>
                {first
                  ? first.state === 'Working' && activity.error
                    ? 'Saving paused'
                    : first.state
                  : ticket
                    ? 'Waiting for approval'
                    : 'Review required'}
              </small>
            </div>
            <div data-current={!!first && (!working || !!second)}>
              <strong>B · Second</strong>
              {stage.kind === 'choose' && !problem && (
                <ProviderChoice
                  value={model}
                  providers={providers}
                  label="Second answer"
                  simulated={['Sim Analyst']}
                  onChange={choose}
                />
              )}
              {model && stage.kind !== 'choose' && <span>{label(ticket?.secondModel ?? model)}</span>}
              <small>
                {second
                  ? activity.error
                    ? 'Saving paused'
                    : second.state
                  : first && ticket
                    ? 'Waiting for approval'
                    : 'Separate review required'}
              </small>
              {ticket && !first && <small>Request allowance · {ticket.secondLimit.toLocaleString()} bytes</small>}
            </div>
          </div>
          {problem ? (
            <p role="alert">{problem} Review the draft before starting another comparison.</p>
          ) : working ? (
            <>
              <p>Closing leaves this call running. Its reply will be saved here. No further calls will start.</p>
              {activity.error && (
                <div role="alert">
                  {activity.error}{' '}
                  {!activity.stopping && <p>Retry saving keeps this reply without making another call.</p>}
                </div>
              )}
            </>
          ) : ticket ? (
            <Inputs ticket={ticket} second={!!first} draft={draft} project={project} />
          ) : first ? (
            <>
              <p>
                You can finish here or review the original request for the second destination. {secondCost(model)}
              </p>
              {typeof first.attempts[0]?.response === 'string' && (
                <details>
                  <summary>Read first answer</summary>
                  <div className="ws-quote" tabIndex={0}>
                    <RichText>{first.attempts[0].response}</RichText>
                  </div>
                </details>
              )}
              <Usage run={first} />
            </>
          ) : (
            <>
              <div className="ws-quote" tabIndex={0}>
                <RichText>{draft.request.input.question}</RichText>
              </div>
              {invalid && <p role="alert">{invalid}</p>}
              {model && model === draft.request.model && (
                <small>You selected the same destination twice. Each request is a separate launch.</small>
              )}
            </>
          )}
          {first && !working && (
            <small>
              Pause to resume here before leaving this window. A new comparison or changed inputs will end this
              review.
            </small>
          )}
        </div>
        <div className="material-footer ws-actions">
          {working && current ? (
            <>
              <button className="ws-btn" onClick={dismiss}>
                Close and keep running
              </button>
              <button
                className="ws-btn"
                disabled={(activity.stopping && !activity.error) || (!!activity.error && !activity.stopping)}
                onClick={() => void activity.stop(current)}
              >
                <Square /> Stop
              </button>
              {activity.error && !activity.stopping && (
                <button className="ws-btn primary" onClick={activity.retry}>
                  Retry saving reply
                </button>
              )}
            </>
          ) : problem ? (
            <button className="ws-btn" onClick={dismiss}>
              Return to draft
            </button>
          ) : (
            <>
              <button
                className="ws-btn"
                disabled={busy}
                onClick={() => {
                  if (!first) return dismiss()
                  release()
                  skip(true)
                }}
              >
                {first ? 'Skip second call' : 'Cancel comparison'}
              </button>
              {first && (
                <button className="ws-btn quiet" disabled={busy} onClick={pauseReview}>
                  <Pause aria-hidden />
                  Pause comparison
                </button>
              )}
              {ticket ? (
                <button key={ticket.approval} className="ws-btn primary" disabled={busy} onClick={approve}>
                  {first ? 'Approve second call' : 'Approve first call'}
                </button>
              ) : (
                <button
                  key="review"
                  className="ws-btn primary"
                  disabled={busy || !model || !!invalid}
                  onClick={review}
                >
                  {first ? 'Review second request' : 'Review first request'}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </Modal>
  )
}
