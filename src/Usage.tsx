import { useEffect, useState } from 'react'
import { desktop, type ProviderStatus, type Simulation, type WindowUsage } from './platform/desktop'
import { destination, modelForId, parse, isSimulated } from './model-picker/choices'

export function Capacity({
  models,
  providers,
  text,
}: {
  models: string[]
  providers?: ProviderStatus[]
  text: string
}) {
  const choices = models.filter((m) => !isSimulated(m))
  if (!choices.length) return null
  return (
    <small>
      {Array.from(text).length.toLocaleString()} characters in this request · Token count unknown
      {choices.map((m) => {
        const { provider, model } = parse(m)
        const info = modelForId(
          providers?.find((p) => p.provider === provider),
          model,
        )
        return (
          <span key={m} style={{ display: 'block' }}>
            {destination(m)} ·{' '}
            {info?.capacity && info.observed
              ? info.capacity.toLocaleString() +
                ' tokens of context · ' +
                info.source +
                ' catalog · ' +
                new Date(info.observed * 1000).toLocaleString()
              : 'Context capacity unavailable'}
          </span>
        )
      })}
    </small>
  )
}

export function Limits({ signedIn }: { signedIn: boolean }) {
  const [report, set] = useState<{ at: number; rows: WindowUsage[] }>()
  const [busy, wait] = useState(false)
  const [now, tick] = useState(Date.now)
  useEffect(() => {
    if (!signedIn) {
      set(undefined)
      return
    }
    const timer = setInterval(() => tick(Date.now()), 30000)
    return () => clearInterval(timer)
  }, [signedIn])
  if (!signedIn) return null
  return (
    <div>
      <button
        type="button"
        className="catalog-button"
        disabled={busy}
        onClick={async () => {
          wait(true)
          const rows = await desktop.quota().catch(() => [])
          tick(Date.now())
          set({ at: Date.now(), rows })
          wait(false)
        }}
      >
        {busy ? 'Checking…' : 'Check Codex limits'}
      </button>
      {report && (
        <p>
          Codex · {new Date(report.at).toLocaleString()} · {now - report.at >= 300000 ? 'Stale · ' : ''}
          {report.rows.length
            ? report.rows.map((r, i) => (
                <span key={i} style={{ display: 'block' }}>
                  {r.minutes ? r.minutes + ' min · ' : ''}
                  {r.used}% used · {100 - r.used}% remaining
                  {r.reset ? ' · resets ' + new Date(r.reset * 1000).toLocaleString() : ''}
                </span>
              ))
            : 'Limits unavailable'}
        </p>
      )}
    </div>
  )
}

export function Usage({ run }: { run: Simulation }) {
  const calls = run.attempts.slice(0, run.calls).filter((a) => !isSimulated(a.model))
  if (!calls.length) return null
  const byModel = [...new Set(calls.map((a) => a.model))].map((model) => {
    const same = calls.filter((a) => a.model === model)
    const total = (key: 'input' | 'output') =>
      same.every((a) => a.usage?.[key] != null)
        ? same.reduce((n, a) => n + (a.usage?.[key] ?? 0), 0)
        : 'incomplete'
    return { model, count: same.length, input: total('input'), output: total('output') }
  })
  return (
    <details>
      <summary>
        Token usage ·{' '}
        {calls.every((a) => a.usage?.input != null && a.usage?.output != null) ? 'Reported' : 'Incomplete'}
      </summary>
      <small>Provider reports by launch. Accounts and models are kept separate. Billing unavailable.</small>
      {byModel
        .filter((g) => g.count > 1)
        .map((group) => (
          <p key={group.model}>
            {destination(group.model)} · {group.count} launches · input tokens {group.input} · output tokens{' '}
            {group.output}
          </p>
        ))}
      {calls.map(({ model, usage, title }, i) => (
        <div key={i}>
          {title} · {destination(model)} ·{' '}
          {usage ? (
            <>
              {new Date(usage.at * 1000).toLocaleString()} · {usage.input ?? 'unknown'} input tokens ·{' '}
              {usage.output ?? 'unknown'} output tokens
              {usage.cache_read != null && ' · ' + usage.cache_read + ' cache read tokens'}
              {usage.cache_write != null && ' · ' + usage.cache_write + ' cache write tokens'}
            </>
          ) : (
            'Usage unavailable'
          )}
        </div>
      ))}
    </details>
  )
}
