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

// Each question and original answer is a single, literal text node. Resolve
// the line using the browser's real layout, including blank lines and Unicode.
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

// Two compared replies have independent scrollports. Preserve the same
// character at the top even when they move from columns to a vertical stack.
export function followText(port: HTMLElement) {
  const node = port.firstChild
  if (!(node instanceof Text) || !node.length) return
  const top = () => port.getBoundingClientRect().top + port.clientTop
  let last = port.scrollTop,
    offset = 0,
    y = 0
  function remember() {
    if (!(node instanceof Text) || Math.abs(port.scrollTop - last) < 0.5) return
    last = port.scrollTop
    offset = firstLine(node, top())
    y = (lineTop(node, offset) ?? top()) - top()
  }
  const observer = new ResizeObserver(() => {
    if (offset > 0) port.scrollTop += (lineTop(node, offset) ?? top() + y) - top() - y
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
    const text = element.firstChild
    if (!(text instanceof Text) || !text.length || rect.bottom <= frame.top || rect.top >= frame.bottom) continue
    const low = rect.top < frame.top ? firstLine(text, frame.top) : 0
    const top = lineTop(text, low)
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
  const node = article.querySelector(
    line.kind === 'answer' ? '.answer[data-run="' + CSS.escape(line.run ?? '') + '"]' : '.turn-question',
  )?.firstChild
  const top =
    line.kind === 'turn'
      ? article.getBoundingClientRect().top
      : node instanceof Text && line.offset < node.length
        ? lineTop(node, line.offset)
        : undefined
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
  // Keep the original text position through a continuous panel drag. Re-taking
  // a new first character after each resize would slowly drift across a paragraph.
  const moved = () => {
    if (Math.abs(list.scrollTop - last) > 0.5) remember()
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
    const clamped =
      last > list.scrollHeight - list.clientHeight && list.scrollTop >= list.scrollHeight - list.clientHeight - 1
    if ((!clamped && Math.abs(list.scrollTop - last) > 0.5) || !restoreLine(list, lines.get(key))) remember()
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
