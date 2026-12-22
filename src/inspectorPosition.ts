import { useLayoutEffect, useRef } from 'react'
import type { CommentSource } from './model'

type Location = Omit<CommentSource, 'itemId' | 'revision'>
export const lineKey = ({ field, taskId, targetId, line }: Location) =>
  JSON.stringify([field, taskId, targetId, line])

type Endpoint = { key: string; text: string; offset: number }
type Position = { top: number; key?: string; y?: number; selection?: [Endpoint, Endpoint] }

function endpoint(port: HTMLElement, node: Node | null, offset: number): Endpoint | undefined {
  if (node?.nodeType !== Node.TEXT_NODE || !port.contains(node)) return
  const key = node.parentElement?.closest<HTMLElement>('[data-ins-line]')?.dataset.insLine
  if (key) return { key, text: node.textContent ?? '', offset }
}

const lookup = (port: HTMLElement, key: string) =>
  port.querySelector<HTMLElement>('[data-ins-line="' + CSS.escape(key) + '"]')

function restoreSelection(port: HTMLElement, points: [Endpoint, Endpoint]) {
  const [a, b] = points.map((p) => {
    const span = lookup(port, p.key)?.querySelector('span')?.firstChild
    if (span?.textContent === p.text && p.offset <= p.text.length) return span
  })
  if (a && b) getSelection()?.setBaseAndExtent(a, points[0].offset, b, points[1].offset)
}

// Keep a separate reading position for each view. Saving literal endpoints
// prevents a selection from being silently transferred to a different line.
export function useInspectorPosition(tab: string, expanded: boolean) {
  const content = useRef<HTMLDivElement>(null)
  const saved = useRef(new Map<string, Position>())
  const selected = useRef<Position['selection']>(undefined)
  const visit = useRef<Location | null>(null)

  function selection() {
    const port = content.current,
      range = getSelection()
    if (!port || !range || range.isCollapsed) return
    const a = endpoint(port, range.anchorNode, range.anchorOffset),
      b = endpoint(port, range.focusNode, range.focusOffset)
    if (a && b) selected.current = [a, b]
  }
  function capture() {
    const port = content.current
    if (!port) return
    selection()
    const { top } = port.getBoundingClientRect()
    const line = Array.from(port.querySelectorAll<HTMLElement>('[data-ins-line], [data-ins-stop]')).find(
      (el) => el.getBoundingClientRect().bottom > top,
    )
    saved.current.set(tab, {
      top: port.scrollTop,
      key:
        line && line.getBoundingClientRect().top < port.getBoundingClientRect().bottom
          ? (line.dataset.insLine ?? line.dataset.insStop)
          : undefined,
      y: line && line.getBoundingClientRect().top - top,
      selection: selected.current,
    })
  }
  function pointer(target: EventTarget) {
    if (target instanceof Element && content.current?.contains(target) && !target.closest('button')) {
      selected.current = undefined
    } else selection()
  }

  useLayoutEffect(() => {
    const port = content.current
    if (!port) return
    const position = saved.current.get(tab)
    const key = position?.key
    const line =
      key && (lookup(port, key) ?? port.querySelector<HTMLElement>('[data-ins-stop="' + CSS.escape(key) + '"]'))
    const target =
      line && position?.y !== undefined
        ? port.scrollTop + line.getBoundingClientRect().top - port.getBoundingClientRect().top - position.y
        : (position?.top ?? 0)
    port.scrollTop = target
    selected.current = position?.selection
    if (selected.current && !expanded) restoreSelection(port, selected.current)
  }, [tab, expanded])

  // An explicit choice among repeated quotes is a one-off visit. It never
  // changes the comment's source revision, target ID or recorded line number.
  function focusLine() {
    const location = visit.current
    if (!location) return
    visit.current = null
    const port = location.taskId
      ? content.current?.closest('.ins-modal')?.querySelector<HTMLElement>('.ins-pane-body')
      : content.current
    const line = port && lookup(port, lineKey(location))
    if (line) {
      const source = line.closest('details')
      if (source) source.open = true
      line.scrollIntoView({ block: 'center' })
      line.querySelector<HTMLElement>('button')?.focus({ preventScroll: true })
    }
  }
  return { content, visit, capture, pointer, focusLine }
}
