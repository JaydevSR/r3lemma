import { useLayoutEffect, useMemo, useState, type RefObject } from 'react'
import { parseTable, lineLocator, separators, columnLimit, type Separator, type TextRange } from './table'
import type { SelectedText } from './types'

export function TablePicker({
  file,
  source,
  keep,
  range,
}: {
  file: SelectedText
  source: (range?: TextRange) => void
  keep: (ranges: TextRange[]) => void
  range: RefObject<TextRange | undefined>
}) {
  const [separator, set] = useState<Separator>(/\.tsv$/i.test(file.name) ? '\t' : ',')
  const [header, toggle] = useState(true)
  const [include, add] = useState(false)
  const [first, begin] = useState('1')
  const [last, finish] = useState('1')
  const table = useMemo(() => parseTable(file.text, separator), [file, separator])
  const a = Number(first) - 1,
    b = Number(last) - 1
  const left = table.records[a],
    right = table.records[b]
  const selected = left && right && a <= b ? { start: left.start, end: right.end } : undefined
  useLayoutEffect(() => {
    range.current = table.error ? undefined : selected
  }, [table, first, last])
  const ranges = selected ? [...(header && include && a > 0 ? [table.records[0]] : []), selected] : []
  const clipped = table.records.some((r) => r.cells.some((c) => c.length > 240))
  return (
    <div className="dialog-stack">
      <div className="setting-fields">
        <label className="ws-field">
          Delimiter
          <select
            aria-label="Delimiter"
            value={separator}
            onChange={(e) => {
              set(e.target.value as Separator)
              begin('1')
              finish('1')
              add(false)
            }}
          >
            {separators.map((s, i) => (
              <option value={s} key={s}>
                {['Comma', 'Tab', 'Semicolon'][i]}
              </option>
            ))}
          </select>
        </label>
        <label className="ws-choice">
          <input
            type="checkbox"
            checked={header}
            onChange={(e) => {
              toggle(e.target.checked)
              add(false)
            }}
          />
          First record is a header
        </label>
      </div>
      {table.error ? (
        <p role="alert">{table.error}</p>
      ) : (
        <>
          <small>
            Showing {table.records.length} of {table.total} records and {Math.min(columnLimit, table.columns)}{' '}
            of {table.columns} columns.
            {table.limited && ' Limited preview. Use Source to select beyond the visible records.'}
            {clipped && ' Long cells are clipped in the grid only.'} Select a record. Shift selects through
            another record.
          </small>
          <div className="table-scroll" tabIndex={0}>
            <table className="source-table">
              <caption>{file.name} · values as text</caption>
              <tbody>
                {table.records.map((r, i) => {
                  const Cell = header && !i ? 'th' : 'td'
                  return (
                    <tr key={r.start} data-selected={!!selected && i >= a && i <= b}>
                      <th scope="row">
                        <button
                          aria-pressed={!!selected && i >= a && i <= b}
                          aria-label={'Select record ' + (i + 1)}
                          onClick={(e) => {
                            const anchor = e.shiftKey && left ? a : i
                            begin(String(Math.min(anchor, i) + 1))
                            finish(String(Math.max(anchor, i) + 1))
                          }}
                        >
                          {header && !i ? 'Header' : i + 1}
                          <small> · {r.first === r.last ? r.first : r.first + '–' + r.last}</small>
                        </button>
                      </th>
                      {r.cells.map((c, j) => (
                        <Cell key={j}>{c.length > 240 ? c.slice(0, 240) + '…' : c}</Cell>
                      ))}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <div className="setting-fields">
            <label className="ws-field">
              First record
              <input
                type="number"
                min={1}
                max={table.records.length}
                value={first}
                onChange={(e) => begin(e.target.value)}
              />
            </label>
            <label className="ws-field">
              Last record
              <input
                type="number"
                min={1}
                max={table.records.length}
                value={last}
                onChange={(e) => finish(e.target.value)}
              />
            </label>
          </div>
          {!selected ? (
            <p role="alert">Choose a contiguous range in the displayed records.</p>
          ) : (
            <>
              {header && a > 0 && (
                <label className="ws-choice">
                  <input type="checkbox" checked={include} onChange={(e) => add(e.target.checked)} />
                  Include header as a separate excerpt
                </label>
              )}
              {ranges.map((r) => (
                <div key={r.start}>
                  <small>{lineLocator(file.text, r)} · exact source</small>
                  <pre className="ws-quote record-slice">{file.text.slice(r.start, r.end)}</pre>
                </div>
              ))}
              <div className="ws-actions">
                <button className="ws-btn" onClick={() => source(selected)}>
                  Show in Source
                </button>
                <button className="ws-btn primary" onClick={() => keep(ranges)}>
                  Keep records
                </button>
              </div>
            </>
          )}
        </>
      )}
    </div>
  )
}
