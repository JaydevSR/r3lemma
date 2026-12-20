// Completion must begin with a typed marker in the active, editable question.
// A paste, replacement, cursor movement or composition ends that session.
export type Trigger = { kind: 'source' | 'prompt'; start: number; end: number; text: string; query: string }
export function completionAfter(
  prev: Trigger | undefined,
  text: string,
  end: number,
  e: InputEvent,
  sources: boolean,
  prompts = false,
): Trigger | undefined {
  if (e.isComposing || e.inputType !== 'insertText' || !e.data || [...e.data].length !== 1) return
  const at = end - e.data.length
  if (at < 0 || text.slice(at, end) !== e.data || text.slice(end).match(/^\S/)) return
  const prefix = text.slice(0, at)
  if (e.data === '@' && sources) {
    // A standalone line starting with @ is common in BibTeX and Julia.
    const line = prefix.split('\n').at(-1)!
    if (!/\S\s+$/u.test(line) || /[`$\\{}=]/.test(line)) return
    return { start: at, end, text, query: '', kind: 'source' }
  }
  if (e.data === '/' && prompts && at === 0) return { start: 0, end, text, query: '', kind: 'prompt' }
  if (!prev || prev.end !== at || prefix + text.slice(end) !== prev.text) return
  const query = text.slice(prev.start + 1, end)
  if (!/^[\p{L}\p{M}\d_-]+$/u.test(query)) return
  if (
    prev.kind === 'source' &&
    (!sources ||
      /^(?:test(set)?|assert|time|show|inbounds|views|simd|threads|article|book|misc|inproceedings)$/i.test(
        query,
      ))
  )
    return
  return { ...prev, end, text, query }
}

export type Completion = { id: string; label: string; detail: string }
export const matchesWords = (query: string, text: string) =>
  query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.toLowerCase().includes(word))
