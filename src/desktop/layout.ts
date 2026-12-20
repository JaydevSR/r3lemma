import { useState, useEffect, useSyncExternalStore } from 'react'
import { deviceSetting, record } from './device'
import { reading, sizes, widths, type Reading } from './reading'
import type { Project } from '../platform/desktop'

export const secondary = ['create', 'import', 'restore', 'backup', 'export'] as const
export type Secondary = (typeof secondary)[number]
export type Display = Reading & {
  version: 1
  theme: 'system' | 'light' | 'dark'
  pane: number
  compact: boolean
  folders: boolean
  more: Secondary[]
}
export const standard: Display = {
  version: 1,
  ...reading.fallback,
  theme: 'system',
  pane: 240,
  compact: false,
  folders: true,
  more: [],
}

export function parseDisplay(input: unknown): Display | undefined {
  const v = record(input)
  if (
    v.version !== 1 ||
    Object.keys(v).some((k) => !Object.hasOwn(standard, k)) ||
    !sizes.some((s) => s === v.size) ||
    !widths.some((w) => w === v.width) ||
    typeof v.contrast !== 'boolean' ||
    !['system', 'dark', 'light'].some((t) => t === v.theme) ||
    typeof v.pane !== 'number' ||
    !Number.isInteger(v.pane) ||
    v.pane < 210 ||
    v.pane > 480 ||
    typeof v.compact !== 'boolean' ||
    typeof v.folders !== 'boolean' ||
    !Array.isArray(v.more) ||
    !v.more.every((id) => secondary.includes(id)) ||
    new Set(v.more).size !== v.more.length
  )
    return
  return { ...v, more: [...v.more] } as Display
}
function previous(): Display {
  const initial = { ...standard, ...reading.current() }
  try {
    const theme = localStorage.getItem('research-theme')
    if (theme === 'dark' || theme === 'light') initial.theme = theme
    const width = Number(localStorage.getItem('projects-width'))
    if (width >= 210 && width <= 480) initial.pane = Math.round(width)
  } catch {
    /* Storage can be disabled. */
  }
  return initial
}
export const display = deviceSetting<Display>('display', previous(), (v) => parseDisplay(v) ?? standard)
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
    return p.journal.threads.some(
      (t) => t.id === choice.target && !p.journal.organization.hidden.includes(t.id),
    )
      ? choice
      : fallback
  const item = p.document.items.find((i) => i.id === choice.target)
  if (
    !item ||
    (choice.tab === 0 && item.kind !== 'Section') ||
    (choice.tab === 2 && item.kind !== 'Reference')
  )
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
