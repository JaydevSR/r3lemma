import type { SendMode } from '../conversation/sendKeys'

export type Keys = Partial<Record<string, string>>
export type Area = 'Everywhere' | 'Project' | 'Conversation' | 'Project tree'
export function commandArea(id: string): Area {
  if (
    ['findDiscussion', 'challenge', 'outline', 'readingView', 'addSource', 'parkDraft', 'prompts'].includes(
      id,
    )
  )
    return 'Conversation'
  if (id === 'addSection') return 'Project tree'
  if (
    [
      'backup',
      'export',
      'review',
      'runs',
      'usage',
      'checklists',
      'compareAnswers',
      'Project tree',
      'Knowledge graph',
      'References',
      'Conversation',
    ].includes(id)
  )
    return 'Project'
  return 'Everywhere'
}

export function areasOverlap(a: Area, b: Area) {
  return a === b || [a, b].some((area) => area === 'Everywhere' || area === 'Project')
}

export function captureKey(e: KeyboardEvent, mac: boolean) {
  if (
    e.isComposing ||
    e.keyCode === 229 ||
    e.key === 'Dead' ||
    e.key === 'Process' ||
    e.getModifierState?.('AltGraph') ||
    ['Control', 'Meta', 'Alt', 'Shift', 'AltGraph'].includes(e.key)
  )
    return
  const mod = mac ? e.metaKey : e.ctrlKey
  if ((e.altKey && mod) || (mac ? e.ctrlKey : e.metaKey)) return ''
  const key = e.key.startsWith('Arrow') ? e.key.slice(5) : e.key.length === 1 ? e.key.toUpperCase() : e.key
  return (mod ? 'CmdOrCtrl+' : e.altKey ? 'Alt+' : '') + (e.shiftKey ? 'Shift+' : '') + key
}

export function supportedKey(key: string) {
  if (!key || /^Alt\+(Left|Right)$/.test(key) || /^(Shift\+)?F[126789]$/.test(key)) return true
  if (!/^CmdOrCtrl\+(Shift\+)?([A-Z]|,|Enter)$/.test(key)) return false
  // Leave native text operations, accessibility and system/window commands alone.
  return !/^[ACDHMPQRSUVWXYZ]$/.test(key.split('+').at(-1)!) && key !== 'CmdOrCtrl+Shift+Enter'
}

export function bindingIssue(
  id: string,
  key: string,
  keys: Keys,
  mode: SendMode,
  label: (id: string) => string,
) {
  if (!key) return ''
  if (!supportedKey(key))
    return 'Reserved or unsupported shortcut. Try a modified letter or F6–F9. Editing, system and accessibility shortcuts are protected.'
  const area = commandArea(id)
  if (key === 'CmdOrCtrl+Enter' && mode !== 'enter' && areasOverlap(area, 'Conversation'))
    return 'Conflicts with Send question in Conversation. Change the Send shortcut first.'
  for (const [other, choice] of Object.entries(keys)) {
    if (other !== id && key === choice && areasOverlap(area, commandArea(other)))
      return (
        'Conflicts with ' +
        label(other) +
        ' (' +
        commandArea(other) +
        ') in ' +
        area +
        '. Clear or change that shortcut first.'
      )
  }
  return ''
}

export function showKey(key: string, mac: boolean, aria = false) {
  return key
    .replace('CmdOrCtrl+', aria ? (mac ? 'Meta+' : 'Control+') : mac ? '⌘' : 'Ctrl+')
    .replace(/\+(Left|Right)$/, aria ? '+Arrow$1' : '+$1')
}
