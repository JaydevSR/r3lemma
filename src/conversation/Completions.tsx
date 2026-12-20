import { useEffect, useRef, useState } from 'react'
import { composingText } from '../desktop/menus'
import { completionAfter, type Completion, type Trigger } from './completion'

export function useCompletions(
  text: string,
  sources: boolean,
  rows: (t: Trigger) => Completion[],
  accept: (id: string, t: Trigger) => void,
  prompts = false,
) {
  const [trigger, set] = useState<Trigger>()
  const [index, select] = useState(-1)
  const list = useRef<HTMLDivElement>(null)
  const active = trigger?.text === text ? trigger : undefined
  const results = active?.query ? rows(active).slice(0, 20) : []
  const shown = !!results.length
  const dismiss = () => {
    set(undefined)
    select(-1)
  }
  function change(el: HTMLTextAreaElement, event: InputEvent) {
    select(-1)
    set(
      el.selectionStart === el.selectionEnd
        ? completionAfter(active, el.value, el.selectionStart, event, sources, prompts)
        : undefined,
    )
  }
  function choose(id: string) {
    if (active) accept(id, active)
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
      if (!e.repeat && results[index]) choose(results[index].id)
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
  useEffect(() => {
    list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' })
  }, [index])
  const menu = shown && (
    <div
      className="composer-results ws-find-list"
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
          aria-selected={i === index}
          tabIndex={-1}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => choose(r.id)}
        >
          <strong>{r.label}</strong>
          <small>{r.detail}</small>
        </button>
      ))}
    </div>
  )
  return {
    change,
    handle,
    dismiss,
    menu,
    attributes: {
      'aria-controls': shown ? 'composer-matches' : undefined,
      'aria-activedescendant': shown && index >= 0 ? 'suggestion-' + index : undefined,
      'aria-autocomplete': 'list' as const,
    },
  }
}
