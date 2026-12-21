import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Check } from 'lucide-react'
import './tables.css'

type Props = {
  label: string
  headings?: string[]
  rows: string[][]
  details?: (index: number) => string
  selected?: [number, number]
  select?: (index: number, extend: boolean) => void
  mark?: (row: number, column: number) => string | undefined
  action?: string
}

// Alignment is display-only. Retain the original string, sign and scale even
// for values a JavaScript number could not represent.
const quantity = /^[+−-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)(?:[eE][+−-]?\d+)?%?$/u

export function RecordTable({ label, headings, rows, details, selected, select, mark, action = 'Select' }: Props) {
  const [roving, focus] = useState(selected?.[0] ?? 0)
  const buttons = useRef<(HTMLButtonElement | null)[]>([])
  const columns = headings ?? rows[0] ?? []
  const numeric = useMemo(
    () =>
      (rows[0] ?? []).map((_, column) =>
        rows.every((row) => !row[column]?.trim() || quantity.test(row[column].trim().replace(/^'(?=[+−-])/, ''))),
      ),
    [rows],
  )
  // A change of roving focus must not rebuild thousands of value cells.
  const cells = useMemo(
    () =>
      rows.map((row, i) =>
        row.map((raw, j) => {
          const flagged = mark?.(i, j)
          const long = raw.length > 240
          return (
            <td key={j} data-number={numeric[j]} data-marked={!!flagged}>
              <span>{long ? Array.from(raw).slice(0, 240).join('') + '…' : raw}</span>
              {flagged && <small>{flagged}</small>}
            </td>
          )
        }),
      ),
    [rows, mark, numeric],
  )
  const scroll = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = scroll.current!
    if (!select) return
    function retainRow() {
      const target =
        el.querySelector<HTMLElement>('button:focus') ?? el.querySelector<HTMLElement>('button[aria-pressed=true]')
      if (!target || !el.clientHeight) return
      const top = el.getBoundingClientRect().top
      const header = el.querySelector('thead')!.getBoundingClientRect().height
      const row = target.getBoundingClientRect()
      if (row.top < top + header) el.scrollTop -= top + header - row.top + 3
      else if (row.bottom > top + el.clientHeight) el.scrollTop += row.bottom - top - el.clientHeight + 3
    }
    const observer = new ResizeObserver(retainRow)
    observer.observe(el)
    retainRow()
    return () => observer.disconnect()
  }, [selected?.[0], selected?.[1], !!select])
  return (
    <div ref={scroll} className="table-scroll" tabIndex={0} role="region" aria-label={label}>
      <table className="source-table" aria-label={label}>
        <thead>
          <tr>
            <th scope="col">Record</th>
            {columns.map((_, j) => {
              const name = headings?.[j]?.trim() ? headings[j] : 'Column ' + (j + 1)
              const flagged = headings && mark?.(-1, j)
              return (
                <th scope="col" key={j} data-number={numeric[j]} data-marked={!!flagged}>
                  <span title={name}>{name}</span>
                  {flagged && <small>{flagged}</small>}
                </th>
              )
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((_, i) => {
            const chosen = !!selected && i >= selected[0] && i <= selected[1]
            return (
              <tr key={i} data-selected={chosen}>
                <th scope="row">
                  {select ? (
                    <button
                      type="button"
                      ref={(el) => {
                        buttons.current[i] = el
                      }}
                      className="ws-btn quiet compact"
                      aria-label={action + ' record ' + (i + 1)}
                      aria-description={details?.(i)}
                      aria-pressed={chosen}
                      tabIndex={i === Math.min(roving, rows.length - 1) ? 0 : -1}
                      onFocus={() => focus(i)}
                      onClick={(event) => select(i, event.shiftKey)}
                      onKeyDown={(event) => {
                        if (
                          event.altKey ||
                          event.ctrlKey ||
                          event.metaKey ||
                          event.nativeEvent.isComposing ||
                          event.keyCode === 229
                        )
                          return
                        const next =
                          event.key === 'Home'
                            ? 0
                            : event.key === 'End'
                              ? rows.length - 1
                              : event.key === 'ArrowDown'
                                ? Math.min(i + 1, rows.length - 1)
                                : event.key === 'ArrowUp'
                                  ? Math.max(i - 1, 0)
                                  : undefined
                        if (next === undefined) return
                        event.preventDefault()
                        const target = buttons.current[next]
                        target?.focus({ preventScroll: true })
                        target?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
                        if (event.shiftKey) select(next, true)
                      }}
                    >
                      {chosen && <Check aria-hidden />}
                      {i + 1}
                    </button>
                  ) : (
                    i + 1
                  )}
                </th>
                {cells[i]}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
