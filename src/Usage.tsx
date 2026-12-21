import { useEffect, useState } from 'react'
import { groupUsage, initialUsage, projectUsage, usageTotals, valueOf, metrics } from './usageReport'
import './usage.css'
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

export function TokenFields({ rows }: { rows: ReturnType<typeof projectUsage> }) {
  const totals = usageTotals(rows)
  if (!totals.count) return null
  return (
    <dl className="token-fields">
      {totals.fields.map(({ field, total, reported }) => (
        <div key={field}>
          <dt>{metrics[field]}</dt>
          <dd>
            <strong>{total?.toLocaleString() ?? 'Unknown'}</strong>
            <small>
              {reported === totals.count ? 'Reported' : reported ? 'Partial' : 'Missing'} · {reported}/
              {totals.count}
            </small>
          </dd>
        </div>
      ))}
    </dl>
  )
}

export function TokenLine({ attempt }: { attempt: Simulation['attempts'][number] }) {
  const { usage, model } = attempt
  if (isSimulated(model)) return <small>Simulation · No provider tokens</small>
  const input = valueOf(usage?.input)
  const output = valueOf(usage?.output)
  const read = valueOf(usage?.cache_read)
  const write = valueOf(usage?.cache_write)
  if (input == null && output == null) return <small>Usage unavailable · No provider report</small>
  return (
    <div className="token-line">
      <small>
        Provider report{input == null || output == null ? ' · Partial' : ''}
        {usage?.at ? ' · ' + new Date(usage.at * 1000).toLocaleString() : ''}
      </small>
      <span>
        {input?.toLocaleString() ?? 'Unknown'} input tokens · {output?.toLocaleString() ?? 'Unknown'} output tokens
      </span>
      {(read != null || write != null) && (
        <small>
          {read?.toLocaleString() ?? 'Unknown'} cache read tokens · {write?.toLocaleString() ?? 'Unknown'} cache
          write tokens
        </small>
      )}
    </div>
  )
}

export function Usage({ run }: { run: Simulation }) {
  const calls = projectUsage(run.projectId, [run]).filter((r) => !r.simulated)
  if (!calls.length) return null
  const { groups } = groupUsage(calls, initialUsage)
  const complete = calls.every(
    (r) => valueOf(r.attempt.usage?.input) != null && valueOf(r.attempt.usage?.output) != null,
  )
  return (
    <details className="token-usage">
      <summary>
        Token usage · {complete ? 'Reported' : usageTotals(calls).reported ? 'Incomplete' : 'Unavailable'}
      </summary>
      <div className="token-summary ws-disclosure">
        <small>
          Provider tokens by launch. Only reported values are added. Cache reads can overlap the input. Billing
          unavailable.
        </small>
        {calls.length > 1 && <TokenFields rows={calls} />}
        {Array.from(groups).map(([key, launches]) => (
          <div key={key} className="token-group">
            <strong>{destination(launches[0].model)}</strong>
            {groups.size > 1 && launches.length > 1 && <TokenFields rows={launches} />}
            {launches.map((r) => (
              <div key={r.index}>
                {run.attempts.length > 1 && (
                  <small>
                    #{r.index + 1} · {r.attempt.title}
                  </small>
                )}
                <TokenLine attempt={r.attempt} />
              </div>
            ))}
          </div>
        ))}
      </div>
    </details>
  )
}
