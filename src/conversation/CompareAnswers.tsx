import { RichText } from '../RichText'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpRight, Eye, EyeOff } from 'lucide-react'
import { Modal } from '../Dialogs'
import { Usage } from '../Usage'
import type { Project, Simulation } from '../platform/desktop'
import { destination, isSimulated } from '../model-picker/choices'
import { savedAnswers, compareAnswers, type AnswerOption } from './answerComparison'
import { followText } from './readingPosition'
import { OmissionNote } from './OmissionNote'
import './comparison.css'

function describe(value: unknown) {
  if (value == null) return 'Unavailable'
  if (typeof value === 'string') return value || 'Empty'
  if (Array.isArray(value) && value.length === 0) return 'None recorded'
  return JSON.stringify(value, null, 2)
}
function identity(o: AnswerOption) {
  const model = o.run?.attempts[o.index]?.model
  return model ? destination(model) : o.turn?.externalAnswer ? 'External answer' : 'Unknown destination'
}
function origin(o: AnswerOption) {
  if (o.turn?.externalAnswer) return o.turn.imported ? 'Imported ' + o.turn.imported : 'External'
  if (o.run?.delegatedFrom) return 'Critique'
  if (o.run?.chat?.comparison) return 'Independent request'
  return o.turn ? 'Conversation' : 'Project work'
}

type Side = 'A' | 'B'
type Open = (id: string, task?: string) => void
function Reading({ text, side }: { text: string; side: Side }) {
  const port = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => followText(port.current!), [text])
  return (
    <div ref={port} className="compared-text" role="region" aria-label={'Recorded text ' + side} tabIndex={0}>
      <RichText>{text}</RichText>
    </div>
  )
}

function Documents({
  options,
  firstRun,
  problem,
  close,
  open,
  go,
  critique = false,
}: {
  options: AnswerOption[]
  firstRun?: string
  problem?: string
  close: () => void
  open?: Open
  go?: (id: string) => void
  critique?: boolean
}) {
  const [left, first] = useState(options[0]?.key ?? '')
  const [right, second] = useState(options[1]?.key ?? '')
  const [blind, hide] = useState(false)
  const scroll = useRef<HTMLDivElement>(null)
  const fixed = !!firstRun || critique
  // A stopped pair must never borrow a missing side from another exchange.
  const a = options.find((o) => o.key === (firstRun ?? left))
  const b = firstRun
    ? options.find((o) => o.key !== firstRun && o.run?.chat?.comparison?.firstRun === firstRun)
    : options.find((o) => o.key === right)
  const planned = a?.run?.chat?.comparison?.secondModel
  const working = a?.run?.state === 'Working' || b?.run?.state === 'Working'
  const comparison = useMemo(() => (a && b && a !== b ? compareAnswers(a, b) : undefined), [a, b])
  function jump(id: string) {
    const node = scroll.current?.querySelector<HTMLElement>('[data-compare="' + id + '"]')
    if (!node) return
    node.scrollIntoView({ block: 'start' })
    const target = node.querySelector<HTMLElement>('select,.compared-text,h3')
    ;(target ?? node).focus({ preventScroll: true })
  }
  function column(side: Side, option: AnswerOption | undefined, other: string, set: (key: string) => void) {
    const run = option?.run
    const attempt = run && option && run.attempts[option.index]
    const date = attempt?.launchedAt || run?.started || option?.turn?.created
    const missing = side === 'B' && planned && !option
    const question = option?.question || (missing && a?.question)
    const chat = run?.chat
    const label = critique ? (side === 'A' ? 'Original' : 'Critique') : 'Answer ' + side
    return (
      <section className="compared" aria-label={label} data-compare={side} tabIndex={-1}>
        <div className="compared-heading">
          {fixed ? (
            <h3 tabIndex={-1}>{label}</h3>
          ) : (
            <label className="ws-field">
              {label}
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
          {option && (
            <div className="comparison-origin">
              <strong>{blind ? origin(option) : identity(option)}</strong>
              <small>
                {!blind && origin(option) + ' · '}
                {option.status}
              </small>
              <small>
                {date ? (
                  <time dateTime={date}>
                    {run ? 'Started' : 'Saved'} · {new Date(date).toLocaleString()}
                  </time>
                ) : (
                  'Time unavailable'
                )}
              </small>
            </div>
          )}
        </div>
        <div className="comparison-question" tabIndex={question ? 0 : undefined}>
          <RichText>{question || 'Question unavailable'}</RichText>
        </div>
        {option ? (
          <Reading
            key={option.key}
            side={side}
            text={
              run?.state === 'Working'
                ? 'Waiting for a saved reply…'
                : (option.answer ?? 'No answer was recorded for this attempt.')
            }
          />
        ) : (
          <p>
            {missing ? (
              <>Second call not launched.{!blind && ' Planned destination · ' + destination(planned)}</>
            ) : fixed ? (
              'Recorded attempt unavailable.'
            ) : (
              'Choose an answer above.'
            )}
          </p>
        )}
        <div key={option?.key} className="comparison-extras">
          {attempt?.note && !blind && <p>{attempt.note}</p>}
          {option && (
            <>
              {chat &&
                run?.state !== 'Working' &&
                !blind &&
                (isSimulated(attempt?.model ?? '') ? (
                  <small>Simulation only · No provider usage</small>
                ) : (
                  <Usage run={run!} />
                ))}
              {!!attempt?.request.text ? (
                <details>
                  <summary>Recorded request {side}</summary>
                  <pre className="ws-quote" tabIndex={0}>
                    {attempt.request.text}
                  </pre>
                </details>
              ) : (
                <small>No verified request.</small>
              )}
              {chat && (
                <details>
                  <summary>
                    Sources {side} · {chat.materials.length}
                  </summary>
                  {!chat.materials.length && <p>No source excerpts recorded.</p>}
                  {chat.materials.map((m) => (
                    <div key={m.id}>
                      <strong>{m.title}</strong>
                      <p>
                        {m.locator} · {m.revision ?? 'Supplied excerpt'}
                      </p>
                      <div className="ws-quote" tabIndex={0}>
                        <RichText>{m.text}</RichText>
                      </div>
                    </div>
                  ))}
                </details>
              )}
              {!!chat?.omissions?.length ? (
                <details>
                  <summary>
                    Omitted from {side} · {chat.omissions.length}
                  </summary>
                  {chat.omissions.map((row) => (
                    <div key={row.kind + row.id}>
                      {row.kind === 'excerpt'
                        ? (option.turn?.excerpts.find((e) => e.id === row.id)?.title ?? 'Excerpt')
                        : row.title ?? 'Exchange'}{' '}
                      · {row.id.slice(0, 8)}
                      <OmissionNote row={row} recorded />
                    </div>
                  ))}
                </details>
              ) : (
                <small>{chat?.omissions ? 'No omissions recorded' : 'Omissions unknown'}</small>
              )}
              {(open || go) && (
                <button
                  className="ws-btn compact"
                  disabled={run ? !open : !go || !option.turn?.externalAnswer}
                  onClick={() => {
                    if (run) open?.(run.id, attempt?.request.taskId ?? undefined)
                    else if (option.turn) go?.(option.turn.id)
                  }}
                >
                  Open original {side}
                  <ArrowUpRight aria-hidden />
                </button>
              )}
            </>
          )}
        </div>
      </section>
    )
  }
  return (
    <Modal
      title={critique ? 'Original and critique' : firstRun ? 'Comparison results' : 'Compare saved answers'}
      close={close}
    >
      <div className="dialog-stack material-box compare-answers">
        <div className="comparison-tools">
          <div role="group" aria-label="Go to comparison section">
            <button className="ws-btn quiet compact" onClick={() => jump('A')}>
              {critique ? 'Original' : 'Answer A'}
            </button>
            <button className="ws-btn quiet compact" onClick={() => jump('B')}>
              {critique ? 'Critique' : 'Answer B'}
            </button>
            {comparison && (
              <button className="ws-btn quiet compact" onClick={() => jump('inputs')}>
                Compare inputs
              </button>
            )}
          </div>
          <button className="ws-btn compact" onClick={() => hide(!blind)}>
            {blind ? <Eye aria-hidden /> : <EyeOff aria-hidden />}
            {blind ? 'Reveal destinations' : 'Hide destinations'}
          </button>
        </div>
        <div ref={scroll} className="dialog-stack material-scroll">
          {problem && <p role="alert">B · {problem} Review the inputs in a new comparison to try again.</p>}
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
                      : b?.answer
                        ? 'Only the second answer was saved.'
                        : 'No answer was saved.'}{' '}
                  Nothing else will run. Review the original answers before deciding what to keep.
                </>
              )}
            </p>
          ) : (
            <p>
              {critique ? 'The reviewer received the original answer. ' : 'From this project only. '}This view makes
              no calls. Open an original to review any passage you want to keep.
            </p>
          )}
          {blind && (
            <small>
              Question and answer prose can still identify an author. Original records show destinations.
            </small>
          )}
          {!fixed && options.length < 2 && (
            <p>Two saved answers are needed. Interrupted and missing attempts can be inspected separately.</p>
          )}
          {comparison && (
            <div className="comparison-summary" data-match={comparison.summary} role="status">
              <strong>{comparison.summary}</strong>
              <span>{comparison.exposure}</span>
            </div>
          )}
          <div className="answer-pair">
            {column('A', a, b?.key ?? '', first)}
            {column('B', b, a?.key ?? '', second)}
          </div>
          {comparison && (
            <div data-compare="inputs" className="comparison-inputs" key={JSON.stringify([a?.key, b?.key])}>
              <h3 tabIndex={-1}>Recorded inputs</h3>
              <p>
                History uses the recorded turn order. Destinations are separate. Pasted replies have no verified
                request.
              </p>
              <small>
                Omissions · {comparison.omissions}. Only included material contributes to the input match.
              </small>
              {comparison.rows.map((r) => (
                <details key={r.label}>
                  <summary data-result={r.status}>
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
            </div>
          )}
        </div>
        <div className="material-footer ws-actions">
          <small>
            {critique
              ? 'Critique · Original reply shared'
              : firstRun
                ? 'Independent requests · Separate approvals'
                : 'Saved records only'}
          </small>
          <button className="ws-btn" onClick={close}>
            Done
          </button>
        </div>
      </div>
    </Modal>
  )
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
  open?: Open
  go?: (id: string) => void
  firstRun?: string
  problem?: string
}) {
  const options = useMemo(
    () => savedAnswers(project.id, project.journal.turns, runs, firstRun),
    [project.id, project.journal.turns, runs, firstRun],
  )
  return <Documents options={options} firstRun={firstRun} close={close} open={open} go={go} problem={problem} />
}

export function CompareCritique({
  original,
  review,
  task,
  open,
  close,
}: {
  original: Simulation
  review: Simulation
  task: string
  open: Open
  close: () => void
}) {
  const options = [original, review].map((run, i) => {
    const index = i === 0 ? run.attempts.findIndex((a) => a.request.taskId === task) : 0
    const attempt = run.attempts[index]
    return {
      key: run.id,
      run,
      index,
      question: attempt?.title ?? '',
      status: attempt?.state ?? run.state,
      answer: typeof attempt?.response === 'string' ? attempt.response : undefined,
    }
  })
  return (
    <Documents
      options={options}
      critique
      open={(id, task) => {
        close()
        open(id, task)
      }}
      close={close}
    />
  )
}
