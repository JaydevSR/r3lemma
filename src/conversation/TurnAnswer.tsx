import { Check, CirclePause, LoaderCircle } from 'lucide-react'
import { destination, isSimulated } from '../ProviderChoice'
import { Usage } from '../Usage'
import type { Simulation } from '../platform/desktop'
import type { Activity } from '../Simulation'
import type { Session, Turn } from './types'
import { OmissionNote } from './OmissionNote'

export function TurnAnswer({
  turn,
  history,
  activity,
  viewPair,
  resumePair,
  retry,
  render,
}: {
  render: (answer: string, run?: Simulation) => React.ReactNode
  turn: Turn
  history: Simulation[]
  activity: Activity
  viewPair: (first: string) => void
  resumePair?: Session['pausedComparison']
  retry: (turn: Turn, run: Simulation) => void
}) {
  if (!turn.runs.length)
    return (
      <>
        <div className="answer-label">
          <Check size={16} aria-hidden />{' '}
          {turn.imported
            ? 'Externally supplied · ' + turn.imported
            : turn.externalAnswer
              ? 'Externally supplied'
              : 'Saved locally'}
        </div>
        {turn.externalAnswer && render(turn.externalAnswer)}
      </>
    )
  return (
    <>
      {turn.runs.map((id, i) => {
        const run = activity.latest?.id === id ? activity.latest : history.find((r) => r.id === id)
        const a = run?.attempts[0]
        if (!run || !a)
          return (
            <p className="answer-label" key={id}>
              Loading recorded attempt…
            </p>
          )
        const working = run.state === 'Working'
        const paused = working && !!activity.error && activity.latest?.id === id
        const complete = run.state === 'Completed'
        const pair = run.chat?.comparison
        const model = isSimulated(a.model) ? 'Simulation only' : destination(a.model)
        return (
          <div key={id} className="attempt" data-state={run.state} data-paused={paused || undefined}>
            <div className="answer-label">
              {paused ? (
                <CirclePause size={16} aria-hidden />
              ) : working ? (
                <LoaderCircle className="spin" size={16} aria-hidden />
              ) : complete ? (
                <Check size={16} aria-hidden />
              ) : null}
              {model} · {paused ? (activity.stopping ? 'Stop not saved' : 'Save paused') : run.state}{' '}
              {turn.runs.length > 1 && ' · Attempt ' + (i + 1)}
              {pair && (
                <>
                  {' · Comparison ' + (pair.firstRun === id ? 'A' : 'B')}
                  <button className="ws-btn" onClick={() => viewPair(pair.firstRun)}>
                    View comparison
                  </button>
                  {resumePair?.first === id && (
                    <button className="ws-btn compact" onClick={resumePair.resume}>
                      Resume comparison
                    </button>
                  )}
                </>
              )}
            </div>
            {complete && typeof a.response === 'string' && render(a.response, run)}
            {a.note && <p className="conversation-note">{a.note}</p>}
            {paused && <p role="alert">{activity.error}</p>}
            {!pair && !working && !complete && turn.runs.at(-1) === id && (
              <button className="ws-btn" onClick={() => retry(turn, run)}>
                Review retry
              </button>
            )}
            <details className="recorded-input">
              <summary>Recorded request</summary>
              <p>
                {run.skill} · {new Date(run.started).toLocaleString()} · {a.model}
              </p>
              <pre tabIndex={0}>{a.request.text}</pre>
              {run.chat?.omissions === undefined ? (
                <small>Omission details unavailable for this request.</small>
              ) : (
                !!run.chat.omissions.length && (
                  <details>
                    <summary>Omitted when sent · {run.chat.omissions.length}</summary>
                    {run.chat.omissions.map((row) => (
                      <div key={row.kind + row.id}>
                        <strong>
                          {row.kind === 'excerpt' ? 'Excerpt' : row.kind === 'earlierSource' ? 'Earlier source' : 'Exchange'} ·{' '}
                          {row.title ?? turn.excerpts.find((e) => e.id === row.id)?.title ?? row.id.slice(0, 8)}
                        </strong>
                        <OmissionNote row={row} recorded />
                      </div>
                    ))}
                  </details>
                )
              )}
              <Usage run={run} />
            </details>
          </div>
        )
      })}
    </>
  )
}
