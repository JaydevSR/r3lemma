export type SendMode = 'enter' | 'multiline' | 'modifier'
export const sendModes = ['enter', 'multiline', 'modifier'] as const
export function needsModifier(mode: SendMode, text: string) {
  return mode === 'modifier' || (mode === 'multiline' && /[\r\n]/.test(text))
}

export function sendKey(mode: SendMode, text: string, mac: boolean) {
  return needsModifier(mode, text) ? (mac ? '⌘+Enter' : 'Ctrl+Enter') : 'Enter'
}

export function sendsOnEnter(
  mode: SendMode,
  text: string,
  mac: boolean,
  event: Pick<KeyboardEvent, 'shiftKey' | 'ctrlKey' | 'metaKey' | 'altKey'>,
) {
  if (event.shiftKey || event.altKey || (mac ? event.ctrlKey : event.metaKey)) return false
  return !needsModifier(mode, text) || Boolean(mac ? event.metaKey : event.ctrlKey)
}
