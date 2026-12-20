import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { ChevronDown, ChevronUp, X } from 'lucide-react'
import { composingText } from '../desktop/menus'
import { textRange } from './quote'

type MatchGroup = { element: HTMLElement; first: number; offsets: number[] }
const markName = 'conversation-match'

function reveal(range: Range, viewport: HTMLElement) {
  const frame = viewport.getBoundingClientRect()
  viewport.scrollTop += range.getBoundingClientRect().top - frame.top - frame.height / 3
}

export function discussionOrigin(area: HTMLElement) {
  const focus = document.activeElement as HTMLElement | null
  const selection = window.getSelection()
  const original =
    selection?.rangeCount && area.contains(selection.anchorNode)
      ? selection.getRangeAt(0).cloneRange()
      : undefined
  const edit = focus instanceof HTMLTextAreaElement ? focus : null
  const caret = edit && ([edit.selectionStart, edit.selectionEnd] as const)
  const scroll = area.scrollTop
  const conversation = area.closest<HTMLElement>('.conversation')
  const outerScroll = conversation?.scrollTop ?? 0
  return () => {
    if (!area.isConnected) return
    if (focus?.isConnected) focus.focus({ preventScroll: true })
    if (edit && caret) edit.setSelectionRange(...caret)
    if (original?.startContainer.isConnected) {
      selection?.removeAllRanges()
      selection?.addRange(original)
    }
    area.scrollTop = scroll
    if (conversation) conversation.scrollTop = outerScroll
  }
}

export function DiscussionFind({
  area,
  close,
  revision,
}: {
  area: RefObject<HTMLDivElement | null>
  close: () => void
  revision: unknown
}) {
  const [query, search] = useState('')
  const [inputs, include] = useState(false)
  const [{ groups, count }, setHits] = useState<{ groups: MatchGroup[]; count: number }>({
    groups: [],
    count: 0,
  })
  const [at, select] = useState(0)
  const [wrapped, wrap] = useState(false)
  const revealed = useRef(new Set<HTMLDetailsElement>())
  const scrolled = useRef(new Map<HTMLElement, number>())
  const [tooLong, warn] = useState(false)
  useLayoutEffect(() => {
    const list = area.current
    if (!list) return
    const groups: MatchGroup[] = []
    let count = 0
    warn(false)
    if (query) {
      const selector =
        '.turn .question-bubble > p, .turn .answer' + (inputs ? ', .turn .recorded-input pre' : '')
      let pattern
      try {
        pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu')
        // Some engines defer compilation until the first search.
        pattern.test('')
      } catch {
        warn(true)
        setHits({ groups: [], count: 0 })
        return
      }
      for (const element of list.querySelectorAll<HTMLElement>(selector)) {
        // A single repeated digit can match hundreds of thousands of times.
        // Keep only numeric offsets and build one DOM range for the selected hit.
        const offsets: number[] = []
        for (const m of (element.textContent ?? '').matchAll(pattern))
          offsets.push(m.index!, m.index! + m[0].length)
        if (offsets.length) groups.push({ element, offsets, first: count })
        count += offsets.length / 2
      }
    }
    setHits({ groups, count })
    select((prev) => Math.min(prev, Math.max(0, count - 1)))
  }, [query, inputs, area, revision])
  useLayoutEffect(() => {
    const current = groups.find((group) => at < group.first + group.offsets.length / 2)
    if (!current?.element.isConnected) return
    for (let d = current.element.closest('details'); d; d = d.parentElement?.closest('details') ?? null) {
      if (!d.open) {
        revealed.current.add(d)
        d.open = true
      }
    }
    const i = (at - current.first) * 2
    const range = textRange(current.element, current.offsets[i], current.offsets[i + 1])
    if (!range) return
    if (CSS.highlights && typeof Highlight !== 'undefined') CSS.highlights.set(markName, new Highlight(range))
    else {
      const s = window.getSelection()
      s?.removeAllRanges()
      s?.addRange(range)
    }
    // Recorded requests scroll independently. Reveal the text inside its own
    // viewport before positioning that viewport in the surrounding discussion.
    const element = current.element
    if (element.matches('pre')) {
      if (!scrolled.current.has(element)) scrolled.current.set(element, element.scrollTop)
      reveal(range, element)
    }
    reveal(range, area.current!)
    return () => {
      CSS.highlights?.delete(markName)
    }
  }, [at, groups, area])
  useLayoutEffect(
    () => () => {
      for (const [el, position] of scrolled.current) el.scrollTop = position
      for (const d of revealed.current) d.open = false
    },
    [],
  )
  function move(by: number) {
    if (!count) return
    const next = at + by
    wrap(next < 0 || next >= count)
    select((next + count) % count)
  }
  return (
    <div
      className="discussion-find"
      role="search"
      aria-label="Current discussion"
      onKeyDown={(e) => {
        if (composingText(e.nativeEvent)) return
        if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          if (!e.repeat) close()
        }
      }}
    >
      <input
        autoFocus
        aria-label="Find in discussion"
        placeholder="Find in this discussion"
        autoComplete="off"
        value={query}
        onChange={(e) => {
          search(e.target.value)
          select(0)
          wrap(false)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !composingText(e.nativeEvent)) {
            e.preventDefault()
            move(e.shiftKey ? -1 : 1)
          }
        }}
      />
      <small role="status">
        {count
          ? at + 1 + ' of ' + count + (wrapped ? ' · wrapped' : '')
          : tooLong
            ? 'Search for a shorter passage.'
            : query
              ? 'No matches'
              : ''}
      </small>
      <button className="ws-icon" aria-label="Previous match" disabled={!count} onClick={() => move(-1)}>
        <ChevronUp />
      </button>
      <button className="ws-icon" aria-label="Next match" disabled={!count} onClick={() => move(1)}>
        <ChevronDown />
      </button>
      <label className="ws-choice">
        <input
          type="checkbox"
          checked={inputs}
          onChange={(e) => {
            include(e.target.checked)
            select(0)
            wrap(false)
          }}
        />
        Recorded inputs
      </label>
      <button className="ws-icon" aria-label="Close discussion search" onClick={close}>
        <X />
      </button>
    </div>
  )
}
