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
  const selection = window.getSelection()
  if (!selection || selection.rangeCount !== 1 || selection.isCollapsed || node.textContent !== text) return
  const range = selection.getRangeAt(0)
  if (!node.contains(range.commonAncestorContainer)) return
  const prefix = document.createRange()
  prefix.selectNodeContents(node)
  prefix.setEnd(range.startContainer, range.startOffset)
  const start = prefix.toString().length
  const quote = range.toString()
  if (text.slice(start, start + quote.length) !== quote) return
  return passageAt(text, run, start, start + quote.length)
}

// Map through text nodes so highlighting and other inline markup preserve offsets.
export function textRange(node: HTMLElement, start: number, end: number) {
  if (start < 0 || end <= start) return
  const range = document.createRange()
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT)
  let offset = 0
  for (let current = walker.nextNode(); current; current = walker.nextNode()) {
    const next = offset + (current.nodeValue?.length ?? 0)
    if (start >= offset && start < next) range.setStart(current, start - offset)
    if (end <= next) {
      range.setEnd(current, end - offset)
      return range
    }
    offset = next
  }
}

export function selectRange(node: HTMLElement, start: number, quote: string) {
  const range = textRange(node, start, start + quote.length)
  if (!range || range.toString() !== quote) return false
  node.focus({ preventScroll: true })
  const selection = window.getSelection()
  selection?.removeAllRanges()
  selection?.addRange(range)
  node.dispatchEvent(new Event('mouseup', { bubbles: true }))
  const scroller = node.closest('.discussion-log')
  if (scroller) {
    const rect = range.getBoundingClientRect()
    const frame = scroller.getBoundingClientRect()
    if (rect.top < frame.top || rect.bottom > frame.bottom)
      scroller.scrollTop += rect.top - frame.top - frame.height / 3
  }
  return true
}
