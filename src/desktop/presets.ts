import { deviceSetting, record } from './device'
import { standard, parseDisplay, type Display } from './layout'

export type NamedDisplay = { name: string; values: Display }
export type PersonalDisplay = NamedDisplay & { original: Display }
export const builtins: NamedDisplay[] = [
  {
    name: 'Reading',
    values: {
      ...standard,
      size: 19,
      width: 720,
      pane: 220,
      folders: false,
      more: ['backup', 'export', 'restore', 'import'],
    },
  },
  {
    name: 'Writing',
    values: { ...standard, size: 17, width: 900, pane: 250, compact: true, more: ['backup', 'restore'] },
  },
  {
    name: 'Review',
    values: { ...standard, size: 15, width: 1200, pane: 300, contrast: true, compact: true },
  },
]
export function validName(name: unknown): name is string {
  return (
    typeof name === 'string' &&
    name.length > 0 &&
    name.length <= 48 &&
    name === name.trim() &&
    !/[<>\u0000-\u001f]/.test(name)
  )
}
export const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
export function portableName(name: unknown): name is string {
  return validName(name) && !/[\\/:\u007f-\u009f]/.test(name)
}
export function readPortable(input: unknown): NamedDisplay {
  const raw = record(input)
  const values = parseDisplay(raw.values)
  if (raw.version !== 1 || !portableName(raw.name) || !values || Object.keys(raw).length !== 3)
    throw Error('Unsupported preset. Choose a version 1 file containing only display values.')
  return { name: raw.name, values }
}
export const personal = deviceSetting<PersonalDisplay[]>('presets', [], (raw) => {
  if (!Array.isArray(raw)) return []
  const valid: PersonalDisplay[] = []
  for (const entry of raw) {
    const row = record(entry)
    const name = row.name,
      values = parseDisplay(row.values),
      original = parseDisplay(row.original)
    if (
      !validName(name) ||
      !values ||
      !original ||
      [...builtins, ...valid].some((p) => sameName(p.name, name))
    )
      continue
    valid.push({ name, values, original })
  }
  return valid
})
