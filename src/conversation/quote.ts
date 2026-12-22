import { sourceRange, sourceText, textRange } from '../sourceRange'

// The journal owns the project and parent turn. A run identifies one answer within it.
// Offsets are UTF-16 in the unrendered answer, never file byte offsets.
export type Anchor = {
  run: string | null
  start: number
  end: number
  before: string
  after: string
}
export type Passage = { quote: string; anchor: Anchor }

function insidePair(text: string, at: number) {
  return /[\ud800-\udbff]/.test(text.charAt(at - 1)) && /[\udc00-\udfff]/.test(text.charAt(at))
}

export function passageAt(text: string, run: string | null, from: number, to: number): Passage | undefined {
  const start = Math.min(from, to),
    end = Math.max(from, to)
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start < 0 ||
    end > text.length ||
    insidePair(text, start) ||
    insidePair(text, end)
  )
    return
  const quote = text.slice(start, end)
  if (!quote.trim()) return
  let left = Math.max(0, start - 32),
    right = Math.min(text.length, end + 32)
  if (insidePair(text, left)) left++
  if (insidePair(text, right)) right--
  return {
    quote,
    anchor: { run, start, end, before: text.slice(left, start), after: text.slice(end, right) },
  }
}

export function uniqueStart(text: string, needle: string) {
  const at = needle ? text.indexOf(needle) : -1
  return at !== -1 && text.indexOf(needle, at + 1) === -1 ? at : -1
}

export function locatePassage(text: string, run: string | null, quote: string, anchor?: Anchor | null) {
  if (!anchor || anchor.run !== run || !quote.trim()) return -1
  const { before, after } = anchor
  if (!before && !after && text !== quote) return -1
  const at = uniqueStart(text, before + quote + after)
  return at < 0 ? -1 : at + before.length
}

export function readPassage(node: HTMLElement, text: string, run: string | null) {
  if (sourceText(node) !== text) return
  const range = sourceRange(node)
  return range && passageAt(text, run, range.start, range.end)
}

export function selectRange(node: HTMLElement, start: number, quote: string) {
  const range = textRange(node, start, start + quote.length)
  if (!range || sourceText(node).slice(start, start + quote.length) !== quote) return false
  node.focus({ preventScroll: true })
  const selection = window.getSelection()
  selection?.removeAllRanges()
  selection?.addRange(range)
  node.dispatchEvent(new Event('mouseup', { bubbles: true }))
  const scroller = node.closest('.math-reading, .discussion-log')
  if (scroller) {
    const rect = range.getBoundingClientRect()
    const frame = scroller.getBoundingClientRect()
    if (rect.top < frame.top || rect.bottom > frame.bottom)
      scroller.scrollTop += rect.top - frame.top - frame.height / 3
  }
  return true
}
