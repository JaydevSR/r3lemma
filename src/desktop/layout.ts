import { useState, useEffect, useSyncExternalStore } from 'react'
import { deviceSetting, record } from './device'
import { previous, readDisplay, type Display } from '../preferences'
import type { Project } from '../platform/desktop'
export { parseDisplay, secondary, standard, type Display, type Secondary } from '../preferences'

export const display = deviceSetting<Display>('display', previous(), readDisplay)
export function updateDisplay(changes: Partial<Display>) {
  return display.save({ ...display.current(), ...changes })
}

// Preview is per-window and separate from the durable layout. No temporary
// values are written if the window closes before Apply.
let sample: Display | undefined
const listeners = new Set<() => void>()
export function previewDisplay(value?: Display) {
  sample = value
  for (const notify of listeners) notify()
}
function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}
export function useDisplay() {
  const saved = display.useValue()
  return useSyncExternalStore(subscribe, () => sample) ?? saved
}

export type Position = { tab: number; target?: string }
export const reopen = deviceSetting<Record<string, Position>>('reopen', {}, (raw) =>
  Object.fromEntries(
    Object.entries(record(raw)).flatMap(([id, entry]) => {
      const v = record(entry)
      return typeof v.tab === 'number' &&
        [0, 1, 2, 3].includes(v.tab) &&
        (v.target === undefined || typeof v.target === 'string')
        ? [[id, { tab: v.tab, target: v.target }]]
        : []
    }),
  ),
)
export function initialView(p: Project): Position {
  const fallback = { tab: p.journal.turns.length ? 3 : 0 }
  const choice = reopen.current()[p.id]
  if (!choice) return fallback
  if (!choice.target) return choice
  if (choice.tab === 3)
    return p.journal.threads.some((t) => t.id === choice.target && !p.journal.organization.hidden.includes(t.id))
      ? choice
      : fallback
  const item = p.document.items.find((i) => i.id === choice.target)
  if (!item || (choice.tab === 0 && item.kind !== 'Section') || (choice.tab === 2 && item.kind !== 'Reference'))
    return fallback
  return choice
}

export function useRememberView(id: string, tab: number, target?: string) {
  const prefs = reopen.useValue()
  const [message, warn] = useState('')
  useEffect(() => {
    const saved = prefs[id]
    if (saved && (saved.tab !== tab || saved.target !== target))
      warn(reopen.save({ ...prefs, [id]: { tab, target } }))
    else warn('')
  }, [id, tab, target, prefs])
  return message
}
