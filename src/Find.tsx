import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Search, X } from 'lucide-react'

// Keep the field's native text selection and editing keys. The active option
// follows arrows, independently of the actual destination in the workspace.
export function useResults(count: number, choose: (index: number) => void, filter: string, start = 0) {
  const id = useId()
  const composing = useRef(false)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [cursor, setCursor] = useState({ filter, start, index: start })
  const reset = cursor.filter !== filter || cursor.start !== start || (cursor.index >= count && cursor.index !== 0)
  const index = reset ? start : cursor.index
  useLayoutEffect(() => {
    if (reset) setCursor({ filter, start, index })
    if (!count) return
    const box = list.current
    const active = box?.querySelector<HTMLElement>('[aria-selected=true]')
    if (!box || !active) return
    const area = box.getBoundingClientRect()
    const row = active.getBoundingClientRect()
    if (row.height > area.height - 12 || row.top < area.top + 6) box.scrollTop += row.top - area.top - 6
    else if (row.bottom > area.bottom - 6) box.scrollTop += row.bottom - area.bottom + 6
  }, [index, count, filter, cursor, start, reset])
  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (
      !count ||
      composing.current ||
      event.defaultPrevented ||
      event.nativeEvent.isComposing ||
      event.keyCode === 229 ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey
    )
      return
    if (event.key === 'Enter') {
      event.preventDefault()
      if (!event.repeat) choose(index)
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      setCursor({ filter, start, index: (index + (event.key === 'ArrowDown' ? 1 : -1) + count) % count })
    }
  }
  return {
    input,
    index,
    field: {
      ref: input,
      'data-focus': true,
      'aria-autocomplete': 'list' as const,
      'aria-controls': count ? id : undefined,
      'aria-activedescendant': count ? id + '-' + index : undefined,
      autoComplete: 'off',
      onCompositionStart: () => {
        composing.current = true
      },
      onCompositionEnd: () => {
        composing.current = false
      },
      onBlur: () => {
        composing.current = false
      },
      onKeyDown,
    },
    list: { ref: list, id, role: count ? 'listbox' : undefined },
    option: (i: number) => ({
      id: id + '-' + i,
      role: 'option',
      type: 'button' as const,
      tabIndex: -1,
      className: i === index ? 'is-active' : undefined,
      'aria-selected': i === index,
      onClick: () => choose(i),
    }),
  }
}

export function SearchField({
  results,
  label,
  query,
  change,
  hint,
}: {
  results: ReturnType<typeof useResults>
  label: string
  query: string
  change: (value: string) => void
  hint: string
}) {
  return (
    <div className="quicksearch">
      <Search size={16} aria-hidden />
      <input
        {...results.field}
        aria-label={label}
        value={query}
        placeholder={hint}
        onChange={(event) => change(event.target.value)}
      />
      {query && (
        <button
          type="button"
          className="ws-icon compact"
          aria-label="Clear search"
          title="Clear search"
          onClick={() => {
            results.input.current?.focus()
            change('')
          }}
        >
          <X aria-hidden />
        </button>
      )}
    </div>
  )
}

// Only decorate exact display text. A Unicode lower-case mapping can grow,
// in which case it would be unsafe to slice using the transformed offset.
export function Match({ text, query }: { text: string; query: string }) {
  const needle = query.trim().toLowerCase()
  if (!needle) return text
  const lower = text.toLowerCase()
  const start = lower.indexOf(needle)
  if (start < 0 || lower.length !== text.length) return text
  const end = start + needle.length
  return (
    <>
      {text.slice(0, start)}
      <mark>{text.slice(start, end)}</mark>
      {text.slice(end)}
    </>
  )
}
