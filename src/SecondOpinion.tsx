import { RichText } from './RichText'
import { useRef, useState } from 'react'
import { Objection } from './DecisionPanel'
import type { ReviewProps } from './Assessment'
import type { Simulation, WorkScope } from './platform/desktop'
import { destination } from './ProviderChoice'
import { assessment } from './review'
import { CompareCritique } from './conversation/CompareAnswers'

type Props = Pick<ReviewProps, 'item' | 'pending' | 'update'> & {
  history: Simulation[]
  runs: (run: string, task?: string) => void
  review: (scope: WorkScope) => void
}
export function SecondOpinion({ item, pending, update, runs, review, history }: Props) {
  const [compare, show] = useState<string>()
  const origin = item.origin
  const run = history.find((r) => r.id === origin?.runId && !r.delegatedFrom)
  const worker = run?.attempts.find(
    (a) => a.findingId === item.id && a.request.taskId === origin?.taskId && a.state === 'Completed',
  )
  if (!origin || !worker || !run || typeof worker.response !== 'string')
    return (
      <small>Second opinions require the original completed worker. You can still raise a human objection.</small>
    )
  const reviews = history.filter(
    (r) => r.delegatedFrom?.runId === origin.runId && r.delegatedFrom.taskId === origin.taskId,
  )
  return (
    <details className="review-box">
      <summary>Second opinions · {reviews.length}</summary>
      <p>
        Review the original answer from {new Date(run.started).toLocaleString()}. Later evidence and finding edits
        are excluded.
      </p>
      {assessment(item).claim !== worker.response && <strong>The current claim differs from this answer.</strong>}
      <div className="evidence-text">
        <RichText>{worker.response}</RichText>
      </div>
      <button className="ins-text" onClick={() => runs(run.id, origin.taskId)}>
        Open original result
      </button>
      <button
        className="ins-button"
        disabled={pending}
        onClick={() => review({ kind: 'delegate', runId: run.id, taskId: origin.taskId })}
      >
        Delegate review
      </button>
      {reviews.map((r) => (
        <div key={r.id} className="review-note">
          <button className="ins-text" onClick={() => runs(r.id)}>
            {destination(r.settings.model)} · {r.state} ↗
          </button>
          <button className="ws-btn compact" onClick={() => show(r.id)}>
            Compare with original
          </button>
          {compare === r.id && (
            <CompareCritique
              original={run}
              review={r}
              task={origin.taskId}
              open={runs}
              close={() => show(undefined)}
            />
          )}
          {r.state === 'Completed' && typeof r.attempts[0]?.response === 'string' && (
            <Excerpt
              text={r.attempts[0].response}
              item={item}
              pending={pending}
              update={update}
              run={run}
              reviewId={r.id}
            />
          )}
        </div>
      ))}
    </details>
  )
}
function Excerpt({
  text,
  item,
  update,
  pending,
  run,
  reviewId,
}: Pick<Props, 'item' | 'pending' | 'update'> & { text: string; run: Simulation; reviewId: string }) {
  const field = useRef<HTMLTextAreaElement>(null)
  const [excerpt, select] = useState('')
  const [error, warn] = useState('')
  return (
    <>
      <label>
        Reviewer response
        <textarea ref={field} rows={4} readOnly value={text} />
      </label>
      <button
        className="ins-button"
        onClick={() => {
          const box = field.current!
          const selected = text.slice(box.selectionStart, box.selectionEnd).trim()
          warn(selected ? '' : 'Select the words to cite in the response first.')
          if (selected) select(selected)
        }}
      >
        Use selected excerpt
      </button>
      {error && <small>{error}</small>}
      {excerpt && (
        <Objection
          key={excerpt}
          item={item}
          update={update}
          pending={pending}
          citation={{
            excerpt,
            run: run.id,
            task: item.origin!.taskId,
            review: reviewId,
            answer: run.started,
          }}
        />
      )}
    </>
  )
}
