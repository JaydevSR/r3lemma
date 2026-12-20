import { deviceSetting, record } from '../desktop/device'

export type Template = { id: string; name: string; text: string }
export const examples: Template[] = [
  {
    id: 'units',
    name: 'Check units',
    text: 'Check the units of {{quantity}}. I expect {{units}}. Show any inconsistent steps and distinguish assumptions from the supplied data.',
  },
  {
    id: 'challenge',
    name: 'Challenge this assumption',
    text: 'Challenge this assumption using the available evidence. Give a counterexample and one test that could distinguish alternatives.\n\n{{quote}}',
  },
  {
    id: 'reproduce',
    name: 'Reproduce a result',
    text: 'List the inputs and steps needed to reproduce this result. Identify anything missing before calculating.\n\n{{quote}}',
  },
]
export const slashEnabled = deviceSetting('slash', true, (raw) => raw === true)
export const templates = deviceSetting<Template[]>('prompts', [], (raw) => {
  if (!Array.isArray(raw)) return []
  const valid: Template[] = []
  for (const entry of raw) {
    const { id, name, text } = record(entry)
    if (
      typeof id !== 'string' ||
      !/^[a-zA-Z0-9-]{1,60}$/.test(id) ||
      typeof name !== 'string' ||
      typeof text !== 'string' ||
      !name.trim() ||
      name.length > 60 ||
      !text.trim() ||
      text.length > 16000 ||
      [...valid, ...examples].some((t) => t.id === id || t.name.toLowerCase() === name.trim().toLowerCase())
    )
      continue
    valid.push({ id, name: name.trim(), text })
  }
  return valid
})
export function promptList(personal: Template[]) {
  return [...examples, ...personal].map((entry) => ({
    ...entry,
    slug: examples.includes(entry) ? entry.id : entry.name.toLowerCase().replace(/\s+/gu, '-'),
  }))
}
export function renderPrompt(text: string, values: Map<string, string>) {
  const fields = new Set<string>()
  const token = /\{\{([^{}\r\n]{1,64})\}\}/g
  const rest = text.replace(token, '')
  const malformed = rest.includes('{{') || rest.includes('}}')
  let unresolved = malformed
  const rendered = text.replace(token, (match: string, label: string) => {
    const key = label.trim()
    fields.add(key)
    if (!values.has(key)) {
      unresolved = true
      return match
    }
    return values.get(key)!
  })
  return { rendered, fields: [...fields], unresolved, malformed }
}
