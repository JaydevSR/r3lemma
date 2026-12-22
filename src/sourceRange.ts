// Text displayed by RichText omits Markdown punctuation and includes MathML.
// Keep the original in memory, never reconstruct it from rendered glyphs.
export const sources = new WeakMap<Element, string>()

function root(node: HTMLElement) {
  if (sources.has(node)) return node
  const child = node.firstElementChild
  if (child instanceof HTMLElement && sources.has(child)) return child
}

export function sourceText(node?: HTMLElement | null) {
  if (!node) return ''
  return sources.get(root(node) ?? node) ?? node.textContent ?? ''
}

export function leaves(node: HTMLElement) {
  return root(node)?.querySelectorAll<HTMLElement>('[data-start][data-end]')
}

// Selections made by Find or the source reader can start inside a delimiter
// or a formula. Keep that exact range even when highlighting a whole glyph.
const chosen = new WeakMap<Range, { start: number; end: number }>()

export function sourceRange(node: HTMLElement, strict = false) {
  const selection = window.getSelection()
  if (!selection || selection.rangeCount !== 1 || selection.isCollapsed) return
  const range = selection.getRangeAt(0)
  if (!node.contains(range.commonAncestorContainer)) return
  if (chosen.has(range)) return chosen.get(range)
  const rich = root(node)
  if (!rich) {
    const prefix = document.createRange()
    prefix.selectNodeContents(node)
    prefix.setEnd(range.startContainer, range.startOffset)
    const start = prefix.toString().length
    return { start, end: start + range.toString().length }
  }
  function offset(container: Node, at: number, end: boolean) {
    const element = container instanceof Element ? container : container.parentElement
    let leaf = element?.closest<HTMLElement>('[data-start]')
    if (leaf) {
      const start = Number(leaf.dataset.start),
        stop = Number(leaf.dataset.end)
      if (leaf.dataset.formula && strict) return
      if (container === leaf) return at ? stop : start
      if (container instanceof Text && container.parentElement === leaf && container.length === stop - start)
        return start + at
      return end ? stop : start
    }
    if (container === node || container === rich) {
      if (at === 0) return 0
      if (at === container.childNodes.length) return sourceText(node).length
    }
    // Browser selections can end between two elements instead of in text.
    const child = container.childNodes[at - Number(end)]
    if (child instanceof HTMLElement) {
      leaf = child.matches('[data-start]')
        ? child
        : Array.from(child.querySelectorAll<HTMLElement>('[data-start]')).at(end ? -1 : 0)
      if (leaf) return Number(end ? leaf.dataset.end : leaf.dataset.start)
    }
  }
  const start = offset(range.startContainer, range.startOffset, false)
  const end = offset(range.endContainer, range.endOffset, true)
  if (start != null && end != null && start < end) return { start, end }
}

export function textRange(node: HTMLElement, start: number, end: number) {
  if (start < 0 || end <= start) return
  const range = document.createRange()
  const spans = leaves(node)
  if (!spans) {
    const text = node.firstChild
    if (!(text instanceof Text) || end > text.length) return
    range.setStart(text, start)
    range.setEnd(text, end)
    return range
  }
  const items = Array.from(spans)
  const first = items.find((el) => Number(el.dataset.end) > start)
  const last = items.reverse().find((el) => Number(el.dataset.start) < end)
  if (!first || !last || Number(first.dataset.start) > Number(last.dataset.start)) return
  function boundary(el: HTMLElement, at: number, after: boolean) {
    const from = Number(el.dataset.start),
      to = Number(el.dataset.end)
    const child = el.firstChild
    if (!el.dataset.formula && child instanceof Text && child.length === to - from) {
      if (after) range.setEnd(child, Math.min(at, to) - from)
      else range.setStart(child, Math.max(at, from) - from)
    } else if (after) range.setEndAfter(el)
    else range.setStartBefore(el)
  }
  boundary(first, start, false)
  boundary(last, end, true)
  chosen.set(range, { start, end })
  return range
}
