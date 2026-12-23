import type { Item } from './model'
import type { Dependency } from './review'

// Original quotes are provenance, including the link back to a recorded answer.
// Track edits separately, using a saved passage ID (or a manual dependency ID).
type Passage = NonNullable<Item['passages']>[number]
type Quotation = Passage | Dependency
function quotationId(item: Item, q: Quotation) {
  if ('turnId' in q) return q.id
  return item.passages?.find((p) => p.dependencies.includes(q.id))?.id ?? q.id
}

export function draftQuote(item: Item, q: Quotation) {
  const id = quotationId(item, q)
  return item.passageEdits?.find((edit) => edit.id === id)?.text ?? q.quote
}

function unique(text: string, quote: string) {
  const index = text.indexOf(quote)
  return index >= 0 && text.indexOf(quote, index + 1) < 0
}

// Never infer a replacement from the order of paragraphs. Only a unique
// passage with unchanged surrounding text can be mapped to a new wording.
function replacement(before: string, after: string, quote: string) {
  if (!unique(before, quote)) return
  const start = before.indexOf(quote)
  const left = before.slice(0, start)
  const right = before.slice(start + quote.length)
  // A number may have been extended in place (1 → 10). Otherwise leave
  // the quote alone when somebody adds independent words around it.
  if (after.includes(quote)) {
    if (!unique(after, quote)) return
    const at = after.indexOf(quote)
    const tail = after.slice(at + quote.length)
    if (!/\d$/.test(quote) || !/^[.,]?\d/.test(tail) || right.startsWith(tail[0])) return
  }
  const normalize = (s: string) => s.trim().replace(/\s+/g, ' ')
  if (normalize(left + right) === normalize(after)) return ''
  if (!after.startsWith(left) || !after.endsWith(right) || left.length + right.length > after.length) return
  const text = after.slice(start, after.length - right.length).trim()
  if (text && unique(after, text)) return text
}

export function trackPassageEdits(previous: Item, next: Item) {
  if (next.kind !== 'Section' || previous.summary === next.summary) return
  if ((next.passages?.length ?? 0) > (previous.passages?.length ?? 0)) return
  const edits = new Map(previous.passageEdits?.map((edit) => [edit.id, edit.text]))
  const passages = previous.passages ?? []
  const saved = new Set(passages.flatMap((p) => p.dependencies))
  const quotes = [...passages, ...(previous.assessment?.inputs ?? []).filter((d) => !saved.has(d.id))]
  for (const q of quotes) {
    if (!q.quote) continue
    const id = quotationId(previous, q)
    const wording = draftQuote(previous, q)
    if (!wording) {
      if (unique(next.summary, q.quote)) edits.delete(id)
      continue
    }
    const changed = replacement(previous.summary, next.summary, wording)
    if (changed === q.quote) edits.delete(id)
    else if (changed !== undefined) edits.set(id, changed)
  }
  if (edits.size) next.passageEdits = Array.from(edits, ([id, text]) => ({ id, text }))
  else delete next.passageEdits
}

// Keep existing passage keys readable across upgrades. Two answers with
// identical wording and source locators can still be distinct draft passages.
export function targetKey(item: Item, quote: string, locator: string, edge?: string) {
  const legacy = JSON.stringify([item.id, item.kind === 'Section' ? [quote, locator || edge] : ''])
  const passage = edge && item.passages?.find((p) => p.dependencies.includes(edge))
  if (!passage || item.reviewLog?.some((r) => r.passage === legacy)) return legacy
  return JSON.stringify([item.id, 'passage', passage.id])
}

export function decisionQuote(item: Item, key: string) {
  if (item.kind !== 'Section' || !key) return
  const d = item.assessment?.inputs.find((d) => d.quote && targetKey(item, d.quote, d.locator, d.id) === key)
  if (!d) return
  const quote = draftQuote(item, d)
  if (quote && unique(item.summary, quote)) return quote
}
