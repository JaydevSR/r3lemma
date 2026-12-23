import { useEffect, useState } from 'react'
import { deviceSetting, record } from './device'
import { reviewKey } from './reviewSteps'

export const filterNames = {
  all: 'All open',
  evidence: 'Changed evidence',
  objections: 'Objections',
  answers: 'Earlier answers',
}
export type Filter = keyof typeof filterNames
type Settings = { id: string; filter?: Filter; deferred: string[]; dates?: Record<string, string> }

// Dates describe a day on this device. A UTC conversion would move reminders
// across midnight for people reading early or late in the day.
function localDay(value = new Date()) {
  const part = (n: number) => String(n).padStart(2, '0')
  return [value.getFullYear(), part(value.getMonth() + 1), part(value.getDate())].join('-')
}
function valid(value: unknown): value is string {
  return (
    typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value) && localDay(new Date(value + 'T12:00')) === value
  )
}
export function reminderDay(value: string) {
  return new Date(value + 'T12:00').toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}
function useToday() {
  const [day, set] = useState(() => localDay())
  useEffect(() => {
    let timer: number
    function update() {
      const now = new Date()
      set(localDay(now))
      const next = new Date(now)
      next.setHours(24, 0, 0, 0)
      window.clearTimeout(timer)
      timer = window.setTimeout(update, next.getTime() - now.getTime() + 50)
    }
    update()
    window.addEventListener('focus', update)
    document.addEventListener('visibilitychange', update)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('focus', update)
      document.removeEventListener('visibilitychange', update)
    }
  }, [])
  return day
}

const preferences = deviceSetting<Settings[]>('inbox', [], (raw) => {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((value) => {
    const row = record(value)
    if (typeof row.id !== 'string') return []
    const filter =
      typeof row.filter === 'string' && Object.hasOwn(filterNames, row.filter) ? (row.filter as Filter) : undefined
    const deferred: string[] = Array.isArray(row.deferred)
      ? row.deferred.filter((s) => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s))
      : []
    const days = record(row.dates)
    const dates: Record<string, string> = {}
    for (const stamp of deferred) {
      const day = days[stamp]
      if (valid(day)) dates[stamp] = day
    }
    return [{ id: row.id, filter, deferred, dates }]
  })
})

export function forgetInbox(id: string) {
  return preferences.save(preferences.current().filter((row) => row.id !== id))
}

// A concern key can contain full evidence. Keep only a fingerprint of that
// exact concern and its reviewed targets. A newer revision is a fresh check.
export function useInboxState(id: string, initial: Filter | undefined, entries: [string, unknown, unknown?][]) {
  const day = useToday()
  const settings: Settings = preferences.useValue().find((s) => s.id === id) ?? { id, deferred: [] }
  const [filter, set] = useState<Filter>(initial ?? settings.filter ?? 'all')
  const [issue, warn] = useState('')
  const snapshot = JSON.stringify(entries)
  const [lookup, ready] = useState<{ snapshot: string; keys?: Map<string, string> }>()
  useEffect(() => {
    let live = true
    Promise.all(
      entries.map(async ([key, value, legacy]) => {
        const current = await reviewKey([key, value])
        if (legacy && settings.deferred.length && !settings.deferred.includes(current)) {
          const old = await reviewKey([key, legacy])
          if (settings.deferred.includes(old)) return [key, old] as const
        }
        return [key, current] as const
      }),
    ).then(
      (keys) => {
        if (live) ready({ snapshot, keys: new Map(keys) })
      },
      () => {
        if (live) ready({ snapshot })
      },
    )
    return () => {
      live = false
    }
  }, [snapshot])
  const checking = lookup?.snapshot !== snapshot
  const keys = !checking ? lookup.keys : undefined
  function save(next: Settings) {
    const others = preferences.current().filter((s) => s.id !== id)
    const error = preferences.save(next.deferred.length || next.filter ? [...others, next] : others)
    warn(error)
    return !error
  }
  const stamps = new Set(settings.deferred)
  const date = (key: string) => settings.dates?.[keys?.get(key) ?? '']
  return {
    filter,
    day,
    date,
    issue: !checking && !keys ? 'Deferral is unavailable. All concerns stay in review.' : issue,
    ready: !!keys,
    loading: !!stamps.size && checking,
    remembered: !!settings.filter,
    remember: (on: boolean) => save({ ...settings, filter: on ? filter : undefined }),
    reset: () => {
      if (!save({ ...settings, filter: undefined })) return false
      set('all')
      return true
    },
    apply: (f: Filter) => {
      if (settings.filter && !save({ ...settings, filter: f })) return false
      set(f)
      return true
    },
    deferred: (key: string) => {
      const due = date(key)
      return stamps.has(keys?.get(key) ?? '') && (!due || due > day)
    },
    toggle: (key: string, postpone: boolean, until = '') => {
      const stamp = keys?.get(key)
      if (!stamp || (until && (!valid(until) || until <= day))) return false
      const current = new Set(Array.from(keys!.values()).filter((v) => stamps.has(v)))
      if (postpone) current.add(stamp)
      else current.delete(stamp)
      const dates = { ...settings.dates }
      if (postpone && until) dates[stamp] = until
      else delete dates[stamp]
      const saved = save({
        ...settings,
        dates,
        deferred: [...current],
        filter: !postpone && settings.filter ? 'all' : settings.filter,
      })
      if (saved && !postpone) set('all')
      return saved
    },
  }
}
