import { useSyncExternalStore } from 'react'
import { readDevice } from '../preferences'
export { record, option } from '../preferences'

// Small, non-scientific preferences shared by the sidebar, dialogs and menu.
// Publish after a successful write so every surface agrees on a failed save.
export function deviceSetting<T>(name: string, fallback: T, parse: (raw: unknown) => T) {
  const key = 'r3lemma.' + name
  const subscribers = new Set<() => void>()
  let value = readDevice(name, fallback, parse)
  const current = () => value
  function subscribe(fn: () => void) {
    subscribers.add(fn)
    return () => {
      subscribers.delete(fn)
    }
  }
  function save(next: T) {
    try {
      const valid = parse(next)
      localStorage.setItem(key, JSON.stringify(valid))
      value = valid
    } catch {
      return 'Could not save this preference on this device. Your previous choice is still active.'
    }
    for (const fn of subscribers) fn()
    return ''
  }
  function useValue() {
    return useSyncExternalStore(subscribe, current)
  }
  return { current, save, useValue, fallback }
}
