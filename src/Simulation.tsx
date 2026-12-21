import { History, Plus, X } from 'lucide-react'
import type { Progress, ProviderStatus, RunSettings, Simulation } from './platform/desktop'
import { ProviderChoice, destination, isSimulated } from './ProviderChoice'

const scenarios = {
  normal: 'Normal reply',
  delayed: 'Delayed reply (8 seconds)',
  failure: 'Second worker fails',
  partial: 'Partial revision',
  noop: 'No changes',
  malformed: 'Malformed reply',
  missing: 'Missing assignment',
  duplicate: 'Duplicate assignment',
  extra: 'Extra assignment',
  wrongDepth: 'Wrong depth',
  unapproved: 'Unapproved worker',
}

export function simulatedRun(settings: RunSettings) {
  return (settings.mode === 'Manual' || isSimulated(settings.model)) && settings.workers.every(isSimulated)
}

export function Destinations({
  settings,
  batch,
  delegate,
}: {
  settings: RunSettings
  batch: boolean
  delegate: boolean
}) {
  const manual = batch && settings.mode === 'Manual'
  const choices = manual ? settings.workers : [settings.model, ...settings.workers]
  const local = choices.some((m) => m.startsWith('local:'))
  const remote = choices.some((m) => m.startsWith('codex:') || m.startsWith('claude:'))
  return (
    <div className="provider-destinations">
      <div>
        <strong>{manual ? 'Manual' : batch ? 'Orchestrator' : delegate ? 'Reviewer' : 'Rework'}</strong>
        <span>{manual ? 'No planner' : destination(settings.model)}</span>
      </div>
      {batch && (
        <div>
          <strong>Eligible workers</strong>
          <span>{settings.workers.map(destination).join(', ') || 'None selected'}</span>
        </div>
      )}
      <small>
        Reviewed text only. No tools or file access. {batch && 'Task pins and local-only restrictions apply. '}
        {batch
          ? 'Up to ' + settings.limit + (manual ? ' worker launches.' : ' launches including planning.')
          : 'One launch.'}
        {remote && ' Hosted CLIs can make multiple requests and consume credits. Model access is unverified.'}
        {local &&
          ' Choose a trusted local server with structured output. The app sends local requests only to the loopback address shown.'}
      </small>
    </div>
  )
}

export function RunOptions({
  settings: s,
  providers,
  batch,
  delegate,
  needed,
  change,
}: {
  settings: RunSettings
  providers: ProviderStatus[] | undefined
  batch: boolean
  delegate: boolean
  needed: number
  change: (value: RunSettings) => void
}) {
  const update = (patch: Partial<RunSettings>) => {
    const next = { ...s, ...patch }
    if (patch.model !== undefined) next.inheritModel = false
    if (patch.workers) next.inheritWorkers = false
    if (!simulatedRun(next)) next.scenario = 'normal'
    change(next)
  }
  const simulated = simulatedRun(s)
  const lead = (
    <ProviderChoice
      label={batch ? 'Orchestrator' : delegate ? 'Reviewer' : 'Rework'}
      value={s.model}
      onChange={(model) => update({ model })}
      simulated={
        batch ? ['Sim Planner', 'Sim Coordinator'] : delegate ? ['Sim Reviewer', 'Sim Analyst'] : ['Sim Editor']
      }
      providers={providers}
    />
  )
  const modes = batch
    ? (['normal', 'delayed', 'failure', 'missing', 'duplicate', 'extra', 'wrongDepth', 'unapproved'] as const)
    : delegate
      ? (['normal', 'delayed'] as const)
      : (['normal', 'partial', 'noop', 'malformed', 'delayed'] as const)
  const picker = simulated && (
    <select
      className="sim-scenario"
      aria-label="Simulated response"
      value={s.scenario}
      onChange={(e) => update({ scenario: e.target.value })}
    >
      {modes.map((m) => (
        <option key={m} value={m}>
          {scenarios[m]}
        </option>
      ))}
    </select>
  )
  if (!batch)
    return (
      <div className="sim-settings">
        <div className="sim-editor">
          <span>{delegate ? 'Reviewer' : 'Rework model'}</span>
          {lead}
          {picker}
        </div>
        {delegate && (
          <label className="ws-field">
            Review instructions
            <textarea
              maxLength={4000}
              value={s.instructions}
              rows={2}
              placeholder="Find a counterexample. Which assumption does this answer rely on?"
              onChange={(e) => update({ instructions: e.target.value })}
            />
          </label>
        )}
      </div>
    )
  const workers = s.workers.map((value, index) => ({ value, index })).filter(({ value }) => !isSimulated(value))
  return (
    <details className="sim-options">
      <summary>
        Models{' '}
        <small>
          {' '}
          · {s.workers.length} {s.workers.length === 1 ? 'worker' : 'workers'} · {needed} calls
        </small>
      </summary>
      <div className="sim-settings ws-disclosure">
        <div className="sim-editor">
          {s.mode !== 'Manual' && (
            <>
              <span>Orchestrator</span>
              {lead}
            </>
          )}
          {picker}
          <label className="sim-limit">
            Call limit
            <input
              aria-label="Call limit (enforced)"
              type="number"
              min={needed}
              max={50}
              value={s.limit || ''}
              onChange={(e) => update({ limit: Math.max(0, Math.floor(Number(e.target.value))) })}
            />
          </label>
        </div>
        <div className="provider-workers">
          <div className="sim-workers">
            <span>Workers</span>
            {['Sim Analyst', 'Sim Reviewer'].map((name) => (
              <label key={name} className="ws-choice">
                <input
                  type="checkbox"
                  checked={s.workers.includes(name)}
                  onChange={(e) =>
                    update({
                      workers: e.target.checked ? [...s.workers, name] : s.workers.filter((w) => w !== name),
                    })
                  }
                />
                {name}
              </label>
            ))}
            <button
              type="button"
              className="ws-btn"
              disabled={!providers || s.workers.length >= 49}
              onClick={() => {
                const port = providers?.find((p) => p.provider === 'local')?.port ?? 11434
                update({ workers: [...s.workers, 'local:' + port + ':'] })
              }}
            >
              <Plus /> Add worker
            </button>
          </div>
          {workers.map(({ value, index }, row) => (
            <div className="provider-worker" key={row}>
              <span>Worker {row + 1}</span>
              <ProviderChoice
                label={'Worker ' + (row + 1)}
                value={value}
                onChange={(choice) => update({ workers: s.workers.map((w, i) => (i === index ? choice : w)) })}
                providers={providers}
              />
              <button
                type="button"
                className="ws-icon"
                aria-label={'Remove worker ' + (row + 1)}
                title={'Remove worker ' + (row + 1)}
                onClick={() => update({ workers: s.workers.filter((_, i) => i !== index) })}
              >
                <X />
              </button>
            </div>
          ))}
        </div>
        <details className="sim-extra">
          <summary>Instructions and preferences</summary>
          <div className="ws-disclosure">
            <small>
              {s.mode === 'Manual'
                ? 'Manual assignment keeps these notes local. Workers receive only their own approved requests.'
                : 'The planner receives these preferences as guidance. Only the call limit is enforced.'}
            </small>
            <label className="ws-field">
              Model, spending and quota preferences (advisory)
              <textarea
                maxLength={4000}
                value={s.preferences}
                rows={2}
                onChange={(e) => update({ preferences: e.target.value })}
              />
            </label>
            <label className="ws-field">
              Additional instructions for the orchestrator
              <textarea
                maxLength={4000}
                value={s.instructions}
                rows={2}
                onChange={(e) => update({ instructions: e.target.value })}
              />
            </label>
          </div>
        </details>
      </div>
    </details>
  )
}

export type Activity = {
  latest?: Simulation
  received: boolean
  settling: boolean
  recovered?: { run: string; call: number }
  started: (run: Simulation) => void
  promoted: (result: Progress) => void
  error: string
  retry: () => void
  stop: (run: Simulation) => Promise<void>
  stopping: boolean
}

export function HistoryButton({ latest, alert, open }: { latest?: Simulation; alert?: string; open: () => void }) {
  return (
    <button
      className="ws-btn quiet compact sim-history-btn"
      aria-label="Run history"
      aria-description={alert || (latest?.state === 'Working' ? 'Running · ' + latest.calls : undefined)}
      title={alert || 'Run history'}
      data-alert={!!alert}
      onClick={open}
    >
      <History />
      <span>Run history</span>
      {(alert || latest?.state === 'Working') && <i aria-hidden />}
    </button>
  )
}
