import { useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { composingText } from '../desktop/menus'
import { completionAfter, type Completion, type Trigger } from './completion'

// Measure only while the matching menu is open. The mirror has the real
// textarea's inline measure, including soft wraps and horizontal padding.
function placeMenu(field: HTMLTextAreaElement, list: HTMLElement, start: number) {
  const rect = field.getBoundingClientRect()
  const style = getComputedStyle(field)
  const line = parseFloat(style.lineHeight) || 24
  let left = rect.left
  let top = rect.top
  if (start < 16000) {
    const mirror = document.createElement('div')
    const marker = document.createElement('span')
    mirror.setAttribute('aria-hidden', 'true')
    Object.assign(mirror.style, {
      position: 'fixed',
      visibility: 'hidden',
      pointerEvents: 'none',
      left: '0',
      top: '0',
      boxSizing: 'border-box',
      width: field.clientWidth + 'px',
      padding: style.padding,
      font: style.font,
      lineHeight: style.lineHeight,
      tabSize: style.tabSize,
      letterSpacing: style.letterSpacing,
      whiteSpace: 'pre-wrap',
      overflowWrap: 'break-word',
      wordBreak: style.wordBreak,
    })
    marker.textContent = field.value.slice(start, field.selectionEnd)
    mirror.append(field.value.slice(0, start), marker)
    document.body.append(mirror)
    const point = marker.getClientRects()[0]
    if (point) {
      left += point.left - field.scrollLeft
      top += point.top - field.scrollTop
    }
    mirror.remove()
  }
  top = Math.max(rect.top, Math.min(top, rect.bottom - line))
  const above = top - 16
  const below = innerHeight - top - line - 16
  const up = above >= Math.min(224, list.scrollHeight) || above >= below
  list.style.maxHeight = Math.max(0, Math.min(224, up ? above : below)) + 'px'
  list.style.left = Math.max(8, Math.min(innerWidth - list.offsetWidth - 8, left)) + 'px'
  list.style.top = (up ? top - list.offsetHeight - 8 : top + line + 8) + 'px'
}

export function useCompletions(
  owner: string,
  text: string,
  sources: boolean,
  rows: (t: Trigger) => Completion[],
  accept: (id: string, t: Trigger) => void,
  prompts = false,
) {
  const [trigger, set] = useState<Trigger & { owner: string }>()
  const [index, select] = useState(-1)
  const list = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const active =
    trigger?.text === text && trigger.owner === owner && (trigger?.kind === 'source' ? sources : prompts)
      ? trigger
      : undefined
  const results = active?.query ? rows(active).slice(0, 20) : []
  const shown = !!results.length
  const selected = index >= 0 && index < results.length ? index : -1
  const dismiss = () => {
    set(undefined)
    select(-1)
  }
  function change(el: HTMLTextAreaElement, event: InputEvent) {
    input.current = el
    select(-1)
    const next =
      el.selectionStart === el.selectionEnd
        ? completionAfter(active, el.value, el.selectionStart, event, sources, prompts)
        : undefined
    set(next && { ...next, owner })
  }
  function choose(id: string) {
    const field = input.current
    if (
      active &&
      field?.dataset.draft === owner &&
      field.value === active.text &&
      field.selectionStart === active.end &&
      field.selectionEnd === active.end
    )
      accept(id, active)
    dismiss()
  }
  function handle(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (!active) return false
    if (composingText(e.nativeEvent)) return false
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) {
      if (shown && e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault()
        dismiss()
        return true
      }
      return false
    }
    if (e.currentTarget.selectionStart !== active.end || e.currentTarget.selectionEnd !== active.end) {
      dismiss()
      return false
    }
    if (!shown || !['Enter', 'ArrowUp', 'ArrowDown', 'Escape'].includes(e.key)) {
      if (e.key.length !== 1) dismiss()
      return false
    }
    e.preventDefault()
    e.stopPropagation()
    if (e.key === 'Escape') dismiss()
    else if (e.key === 'Enter') {
      if (!e.repeat && results[selected]) choose(results[selected].id)
      else if (!e.repeat) dismiss()
    } else
      select(
        index < 0
          ? e.key === 'ArrowDown'
            ? 0
            : results.length - 1
          : (index + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length,
      )
    return true
  }
  useLayoutEffect(() => {
    const field = input.current,
      menu = list.current
    if (!field || !active || !menu) return
    const position = () => placeMenu(field, menu, active.start)
    position()
    const observer = new ResizeObserver(position)
    observer.observe(field)
    window.addEventListener('resize', position)
    const scroll = (e: Event) => {
      if (e.target !== menu) position()
    }
    document.addEventListener('scroll', scroll, true)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', position)
      document.removeEventListener('scroll', scroll, true)
    }
  }, [active, results.length])
  useLayoutEffect(() => {
    const current = list.current?.querySelector<HTMLElement>('[aria-selected=true]')
    if (current) current.scrollIntoView({ block: 'nearest' })
    else if (list.current) list.current.scrollTop = 0
  }, [selected, active])
  const menu =
    shown &&
    createPortal(
      <div
        className="composer-results ws-find-list ws-reveal"
        ref={list}
        id="composer-matches"
        role="listbox"
        aria-label={active?.kind === 'source' ? 'Matching project sources' : 'Matching prompts'}
      >
        {results.map((r, i) => (
          <button
            type="button"
            key={r.id}
            id={'suggestion-' + i}
            role="option"
            aria-selected={i === selected}
            tabIndex={-1}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => choose(r.id)}
          >
            <strong>{r.label}</strong>
            <small>{r.detail}</small>
          </button>
        ))}
      </div>,
      input.current?.closest('main') ?? document.body,
    )
  return {
    change,
    handle,
    dismiss,
    menu,
    attributes: {
      'aria-controls': shown ? 'composer-matches' : undefined,
      'aria-activedescendant': shown && selected >= 0 ? 'suggestion-' + selected : undefined,
      'aria-autocomplete': 'list' as const,
    },
  }
}
