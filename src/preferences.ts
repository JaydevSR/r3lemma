// Pure readers used by the blocking startup script and the live device stores.
// Legacy keys are read only as fallbacks. Loading the workspace never writes them.
export function preference(key: string) {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

export function readDevice<T>(name: string, fallback: T, parse: (raw: unknown) => T) {
  try {
    const raw = preference('r3lemma.' + name)
    return raw === null ? fallback : parse(JSON.parse(raw))
  } catch {
    return fallback
  }
}

export function record(raw: unknown): Record<string, unknown> {
  return raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
}

export function option<T extends string | number>(raw: unknown, choices: readonly T[], fallback: T) {
  return choices.includes(raw as T) ? (raw as T) : fallback
}

export const sizes = [13, 15, 17, 19, 22] as const
export const widths = [560, 720, 900, 1200] as const
export type Reading = { size: (typeof sizes)[number]; width: (typeof widths)[number]; contrast: boolean }

export const readingDefaults: Reading = { size: 15, width: 720, contrast: false }
export function parseReading(raw: unknown): Reading {
  const data = record(raw)
  return {
    size: option(data.size, sizes, 15),
    width: option(data.width, widths, 720),
    contrast: data.contrast === true,
  }
}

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
  ...readingDefaults,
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
export function previous(): Display {
  const initial = { ...standard, ...readDevice('reading', readingDefaults, parseReading) }
  const theme = preference('research-theme')
  if (theme === 'dark' || theme === 'light') initial.theme = theme
  const width = Number(preference('projects-width'))
  if (width >= 210 && width <= 480) initial.pane = Math.round(width)
  return initial
}

export const readDisplay = (v: unknown) => parseDisplay(v) ?? standard
export const browserTheme = () => (preference('research-theme') === 'light' ? 'light' : 'dark')

let resumeFeedback = 0

export function applyAppearance(theme: string, contrast: boolean) {
  const { dataset } = document.documentElement
  if (dataset.theme === theme && dataset.contrast === String(contrast)) return
  // Switching palettes changes ink and paper together. Interpolating the
  // old button colors against the new paper can briefly erase a label.
  if (dataset.theme) {
    dataset.changingPalette = ''
    cancelAnimationFrame(resumeFeedback)
    resumeFeedback = requestAnimationFrame(() => {
      resumeFeedback = requestAnimationFrame(() => {
        delete dataset.changingPalette
      })
    })
  }
  dataset.theme = theme
  dataset.contrast = String(contrast)
}
