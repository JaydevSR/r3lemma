import { useState } from 'react'
import { desktop, type RunSettings, type Simulation } from './platform/desktop'
import { destination, isSimulated } from './ProviderChoice'

function eligible(settings: RunSettings, id: string) {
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
      <label className="ws-choice">
        <input
          type="checkbox"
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
    </div>
  )
}
export function AssignmentReview({
  run,
  started,
  disabled,
}: {
  run: Simulation
  started: (r: Simulation) => void
  disabled: boolean
}) {
  const workers = run.attempts.slice(1)
  const [choices, set] = useState<Record<string, string>>(() =>
    Object.fromEntries(workers.map((a) => [a.request.taskId!, a.model])),
  )
  const [error, fail] = useState('')
  const [saving, save] = useState(false)
  async function decide(approve: boolean) {
    save(true)
    try {
      started(await desktop.decidePlan(run.projectId, run.id, approve ? choices : null))
    } catch (e) {
      fail(String(e))
    } finally {
      save(false)
    }
  }
  return (
    <fieldset disabled={disabled || saving} className="dialog-stack assignment-review">
      <strong>Review assignments</strong>
      <small>Only the planner has run. Select a task below to inspect the approved input.</small>
      {workers.map(({ request, title, depth }) => {
        const id = request.taskId!
        return (
          <label className="ws-row" key={id}>
            {title} · {depth}
            {run.settings.localOnly.includes(id) && ' · Local only'}
            <select
              aria-label={'Worker for ' + title}
              disabled={!!run.settings.pins[id]}
              value={choices[id]}
              onChange={(e) => set({ ...choices, [id]: e.target.value })}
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
      {error && <p role="alert">{error}</p>}
      <div className="ws-row">
        <button className="ws-btn" onClick={() => decide(false)}>
          Reject plan
        </button>
        <button className="ws-btn primary" onClick={() => decide(true)}>
          Approve assignments
        </button>
      </div>
    </fieldset>
  )
}
