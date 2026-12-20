import { useEffect, useState } from 'react'
import { deviceSetting, record } from './device'
import { reviewKey } from './reviewSteps'

export const filterNames = {
  all: 'All open',
  evidence: 'Changed evidence',
  objections: 'Objections',
  answers: 'Earlier answers',
}
type Filter = keyof typeof filterNames
type Settings = { id: string; filter?: Filter; deferred: string[] }

const preferences = deviceSetting<Settings[]>('inbox', [], (raw) => {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((value) => {
    const row = record(value)
    if (typeof row.id !== 'string') return []
    const filter =
      typeof row.filter === 'string' && Object.hasOwn(filterNames, row.filter)
        ? (row.filter as Filter)
        : undefined
    const deferred = Array.isArray(row.deferred)
      ? row.deferred.filter((s) => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s))
      : []
    return [{ id: row.id, filter, deferred }]
  })
})

// A concern key can contain full evidence. Keep only a fingerprint of that
// exact concern and its reviewed targets. A newer revision is a fresh check.
export function useInboxState(id: string, initial: string, entries: [string, unknown][]) {
  const settings = preferences.useValue().find((s) => s.id === id) ?? { id, deferred: [] }
  const [filter, set] = useState<Filter>(initial ? 'all' : (settings.filter ?? 'all'))
  const [issue, warn] = useState('')
  const snapshot = JSON.stringify(entries)
  const [lookup, ready] = useState<{ snapshot: string; keys: Map<string, string> }>()
  useEffect(() => {
    let live = true
    Promise.all(entries.map(async (e) => [e[0], await reviewKey(e)] as const)).then(
      (keys) => {
        if (live) ready({ snapshot, keys: new Map(keys) })
      },
      () => {
        if (live) warn('Deferral is unavailable. All concerns stay in review.')
      },
    )
    return () => {
      live = false
    }
  }, [snapshot])
  const keys = lookup?.snapshot === snapshot ? lookup.keys : undefined
  function save(next: Settings) {
    const others = preferences.current().filter((s) => s.id !== id)
    const error = preferences.save(next.deferred.length || next.filter ? [...others, next] : others)
    warn(error)
    return !error
  }
  const stamps = new Set(settings.deferred)
  return {
    filter,
    issue,
    ready: !!keys,
    remembered: !!settings.filter,
    remember: (on: boolean) => save({ ...settings, filter: on ? filter : undefined }),
    reset: () => {
      if (save({ ...settings, filter: undefined })) set('all')
    },
    apply: (f: Filter) => {
      if (!settings.filter || save({ ...settings, filter: f })) set(f)
    },
    deferred: (key: string) => stamps.has(keys?.get(key) ?? ''),
    toggle: (key: string, postpone: boolean) => {
      const stamp = keys?.get(key)
      if (!stamp) return false
      const current = new Set(Array.from(keys!.values()).filter((v) => stamps.has(v)))
      if (postpone) current.add(stamp)
      else current.delete(stamp)
      const saved = save({
        ...settings,
        deferred: [...current],
        filter: !postpone && settings.filter ? 'all' : settings.filter,
      })
      if (saved && !postpone) set('all')
      return saved
    },
  }
}
