import { useLayoutEffect, useRef, useState } from 'react'
import type { PageInfo, PdfHit } from './pdfSession'
import type { TextRange } from './table'

type Choice = TextRange & { direction: 'forward' | 'backward' | 'none' }
export type View = { info: PageInfo; zoom: number | 'fit'; hit?: PdfHit }
const empty: Choice = { start: 0, end: 0, direction: 'none' }

function offset(layer: HTMLElement, range: Range, edge: 'start' | 'end') {
  const node = edge === 'start' ? range.startContainer : range.endContainer
  const position = edge === 'start' ? range.startOffset : range.endOffset
  const parent = node.nodeType === Node.TEXT_NODE ? node.parentElement : (node as HTMLElement)
  const run = parent?.closest<HTMLElement>('[data-start]')
  if (run && run.contains(node)) {
    const start = Number(run.dataset.start)
    return start + (node === run ? (position ? run.textContent!.length : 0) : position)
  }
  // WebView2 can end a drag between two spans. In that case the DOM offset
  // counts children. Use the actual selected runs, even when their text repeats.
  const runs = layer.querySelectorAll<HTMLElement>('[data-start]')
  for (let i = 0; i < runs.length; i++) {
    const selected = runs[edge === 'start' ? i : runs.length - 1 - i]
    if (range.intersectsNode(selected))
      return Number(selected.dataset.start) + (edge === 'start' ? 0 : selected.textContent!.length)
  }
}

function highlighted(info: PageInfo, choice: Choice) {
  const layer = info.overlay
  if (!layer || choice.end <= choice.start) return
  let active: Range | undefined
  for (const element of layer.querySelectorAll<HTMLElement>('[data-start]')) {
    const node = element.firstChild
    if (!node || node.nodeType !== Node.TEXT_NODE) continue
    const start = Number(element.dataset.start)
    if (start >= choice.end) break
    const end = start + node.textContent!.length
    if (end <= choice.start) continue
    if (!active) {
      active = document.createRange()
      active.setStart(node, Math.max(0, choice.start - start))
    }
    active.setEnd(node, Math.min(end, choice.end) - start)
  }
  return active
}

function showText(text: HTMLTextAreaElement, index: number) {
  // Native setSelectionRange doesn't always reveal a match below wrapped lines.
  const box = document.createElement('div')
  const css = getComputedStyle(text)
  Object.assign(box.style, {
    position: 'fixed',
    visibility: 'hidden',
    left: '0',
    top: '0',
    font: css.font,
    width: text.clientWidth + 'px',
    boxSizing: 'border-box',
    padding: css.padding,
    whiteSpace: 'pre-wrap',
    overflowWrap: 'break-word',
  })
  box.textContent = text.value.slice(0, index) + '\u200b'
  document.body.append(box)
  text.scrollTop = box.offsetHeight - text.clientHeight / 2
  box.remove()
}

function reveal(viewport: HTMLElement, range: Range) {
  const outer = viewport.getBoundingClientRect()
  const inner = range.getClientRects()[0]
  if (!inner) return
  const dx = inner.left - outer.left,
    dy = inner.top - outer.top
  if (dx < 0 || dx + inner.width > viewport.clientWidth)
    viewport.scrollLeft += dx - Math.max(8, (viewport.clientWidth - inner.width) / 2)
  if (dy < 0 || dy + inner.height > viewport.clientHeight) viewport.scrollTop += dy - viewport.clientHeight / 3
}

// The textarea, the rendered runs and the native page all share the same
// canonical string. Keep offsets, including direction, across zoom and review.
export function usePdfPage(view?: View) {
  const image = useRef<HTMLDivElement>(null)
  const paper = useRef<HTMLDivElement>(null)
  const text = useRef<HTMLTextAreaElement>(null)
  const prior = useRef<PageInfo>(undefined)
  const last = useRef(empty)
  const sync = useRef<() => void>(undefined)
  const [selection, show] = useState<Choice>(empty)
  useLayoutEffect(() => {
    const port = image.current,
      host = paper.current,
      field = text.current
    if (!view || !port || !host) {
      prior.current = undefined
      last.current = empty
      show(empty)
      return
    }
    const { info, zoom, hit } = view
    const same = prior.current?.page === info.page && prior.current.text === info.text
    prior.current = info
    const cx = (port.scrollLeft + port.clientWidth / 2) / port.scrollWidth
    const cy = (port.scrollTop + port.clientHeight / 2) / port.scrollHeight
    const layer = info.overlay
    const nodes: HTMLElement[] = [info.canvas]
    if (layer) nodes.push(layer)
    host.replaceChildren(...nodes)
    host.style.width = info.canvas.style.width
    host.style.height = info.canvas.style.height
    function fit() {
      if (port && host)
        host.style.zoom =
          zoom === 'fit'
            ? String(
                Math.min(
                  1.5,
                  Math.max(1, port.clientWidth - 24) / parseFloat(info.canvas.style.width),
                  Math.max(1, port.clientHeight - 24) / parseFloat(info.canvas.style.height),
                ),
              )
            : '1'
    }
    fit()
    const size = new ResizeObserver(fit)
    size.observe(port)
    if (!same) port.scrollTo(0, 0)
    else port.scrollTo(cx * port.scrollWidth - port.clientWidth / 2, cy * port.scrollHeight - port.clientHeight / 2)
    function update(choice: Choice, fromText: boolean) {
      last.current = choice
      show(choice)
      const range = highlighted(info, choice)
      CSS.highlights?.delete('pdf-passage')
      if (range && typeof Highlight !== 'undefined') {
        CSS.highlights?.set('pdf-passage', new Highlight(range))
        if (fromText && port) reveal(port, range)
      }
    }
    const active: Choice = hit
      ? { start: hit.start, end: hit.end, direction: 'forward' }
      : same
        ? last.current
        : empty
    if (field) {
      field.setSelectionRange(active.start, active.end, active.direction)
      if (hit) {
        field.focus({ preventScroll: true })
        showText(field, active.start)
      } else if (!same) field.scrollTop = 0
    }
    update(active, !!hit)
    function fromField() {
      if (field === document.activeElement) read()
    }
    function read() {
      if (!field || field.value !== info.text) return
      const { selectionStart: start, selectionEnd: end, selectionDirection: direction } = field
      if (start !== last.current.start || end !== last.current.end || direction !== last.current.direction)
        update({ start, end, direction }, true)
    }
    function fromPage() {
      const native = window.getSelection()
      if (!native?.rangeCount || !layer) return
      const range = native.getRangeAt(0)
      if (range.collapsed || !layer.contains(range.startContainer) || !layer.contains(range.endContainer)) return
      const start = offset(layer, range, 'start')
      const end = offset(layer, range, 'end')
      if (start === undefined || end === undefined || start >= end) return
      const direction =
        native.anchorNode === range.startContainer && native.anchorOffset === range.startOffset
          ? 'forward'
          : 'backward'
      update({ start, end, direction }, false)
      if (field) field.setSelectionRange(start, end, direction)
    }
    function clear() {
      update(empty, false)
      field?.setSelectionRange(0, 0)
    }
    sync.current = read
    layer?.addEventListener('pointerdown', clear)
    document.addEventListener('selectionchange', fromPage)
    field?.addEventListener('selectionchange', fromField)
    field?.addEventListener('select', fromField)
    return () => {
      sync.current = undefined
      size.disconnect()
      CSS.highlights?.delete('pdf-passage')
      layer?.removeEventListener('pointerdown', clear)
      document.removeEventListener('selectionchange', fromPage)
      field?.removeEventListener('selectionchange', fromField)
      field?.removeEventListener('select', fromField)
    }
  }, [view])
  return { image, paper, text, selection, readSelection: () => sync.current?.() }
}
