import { useMemo } from 'react'
import { destination } from './model-picker/choices'
import type { Simulation } from './platform/desktop'
import {
  groupUsage,
  metrics,
  initialUsage,
  projectUsage,
  usageTotals,
  type UsageFilters,
  type UsageGroup,
} from './usageReport'

const groupLabels = { day: 'Local day', target: 'Destination', role: 'Request role' }
const dimensions = Object.keys(groupLabels) as UsageGroup[]

function Totals({ rows }: { rows: ReturnType<typeof projectUsage> }) {
  const totals = usageTotals(rows)
  return (
    <>
      <strong>
        {totals.reported} of {totals.count} provider launches reported tokens · {totals.simulated} simulated
      </strong>
      {!!totals.count && (
        <div className="usage-metrics">
          {totals.fields.map(({ field, reported, total }) => (
            <div key={field}>
              {metrics[field]} · {total?.toLocaleString() ?? 'Unknown'}
              <small>
                {reported} of {totals.count} reported
              </small>
            </div>
          ))}
        </div>
      )}
    </>
  )
}

export function ProjectUsage({
  project,
  runs,
  pasted,
  filters,
  setFilters,
  open,
}: {
  project: string
  runs: Simulation[]
  pasted: number
  filters: UsageFilters
  setFilters: (filters: UsageFilters) => void
  open: (run: string, index: number) => void
}) {
  const rows = useMemo(() => projectUsage(project, runs), [runs, project])
  const targets = new Map(
    rows.map((row) => [
      row.target,
      (row.model ? destination(row.model) : 'Unknown destination') +
        (row.change ? ' · Session group ' + row.change : ''),
    ]),
  )
  const title = (key: UsageGroup, value: string) => (key === 'target' ? targets.get(value) : value)
  const { groups, matches } = groupUsage(rows, filters)
  return (
    <section className="project-usage dialog-stack" aria-label="Project usage">
      <p>
        Launches recorded in this project, in local time. Each field sums only reported values. Cached fields
        can overlap input. No billing estimates or account limits.
      </p>
      <small>
        {pasted} pasted replies in this project, excluded from launches. Older worker launches can have an
        unknown day.
      </small>
      {rows.some((r) => r.change > 0) && (
        <small>
          Session groups reflect recorded sign-in changes across a run. Identities and changes outside the app
          are unknown.
        </small>
      )}
      <div className="usage-filters">
        {dimensions.map((key) => (
          <label key={key} className="ws-field">
            {groupLabels[key]}
            <select value={filters[key]} onChange={(e) => setFilters({ ...filters, [key]: e.target.value })}>
              <option value="">All</option>
              {Array.from(new Set(rows.map((r) => r[key])))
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
      <div className="ws-row">
        <button className="ws-btn" onClick={() => setFilters(initialUsage)}>
          Clear filters
        </button>
        <span role="status">{matches.length} matching launches</span>
      </div>
      <Totals rows={matches} />
      {Array.from(groups).map(([key, launches]) => (
        <details open key={JSON.stringify([filters.group, key])}>
          <summary>
            {title(filters.group, key)} · {launches.length}
          </summary>
          {groups.size > 1 && <Totals rows={launches} />}
          {launches.map((r) => (
            <button
              type="button"
              className="ws-btn usage-attempt"
              key={r.id + ':' + r.index}
              onClick={() => open(r.id, r.index)}
            >
              <span>
                {r.attempt.title} · {r.attempt.state} · {r.id.slice(0, 6)} #{r.index + 1}
              </span>
              <small>
                {r.day} · {targets.get(r.target)} · {r.role}
              </small>
              {!r.simulated && (
                <small>
                  {usageTotals([r])
                    .fields.map((f) => metrics[f.field] + ' ' + (f.total?.toLocaleString() ?? 'unknown'))
                    .join(' · ')}
                </small>
              )}
            </button>
          ))}
        </details>
      ))}
    </section>
  )
}
