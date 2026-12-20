import { useState } from 'react'
import { Modal } from '../Dialogs'
import { Usage } from '../Usage'
import type { Project, Simulation } from '../platform/desktop'
import { destination, isSimulated } from '../model-picker/choices'
import { savedAnswers, compareAnswers, type AnswerOption } from './answerComparison'

function describe(value: unknown) {
  if (value == null) return 'Unavailable'
  if (typeof value === 'string') return value || 'Empty'
  if (Array.isArray(value) && value.length === 0) return 'None recorded'
  return JSON.stringify(value, null, 2)
}
export function CompareAnswers({
  project,
  runs,
  close,
  open,
  go,
  firstRun,
  problem,
}: {
  project: Project
  runs: Simulation[]
  close: () => void
  open?: (id: string, task?: string) => void
  go?: (id: string) => void
  firstRun?: string
  problem?: string
}) {
  const options = savedAnswers(project.id, project.journal.turns, runs, firstRun)
  const [left, first] = useState(options[0]?.key ?? '')
  const [right, second] = useState(options[1]?.key ?? '')
  const [blind, hide] = useState(false)
  // Never substitute another saved answer for a comparison that stopped at A.
  const a = options.find((o) => o.key === (firstRun ?? left))
  const b = firstRun
    ? options.find((o) => o.key !== firstRun && o.run?.chat?.comparison?.firstRun === firstRun)
    : options.find((o) => o.key === right)
  const planned = a?.run?.chat?.comparison?.secondModel
  const working = a?.run?.state === 'Working' || b?.run?.state === 'Working'
  const comparison = a && b && a !== b ? compareAnswers(a, b) : undefined
  function identity(o: AnswerOption) {
    const model = o.run?.attempts[o.index]?.model
    return model ? destination(model) : o.turn?.externalAnswer ? 'External answer' : 'Unknown destination'
  }
  function column(
    side: 'A' | 'B',
    option: AnswerOption | undefined,
    other: string,
    set: (key: string) => void,
  ) {
    const run = option?.run
    return (
      <section className="dialog-stack">
        {firstRun ? (
          <strong>Answer {side}</strong>
        ) : (
          <label className="ws-field">
            Answer {side}
            <select value={option?.key ?? ''} onChange={(e) => set(e.target.value)}>
              <option value="">Choose a saved answer</option>
              {options.map((o, i) => (
                <option key={o.key} value={o.key} disabled={o.key === other}>
                  {i + 1} · {o.status} · {o.question.slice(0, 76)}
                  {!blind && ' · ' + identity(o)}
                </option>
              ))}
            </select>
          </label>
        )}
        {firstRun && !option && (
          <p>
            {side === 'B' && planned ? (
              <>Second call not launched.{!blind && ' Planned destination · ' + destination(planned)}</>
            ) : (
              'Recorded attempt unavailable.'
            )}
          </p>
        )}
        {option && (
          <>
            <small>
              {option.status}
              {!blind && ' · ' + identity(option)}
            </small>
            <div className="ws-quote" tabIndex={0}>
              {run?.state === 'Working'
                ? 'Waiting for a saved reply…'
                : (option.answer ?? 'No answer was recorded for this attempt.')}
            </div>
            {firstRun && run?.attempts[0]?.note && !blind && <small>{run.attempts[0].note}</small>}
            {run?.chat &&
              run.state !== 'Working' &&
              !blind &&
              (isSimulated(run.attempts[option.index]?.model ?? '') ? (
                <small>Simulation only · No provider usage</small>
              ) : (
                <Usage run={run} />
              ))}
            {firstRun && !comparison && run && (
              <details>
                <summary>Recorded request {side}</summary>
                <pre className="ws-quote" tabIndex={0}>
                  {run.attempts[option.index]?.request.text}
                </pre>
              </details>
            )}
            {(open || go) && (
              <div>
                <button
                  className="ws-btn"
                  disabled={run ? !open : !go || !option.turn?.externalAnswer}
                  onClick={() =>
                    run
                      ? open?.(run.id, run.attempts[option.index]?.request.taskId ?? undefined)
                      : go?.(option.turn!.id)
                  }
                >
                  Open original {side}
                </button>
              </div>
            )}
          </>
        )}
      </section>
    )
  }
  return (
    <Modal title={firstRun ? 'Comparison results' : 'Compare saved answers'} close={close}>
      <div className="dialog-stack compare-answers">
        {problem && <p role="alert">{problem} Review the inputs in a new comparison to try again.</p>}
        {firstRun ? (
          <p role="status">
            {working ? (
              'A call is still running. You can stop it in the conversation.'
            ) : (
              <>
                {a?.answer && b?.answer
                  ? 'Both answers saved.'
                  : a?.answer
                    ? 'Only the first answer was saved.'
                    : 'No answer was saved.'}{' '}
                Nothing else will run. Review the original answers before deciding what to keep.
              </>
            )}
          </p>
        ) : (
          <p>
            From this project only. This view makes no calls. Open an original to review any passage you want
            to keep.
          </p>
        )}
        <div className="ws-row">
          <button className="ws-btn" onClick={() => hide(!blind)}>
            {blind ? 'Reveal destinations' : 'Hide destinations'}
          </button>
          {blind && (
            <small>
              Question and answer prose can still identify an author. Original records show destinations.
            </small>
          )}
        </div>
        {!firstRun && options.length < 2 && (
          <p>Two saved answers are needed. Interrupted and missing attempts can be inspected separately.</p>
        )}
        <div className="answer-pair">
          {column('A', a, b?.key ?? '', first)}
          {column('B', b, a?.key ?? '', second)}
        </div>
        {comparison && (
          <>
            <div role="status">
              <strong>{comparison.summary}</strong>
              <p>{comparison.exposure}</p>
            </div>
            <small>
              Destination is separate. History compares recorded turn IDs in order. The exact request includes
              the text sent. Pasted replies have no verified request.
            </small>
            {comparison.rows.map((r) => (
              <details key={r.label}>
                <summary>
                  {r.label} · {r.status}
                </summary>
                <div className="answer-pair">
                  <div>
                    <strong>A</strong>
                    <pre className="ws-quote" tabIndex={0}>
                      {describe(r.first)}
                    </pre>
                  </div>
                  <div>
                    <strong>B</strong>
                    <pre className="ws-quote" tabIndex={0}>
                      {describe(r.second)}
                    </pre>
                  </div>
                </div>
              </details>
            ))}
          </>
        )}
        {firstRun && (
          <div className="ws-actions">
            <button className="ws-btn" onClick={close}>
              Done
            </button>
          </div>
        )}
      </div>
    </Modal>
  )
}
