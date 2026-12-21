import type { Simulation } from './platform/desktop'

export const metrics = {
  input: 'Input',
  output: 'Output',
  cache_read: 'Cache read',
  cache_write: 'Cache write',
}
export function valueOf(value?: number | null) {
  return value != null && Number.isSafeInteger(value) && value >= 0 ? value : undefined
}
type Metric = keyof typeof metrics
export type UsageGroup = 'day' | 'target' | 'role'
export type UsageFilters = Record<UsageGroup, string> & { group: UsageGroup }
export const initialUsage: UsageFilters = { day: '', target: '', role: '', group: 'target' }

function localDay(timestamp?: string) {
  const at = new Date(timestamp ?? '')
  if (!Number.isFinite(at.getTime())) return 'Unknown day'
  return [at.getFullYear(), String(at.getMonth() + 1).padStart(2, '0'), String(at.getDate()).padStart(2, '0')].join(
    '-',
  )
}

export function projectUsage(project: string, runs: Simulation[]) {
  const seen = new Set<string>()
  const rows = runs.flatMap((run) => {
    if (run.projectId !== project || seen.has(run.id)) return []
    seen.add(run.id)
    return run.attempts.slice(0, run.calls).map((attempt, index) => {
      const model = attempt.model
      const simulated = model.startsWith('Sim ')
      // This opaque change marker is run-scoped. It cannot identify a CLI user.
      const session = simulated || model.startsWith('local:') ? '' : (run.session ?? '')
      return {
        id: run.id,
        index,
        attempt,
        model,
        simulated,
        session,
        target: JSON.stringify([model, session]),
        role: run.delegatedFrom ? 'review' : attempt.request.role || 'Unknown role',
        day: localDay(index === 0 ? run.started : attempt.launchedAt),
      }
    })
  })
  const sessions = new Map<string, Set<string>>()
  for (const row of rows) {
    if (!sessions.has(row.model)) sessions.set(row.model, new Set())
    sessions.get(row.model)!.add(row.session)
  }
  return rows.map((row) => {
    const choices = Array.from(sessions.get(row.model)!).sort()
    return { ...row, change: choices.length > 1 ? choices.indexOf(row.session) + 1 : 0 }
  })
}
type Launch = ReturnType<typeof projectUsage>[number]

export function usageTotals(rows: Launch[]) {
  const providers = rows.filter((r) => !r.simulated)
  const fields = (Object.keys(metrics) as Metric[]).map((field) => {
    const values = providers.flatMap(({ attempt }) => {
      const value = valueOf(attempt.usage?.[field])
      return value != null ? [value] : []
    })
    return {
      field,
      reported: values.length,
      total: values.length ? values.reduce((a, b) => a + b, 0) : undefined,
    }
  })
  return {
    count: providers.length,
    simulated: rows.length - providers.length,
    reported: providers.filter(
      (r) => valueOf(r.attempt.usage?.input) != null || valueOf(r.attempt.usage?.output) != null,
    ).length,
    fields,
  }
}

export function groupUsage(rows: Launch[], filters: UsageFilters) {
  const groups = new Map<string, Launch[]>()
  const matches = rows.filter(
    (row) =>
      (!filters.target || row.target === filters.target) &&
      (!filters.role || row.role === filters.role) &&
      (!filters.day || row.day === filters.day),
  )
  for (const row of matches) {
    const key = row[filters.group]
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(row)
  }
  return { groups, matches }
}
