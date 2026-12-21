import { useRef, useState } from 'react'
import { desktop, type RunSettings, type Simulation } from './platform/desktop'
import { destination, isSimulated } from './ProviderChoice'

export function eligible(settings: RunSettings, id: string) {
  return settings.workers.filter(
    (m) => !settings.localOnly.includes(id) || isSimulated(m) || m.startsWith('local:'),
  )
}
export function TaskPolicy({
  id,
  title,
  settings: s,
  change,
}: {
  id: string
  title: string
  settings: RunSettings
  change: (s: RunSettings) => void
}) {
  const choices = eligible(s, id)
  const pin = s.pins[id]
  return (
    <div className="task-policy">
      <label className="work-depth">
        Worker
        <select
          aria-label={'Assignment for ' + title}
          value={pin || ''}
          onChange={(e) => {
            const pins = { ...s.pins }
            if (e.target.value) pins[id] = e.target.value
            else delete pins[id]
            change({ ...s, pins })
          }}
        >
          <option value="">{s.mode === 'Manual' ? 'Assign worker…' : 'Let planner choose'}</option>
          {pin && !choices.includes(pin) && (
            <option disabled value={pin}>
              Unavailable · {destination(pin)}
            </option>
          )}
          {choices.map((m) => (
            <option key={m} value={m}>
              {destination(m)}
            </option>
          ))}
        </select>
      </label>
      <label className="ws-choice">
        <input
          type="checkbox"
          aria-label={'Local only · ' + title}
          checked={s.localOnly.includes(id)}
          onChange={(e) =>
            change({
              ...s,
              localOnly: e.target.checked ? [...s.localOnly, id] : s.localOnly.filter((t) => t !== id),
            })
          }
        />
        Local only
      </label>
      <small>
        {pin
          ? choices.includes(pin)
            ? 'Required · ' + destination(pin)
            : 'This worker is unavailable.'
          : s.mode === 'Manual'
            ? 'Choose a worker for this task.'
            : choices.length
              ? 'Planner chooses from ' + choices.length + ' eligible'
              : 'No eligible worker'}
      </small>
    </div>
  )
}
export function AssignmentReview({
  run,
  started,
  overrides,
  change,
  saving,
  disabled,
}: {
  run: Simulation
  started: (r: Simulation) => void
  overrides?: Record<string, string>
  change: (next: Record<string, string>) => void
  saving: (pending: boolean) => void
  disabled: boolean
}) {
  const workers = run.attempts.slice(1)
  const choices = overrides ?? Object.fromEntries(workers.map((a) => [a.request.taskId!, a.model]))
  const [error, fail] = useState('')
  const lock = useRef(false)
  const invalid = workers.some(
    (w) => !eligible(run.settings, w.request.taskId!).includes(choices[w.request.taskId!]),
  )
  async function decide(approve: boolean) {
    if (lock.current || disabled || (approve && invalid)) return
    lock.current = true
    fail('')
    saving(true)
    try {
      started(await desktop.decidePlan(run.projectId, run.id, approve ? choices : null))
    } catch (e) {
      fail(String(e))
    } finally {
      lock.current = false
      saving(false)
    }
  }
  return (
    <fieldset disabled={disabled} className="dialog-stack assignment-review" aria-label="Review assignments">
      <small>
        Only the planner has run. Check the recommendation and chosen worker for each request before you approve.
      </small>
      {workers.map(({ request, title, depth, model }) => {
        const id = request.taskId!
        return (
          <label className="assignment-item" key={id}>
            <span>
              <strong>{title}</strong>
              <small>
                {depth}
                {run.settings.localOnly.includes(id) && ' · Local only'}
              </small>
              <small>
                {run.settings.pins[id] ? 'Required worker' : 'Planner recommendation'} · {destination(model)}
              </small>
            </span>
            <select
              aria-label={'Worker for ' + title}
              disabled={!!run.settings.pins[id]}
              value={choices[id]}
              onChange={(e) => change({ ...choices, [id]: e.target.value })}
            >
              {eligible(run.settings, id).map((m) => (
                <option key={m} value={m}>
                  {destination(m)}
                </option>
              ))}
            </select>
          </label>
        )
      })}
      <small>
        {workers.filter((w) => choices[w.request.taskId!] !== w.model).length} changed · Workers start only after
        approval.
      </small>
      {invalid && <p role="alert">Choose an eligible worker for every task.</p>}
      {error && <p role="alert">{error}</p>}
      <div className="ws-row">
        <button className="ws-btn" onClick={() => decide(false)}>
          Reject plan
        </button>
        <button
          className="ws-btn primary"
          disabled={invalid}
          onClick={(event) => {
            if (event.detail <= 1) void decide(true)
          }}
        >
          Approve assignments
        </button>
      </div>
    </fieldset>
  )
}
