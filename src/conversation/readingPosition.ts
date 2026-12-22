import { leaves } from '../sourceRange'

// A pixel offset in the device registry is useful across restarts. Inside a
// window, additionally remember the exact line so reflow can keep it in place.
// No question or answer text is duplicated or written to the project.
export type ReadingLine = {
  turn: string
  kind: 'answer' | 'question' | 'turn'
  run?: string
  offset: number
  y: number
}

// Resolve a text line using the browser's real layout, including Unicode.
function lineTop(text: Text, offset: number) {
  const range = document.createRange()
  range.setStart(text, offset)
  range.collapse(true)
  return range.getClientRects()[0]?.top
}

function firstLine(text: Text, top: number) {
  let low = 0,
    high = text.length - 1
  while (low < high) {
    const mid = (low + high) >>> 1
    if ((lineTop(text, mid) ?? 0) < top) low = mid + 1
    else high = mid
  }
  return low
}

// A formatted paragraph can contain many runs. Locate the first visible
// run, then save an offset in the original message. Math is one unit.
function readingOffset(port: HTMLElement, top: number) {
  const spans = leaves(port)
  let low = 0,
    high = (spans?.length ?? 0) - 1
  while (spans && low < high) {
    const mid = (low + high) >>> 1
    if (spans[mid].getBoundingClientRect().bottom <= top) low = mid + 1
    else high = mid
  }
  const span = spans?.[low]
  const node = (span ?? port).firstChild
  const start = Number(span?.dataset.start ?? 0)
  return start + (node instanceof Text && !span?.dataset.formula ? firstLine(node, top) : 0)
}

function readingTop(port: HTMLElement, offset: number) {
  const spans = leaves(port)
  const span = spans && Array.from(spans).find((s) => Number(s.dataset.end) > offset)
  const node = (span ?? port).firstChild
  const at = offset - Number(span?.dataset.start ?? 0)
  return node instanceof Text && at >= 0 && at < node.length ? lineTop(node, at) : span?.getBoundingClientRect().top
}

// Two compared replies have independent scrollports. Preserve the same
// character at the top even when they move from columns to a vertical stack.
export function followText(port: HTMLElement) {
  const top = () => port.getBoundingClientRect().top + port.clientTop
  let last = port.scrollTop,
    offset = 0,
    y = 0
  function remember() {
    if (Math.abs(port.scrollTop - last) < 0.5) return
    last = port.scrollTop
    offset = readingOffset(port, top())
    y = (readingTop(port, offset) ?? top()) - top()
  }
  const observer = new ResizeObserver(() => {
    if (offset > 0) port.scrollTop += (readingTop(port, offset) ?? top() + y) - top() - y
    last = port.scrollTop
  })
  observer.observe(port)
  port.addEventListener('scroll', remember)
  return () => {
    observer.disconnect()
    port.removeEventListener('scroll', remember)
  }
}

export function visibleTurn(list: HTMLElement) {
  const turns = list.querySelectorAll<HTMLElement>('.turn[data-turn]')
  const edge = list.getBoundingClientRect().top + 8
  let start = 0,
    end = turns.length
  while (start < end) {
    const mid = (start + end) >>> 1
    if (turns[mid].getBoundingClientRect().bottom <= edge) start = mid + 1
    else end = mid
  }
  return turns[start]
}

export function readLine(list: HTMLElement): ReadingLine | undefined {
  const article = visibleTurn(list)
  const turn = article?.dataset.turn
  if (!turn) return
  const frame = list.getBoundingClientRect()
  for (const element of article.querySelectorAll<HTMLElement>('.turn-question,.answer')) {
    const rect = element.getBoundingClientRect()
    if (rect.bottom <= frame.top || rect.top >= frame.bottom) continue
    const low = readingOffset(element, frame.top)
    const top = readingTop(element, low)
    if (top === undefined) continue
    return {
      turn,
      kind: element.matches('.answer') ? 'answer' : 'question',
      run: element.dataset.run,
      offset: low,
      y: top - frame.top,
    }
  }
  return { turn, kind: 'turn', offset: 0, y: article.getBoundingClientRect().top - frame.top }
}

export function restoreLine(list: HTMLElement, line?: ReadingLine) {
  if (!line) return false
  const article = list.querySelector<HTMLElement>('[data-turn="' + CSS.escape(line.turn) + '"]')
  if (!article) return false
  const node = article.querySelector<HTMLElement>(
    line.kind === 'answer' ? '.answer[data-run="' + CSS.escape(line.run ?? '') + '"]' : '.turn-question',
  )
  const top =
    line.kind === 'turn' ? article.getBoundingClientRect().top : node ? readingTop(node, line.offset) : undefined
  if (top === undefined) return false
  list.scrollTop += top - list.getBoundingClientRect().top - line.y
  return true
}

export function followReading(list: HTMLElement, lines: Map<string, ReadingLine>, key: string) {
  let last = list.scrollTop
  const remember = () => {
    last = list.scrollTop
    const line = readLine(list)
    if (line) lines.set(key, line)
    else lines.delete(key)
  }
  remember()
  // A shorter article can clamp scrollTop before ResizeObserver fires.
  // scrollHeight and clientHeight are rounded, scrollTop can be fractional.
  function clamped() {
    const bottom = list.scrollHeight - list.clientHeight
    return last > bottom && list.scrollTop >= bottom - 2
  }
  // Keep the original text position through a continuous panel drag. Re-taking
  // a new first character after each resize would slowly drift across a paragraph.
  const moved = () => {
    if (Math.abs(list.scrollTop - last) > 0.5 && !clamped()) remember()
  }
  const column = list.querySelector<HTMLElement>('.conversation-width')!
  const size = () => [list.clientWidth, list.clientHeight, column.offsetWidth, column.offsetHeight].join('/')
  let previous = size()
  const observer = new ResizeObserver(() => {
    const next = size()
    if (next === previous) return
    previous = next
    if (list.closest('.conversation')?.querySelector('.discussion-find')) return
    // A deliberate jump or closing Find can move the viewport in the same
    // frame. Respect that move unless reflow merely clamped the old offset.
    if ((!clamped() && Math.abs(list.scrollTop - last) > 0.5) || !restoreLine(list, lines.get(key))) remember()
    last = list.scrollTop
  })
  observer.observe(list)
  observer.observe(column)
  list.addEventListener('scroll', moved)
  return () => {
    observer.disconnect()
    list.removeEventListener('scroll', moved)
  }
}
