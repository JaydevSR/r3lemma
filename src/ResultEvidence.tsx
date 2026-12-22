import { RichText } from './RichText'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowUpRight, GitBranch, TriangleAlert } from 'lucide-react'
import { desktop, type EvidenceReview } from './platform/desktop'
import './result-evidence.css'
import { EvidenceComparison } from './EvidenceComparison'
import { requestSource } from './recordComparison'

type Props = {
  conversation?: boolean
  revision: string | number
  projectId: string
  runId: string
  taskId: string
  findingId?: string
  disabled?: boolean
  open: (id: string) => void
  promote?: (reviewedChanges: string | null) => Promise<void>
}

// Both surfaces use the saved worker request. A finding's live links and
// editable context can diverge from that request after promotion.
export function ResultEvidence(props: Props) {
  return <Review key={JSON.stringify([props.projectId, props.runId, props.taskId, props.findingId])} {...props} />
}

function Review({ revision, projectId, runId, taskId, findingId, disabled, open, promote, conversation }: Props) {
  const [loaded, setReview] = useState<{ key: string; data: EvidenceReview }>()
  const [error, setError] = useState('')
  const [failed, fail] = useState('')
  const [retry, refresh] = useState(0)
  const [saving, save] = useState(false)
  const key = JSON.stringify([revision, retry])
  const review = loaded?.data
  // Keep the open comparison and its record mounted during a recheck, but
  // revoke the old approval synchronously, including a failed refresh.
  const current = loaded?.key === key
  const locked = !current || disabled || saving
  const checking = !current && !failed
  const details = useRef<HTMLDetailsElement>(null)
  const inspected = useRef<string | undefined>(undefined)
  const returning = useRef(false)
  const statusRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!current || !returning.current) return
    returning.current = false
    const sources = Array.from(details.current?.querySelectorAll<HTMLElement>('.reviewed-input') ?? [])
    const source = sources.find((el) => el.dataset.id === inspected.current) ?? sources[0]
    const anchor =
      (details.current?.open &&
        source &&
        (source.querySelector<HTMLElement>('.record-change, .difference-controls, .difference-count') ?? source)) ||
      statusRef.current
    if (anchor) {
      anchor.tabIndex = -1
      anchor.focus({ preventScroll: true })
      anchor.scrollIntoView({ block: 'center' })
    }
  }, [current])
  useEffect(() => {
    let active = true
    desktop.compareEvidence(projectId, runId, taskId, findingId).then(
      (result) => {
        if (active) {
          setReview({ key, data: result })
          fail('')
        }
      },
      (reason) => {
        if (active) fail(String(reason.message ?? reason))
      },
    )
    return () => {
      active = false
    }
  }, [projectId, runId, taskId, findingId, key])

  function recheck() {
    returning.current = true
    fail('')
    refresh((n) => n + 1)
  }

  async function keep() {
    if (!review || !promote || locked) return
    save(true)
    try {
      await promote(review.digest)
    } catch (reason) {
      // The write transaction may have observed a more recent edit.
      setError(reason instanceof Error ? reason.message : String(reason))
      recheck()
    } finally {
      save(false)
    }
  }

  const status = (
    <>
      {error && <div role="alert">{error}</div>}
      {checking && <small role="status">Checking recorded evidence…</small>}
      {failed && (
        <div role="alert">
          {failed}{' '}
          <button className="ws-btn" onClick={recheck}>
            Retry comparison
          </button>
        </div>
      )}
    </>
  )
  if (!review) return status
  if (!review.changes.length && !review.blocked) {
    return promote ? (
      <>
        {status}
        {retry > 0 && current && (
          <div ref={statusRef} role="status">
            No differences in the recorded inputs on this check.
          </div>
        )}
        <button className="ws-btn primary" disabled={locked} onClick={keep}>
          <GitBranch /> Promote to finding
        </button>
      </>
    ) : null
  }
  return (
    <section className="result-evidence" aria-label="Evidence since the run">
      {status}
      {review?.blocked && <strong>{review.blocked}</strong>}
      {!!review?.changes.length && (
        <>
          <strong>
            <TriangleAlert aria-hidden /> Evidence changed since this run
            <span className="ws-badge">
              {review.changes.length} {review.changes.length === 1 ? 'change' : 'changes'}
            </span>
          </strong>
          <ul>
            {review.changes.map((change, i) => (
              <li key={i}>
                {change.name}
                {change.current === null && ' · Removed'}
              </li>
            ))}
          </ul>
          {promote && !review.blocked && (
            <small>Compare the inputs to decide whether to promote the earlier answer.</small>
          )}
          <details ref={details}>
            <summary>Compare inputs</summary>
            <button
              type="button"
              className="ws-btn quiet compact"
              disabled={!!disabled || saving || checking}
              onClick={() => {
                setError('')
                recheck()
              }}
            >
              Check again
            </button>
            {review.inspection && (
              <>
                <strong>
                  {review.inspection.title} · {findingId ? 'Linked finding' : 'Saved answer'}
                </strong>
                <details>
                  <summary>Original answer and request</summary>
                  <small>Saved answer</small>
                  <div tabIndex={0} role="region" aria-label="Saved answer" className="evidence-text">
                    <RichText>{review.inspection.answer}</RichText>
                  </div>
                  <small>Original request</small>
                  <pre tabIndex={0} role="region" aria-label="Original request" className="evidence-text">
                    {review.inspection.request}
                  </pre>
                </details>
              </>
            )}
            {review.originalRequest && (
              <>
                <small>This run saved the full request without separate excerpts.</small>
                <div className="evidence-text">{review.originalRequest}</div>
              </>
            )}
            {review.changes.map((change, i) => {
              const input = review.inspection?.inputs?.[i]
              const before = requestSource(change.recorded, input?.excerptLines?.[0])
              const after = requestSource(change.current, input?.excerptLines?.[1])
              const recorded = input?.excerptLines
                ? 'Saved excerpt'
                : (input && review.inspection?.revisions[input.id]) || 'revision unavailable'
              return (
                <div
                  key={input?.id ?? i}
                  className="reviewed-input"
                  data-id={input?.id}
                  onFocusCapture={() => {
                    inspected.current = input?.id
                  }}
                >
                  <EvidenceComparison
                    records={before && after ? { before, after } : undefined}
                    fullBelow
                    name={'Source · ' + change.name}
                    before={change.recorded}
                    after={change.current}
                    partial={change.recorded === null || !!review.originalRequest}
                    oldLabel={'Recorded · ' + recorded}
                    newLabel={'Current · ' + (change.currentRevision || 'revision unavailable')}
                  />
                  <div className="evidence-comparison">
                    {change.recorded && (
                      <div>
                        <small>{conversation ? 'Sent to model' : 'Sent to worker'}</small>
                        <div
                          tabIndex={0}
                          role="region"
                          aria-label={'Recorded · ' + change.name}
                          className="evidence-text"
                        >
                          {change.recorded}
                        </div>
                      </div>
                    )}
                    <div>
                      <small>Current project</small>
                      <div
                        tabIndex={0}
                        role="region"
                        aria-label={'Current · ' + change.name}
                        className="evidence-text"
                      >
                        {change.current ?? 'Removed from the project'}
                      </div>
                      {change.itemId && (
                        <button
                          className="ws-btn quiet compact evidence-link"
                          disabled={locked}
                          onClick={() => open(change.itemId!)}
                        >
                          Open current item <ArrowUpRight size={13} />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )
            })}
            {promote && !review.blocked && (
              <>
                <p className="promotion-notice">
                  <TriangleAlert aria-hidden size={16} />
                  <span>
                    {review.changes.length === 1
                      ? 'One input changed.'
                      : review.changes.length + ' inputs changed.'}{' '}
                    The finding will keep the earlier answer and input revisions. Its links open current items.
                    Review decisions stay separate.
                  </span>
                </p>
                <div className="sim-result-actions">
                  <button className="ws-btn primary" disabled={locked} onClick={keep}>
                    <GitBranch /> Promote earlier answer
                  </button>
                  <button
                    className="ws-btn"
                    disabled={disabled || saving}
                    onClick={() => {
                      if (details.current) {
                        details.current.open = false
                        details.current.querySelector('summary')?.focus()
                      }
                    }}
                  >
                    Cancel
                  </button>
                </div>
              </>
            )}
          </details>
        </>
      )}
    </section>
  )
}
