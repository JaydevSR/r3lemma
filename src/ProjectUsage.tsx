import { useLayoutEffect, useMemo, useRef } from 'react'
import { ArrowUpRight, RotateCcw } from 'lucide-react'
import { destination } from './model-picker/choices'
import type { Simulation } from './platform/desktop'
import { TokenFields, TokenLine } from './Usage'
import {
  groupUsage,
  initialUsage,
  projectUsage,
  usageTotals,
  type UsageFilters,
  type UsageGroup,
} from './usageReport'

const groupLabels = { day: 'Local day', target: 'Destination', role: 'Request role' }
const dimensions = Object.keys(groupLabels) as UsageGroup[]

export function ProjectUsage({
  project,
  runs,
  pasted,
  filters,
  setFilters,
  open,
  returning,
}: {
  project: string
  runs: Simulation[]
  pasted: number
  filters: UsageFilters
  setFilters: (filters: UsageFilters) => void
  open: (run: string, index: number) => void
  returning?: { run: string; index: number }
}) {
  const panel = useRef<HTMLElement>(null)
  const rows = useMemo(() => projectUsage(project, runs), [runs, project])
  const targets = new Map(
    rows.map((row) => [
      row.target,
      (row.model ? destination(row.model) : 'Unknown destination') +
        (row.change ? ' · Session group ' + row.change : ''),
    ]),
  )
  const title = (key: UsageGroup, value: string) =>
    key === 'target' ? (targets.get(value) ?? 'Unavailable destination') : value
  const { groups, matches } = groupUsage(rows, filters)
  const totals = usageTotals(matches)
  const active = dimensions.some((d) => filters[d])
  useLayoutEffect(() => {
    const selected = panel.current?.querySelector<HTMLElement>('[aria-current=true]')
    if (selected) {
      selected.focus({ preventScroll: true })
      selected.scrollIntoView({ block: 'nearest' })
    } else panel.current?.querySelector('select')?.focus()
  }, [])
  return (
    <section className="project-usage" ref={panel} aria-label="Project usage">
      <div className="usage-filters">
        {dimensions.map((key) => (
          <label key={key} className="ws-field">
            {groupLabels[key]}
            <select
              className="ws-input"
              title={filters[key] ? title(key, filters[key]) : 'All'}
              value={filters[key]}
              onChange={(e) => setFilters({ ...filters, [key]: e.target.value })}
            >
              <option value="">All</option>
              {Array.from(new Set(rows.map((r) => r[key]).concat(filters[key] || [])))
                .sort()
                .map((v) => (
                  <option key={v} value={v}>
                    {title(key, v)}
                  </option>
                ))}
            </select>
          </label>
        ))}
        <label className="ws-field">
          Group by
          <select
            className="ws-input"
            value={filters.group}
            onChange={(e) => setFilters({ ...filters, group: e.target.value as UsageGroup })}
          >
            {dimensions.map((k) => (
              <option key={k} value={k}>
                {groupLabels[k]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="usage-caption">
        <strong role="status">
          {matches.length} matching {matches.length === 1 ? 'launch' : 'launches'}
        </strong>
        <span>
          {totals.reported} of {totals.count} provider launches reported tokens · {totals.simulated} simulated
        </span>
        <button
          className="ws-btn quiet compact"
          disabled={!active && filters.group === initialUsage.group}
          onClick={() => setFilters(initialUsage)}
        >
          <RotateCcw />
          Clear filters
        </button>
      </div>
      <div className="usage-body" tabIndex={0} role="region" aria-label="Launches and token totals">
        <TokenFields rows={matches} />
        <p>
          Provider tokens, summed only where reported. Cache reads can overlap the input. No estimated charges or
          account limits.
        </p>
        <small>
          Local time · {pasted} pasted {pasted === 1 ? 'reply' : 'replies'} excluded from launches. Older worker
          launches may have an unknown day.
        </small>
        {rows.some((r) => r.change > 0) && (
          <small>
            Session groups reflect sign-in changes recorded by the app. Identities and changes outside the app are
            unknown.
          </small>
        )}
        {!matches.length && (
          <h3>{active ? 'No launches match these filters.' : 'No calls recorded for this project.'}</h3>
        )}
        {Array.from(groups).map(([key, launches]) => (
          <details open key={JSON.stringify([filters.group, key])}>
            <summary>
              {title(filters.group, key)} · {launches.length}
            </summary>
            {groups.size > 1 && <TokenFields rows={launches} />}
            {launches.map((r) => (
              <button
                type="button"
                className="usage-attempt"
                key={r.id + ':' + r.index}
                aria-current={returning?.run === r.id && returning.index === r.index ? 'true' : undefined}
                onClick={() => open(r.id, r.index)}
              >
                <span>
                  <strong>{r.attempt.title}</strong>
                  <small>
                    {r.attempt.state} · {r.day} · {r.role} · {r.id.slice(0, 8)} #{r.index + 1}
                  </small>
                  <small>{targets.get(r.target)}</small>
                </span>
                <TokenLine attempt={r.attempt} />
                <ArrowUpRight size={16} aria-hidden />
              </button>
            ))}
          </details>
        ))}
      </div>
    </section>
  )
}
