import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, GitBranch, TriangleAlert } from 'lucide-react'
import { desktop, type EvidenceReview } from './platform/desktop'
import './result-evidence.css'
import { EvidenceComparison } from './EvidenceComparison'

type Props = {
  conversation?: boolean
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
export function ResultEvidence({
  projectId,
  runId,
  taskId,
  findingId,
  disabled,
  open,
  promote,
  conversation,
}: Props) {
  const [review, setReview] = useState<EvidenceReview>()
  const [error, setError] = useState('')
  const [retry, refresh] = useState(0)
  const details = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    let active = true
    desktop.compareEvidence(projectId, runId, taskId, findingId).then(
      (result) => {
        if (active) setReview(result)
      },
      (reason) => {
        if (active) setError(String(reason.message ?? reason))
      },
    )
    return () => {
      active = false
    }
  }, [projectId, runId, taskId, findingId, retry])

  async function keep() {
    if (!review || !promote || disabled) return
    try {
      await promote(review.digest)
    } catch (reason) {
      // The write transaction may have observed a more recent edit.
      setError(reason instanceof Error ? reason.message : String(reason))
      setReview(undefined)
      refresh((n) => n + 1)
    }
  }

  if (!review && !error) return <small role="status">Checking recorded evidence…</small>
  if (review && !review.changes.length && !review.blocked) {
    return promote ? (
      <>
        {error && <div role="alert">{error}</div>}
        <button className="ws-btn primary" disabled={disabled} onClick={keep}>
          <GitBranch /> Promote to finding
        </button>
      </>
    ) : null
  }
  return (
    <section className="result-evidence" aria-label="Evidence since the run">
      {error && <div role="alert">{error}</div>}
      {review?.blocked && <strong>{review.blocked}</strong>}
      {!!review?.changes.length && (
        <>
          <strong>
            <TriangleAlert size={15} /> Evidence changed since this run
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
            {review.inspection && (
              <>
                <strong>
                  {review.inspection.title} · {findingId ? 'Linked finding' : 'Saved answer'}
                </strong>
                <details>
                  <summary>Original answer and request</summary>
                  <pre className="evidence-text">{review.inspection.answer}</pre>
                  <pre className="evidence-text">{review.inspection.request}</pre>
                </details>
              </>
            )}
            {review.originalRequest && (
              <>
                <small>This run saved the full request without separate excerpts.</small>
                <div className="evidence-text">{review.originalRequest}</div>
              </>
            )}
            {review.changes.map((change, i) => (
              <div key={i}>
                <EvidenceComparison
                  fullBelow
                  name={'Source · ' + change.name}
                  before={change.recorded}
                  after={change.current}
                  partial={change.recorded === null || !!review.originalRequest}
                  oldLabel={
                    'Recorded · ' +
                    ((change.itemId && review.inspection?.revisions[change.itemId]) || 'revision unavailable')
                  }
                  newLabel={'Current · ' + (change.currentRevision || 'revision unavailable')}
                />
                <div className="evidence-comparison">
                  {change.recorded && (
                    <div>
                      <small>{conversation ? 'Sent to model' : 'Sent to worker'}</small>
                      <div className="evidence-text">{change.recorded}</div>
                    </div>
                  )}
                  <div>
                    <small>Current project</small>
                    <div className="evidence-text">{change.current ?? 'Removed from the project'}</div>
                    {change.itemId && (
                      <button
                        className="evidence-link"
                        disabled={disabled}
                        onClick={() => open(change.itemId!)}
                      >
                        Open current item <ArrowUpRight size={13} />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
            {promote && !review.blocked && (
              <>
                <p>
                  The finding will keep the earlier answer and input revisions. Its links open current items.
                </p>
                <div className="sim-result-actions">
                  <button className="ws-btn primary" disabled={disabled} onClick={keep}>
                    <GitBranch /> Promote earlier answer
                  </button>
                  <button
                    className="ws-btn"
                    disabled={disabled}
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
