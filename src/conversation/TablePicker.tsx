import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  parseTable,
  lineLocator,
  recordLocation,
  separators,
  columnLimit,
  type Separator,
  type TextRange,
} from './table'
import { RecordTable } from './RecordTable'
import { bytes } from './Paste'
import type { SelectedText } from './types'

export type RecordSelection = { ranges: TextRange[]; summary: string }

export function TablePicker({
  file,
  source,
  onSelection,
  hidden,
}: {
  file: SelectedText
  source: (range?: TextRange) => void
  onSelection: (selection: RecordSelection) => void
  hidden: boolean
}) {
  const [separator, set] = useState<Separator>(/\.tsv$/i.test(file.name) ? '\t' : ',')
  const [header, toggle] = useState(true)
  const [include, add] = useState(false)
  const [first, begin] = useState('')
  const [last, finish] = useState('')
  const anchor = useRef<number>(undefined)
  const table = useMemo(() => parseTable(file.text, separator), [file, separator])
  const records = useMemo(() => table.records.slice(header ? 1 : 0), [table, header])
  const rows = useMemo(() => records.map((r) => r.cells), [records])
  const labels = header ? table.records[0]?.cells : undefined
  const repeats = useMemo(
    () => (labels ? rows.map((row) => labels.every((name, i) => name === row[i])) : []),
    [rows, labels],
  )
  const clipped = useMemo(() => table.records.some((r) => r.cells.some((c) => c.length > 240)), [table])
  const a = Number(first) - 1,
    b = Number(last) - 1
  const extra = table.columns > columnLimit
  const ranges = useMemo(() => {
    if (table.error || extra || !records[a] || !records[b] || a > b) return []
    return [...(header && include ? [table.records[0]] : []), { start: records[a].start, end: records[b].end }]
  }, [table, records, a, b, include, header, extra])
  const selected = ranges.at(-1)
  const summary = selected
    ? a === b
      ? 'Record ' + (a + 1) + ' · ' + recordLocation(records[a])
      : 'Records ' + (a + 1) + '–' + (b + 1)
    : 'No records selected'
  useLayoutEffect(() => onSelection({ ranges, summary }), [onSelection, ranges, summary])
  const marker = useCallback(
    (i: number, j: number) => (repeats[i] && !j ? 'Repeated header' : undefined),
    [repeats],
  )

  function clear() {
    anchor.current = undefined
    begin('')
    finish('')
    add(false)
  }
  function chooseRecord(index: number, extend: boolean) {
    if (!extend || anchor.current === undefined) anchor.current = extend && records[a] ? a : index
    const base = anchor.current
    if (!extend && a === index && b === index) {
      clear()
      return
    }
    begin(String(Math.min(index, base) + 1))
    finish(String(Math.max(index, base) + 1))
  }
  const problem =
    table.error ||
    (extra
      ? 'This file has ' + table.columns + ' columns. Use Source to review all columns and select complete rows.'
      : '')
  const count = Math.max(0, table.total - Number(header))

  return (
    <div className="record-picker" hidden={hidden}>
      <div className="record-options">
        <label className="ws-field inline">
          Delimiter
          <select
            aria-label="Delimiter"
            value={separator}
            onChange={(e) => {
              set(e.target.value as Separator)
              clear()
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
              clear()
            }}
          />
          First record is a header
        </label>
        <details className="file-fingerprint">
          <summary>Revision {file.digest.slice(0, 10)}</summary>
          <small>SHA-256 · {file.digest}</small>
        </details>
      </div>
      {problem ? (
        <div className="record-fallback">
          <p role="alert">{problem}</p>
          <p>
            {extra
              ? count + ' records · 0 shown.'
              : 'Table selection is unavailable. The entire source is still available.'}
          </p>
          <button type="button" className="ws-btn" onClick={() => source()}>
            Review original text
          </button>
        </div>
      ) : !records.length ? (
        <p role="status">
          Only a header was found. Clear the header setting to treat it as data or switch to Source.
        </p>
      ) : (
        <>
          <small>
            {count.toLocaleString()} {count === 1 ? 'record' : 'records'} · {table.columns} columns ·{' '}
            {(count - records.length).toLocaleString()} omitted
            {table.limited ? ' · Only the first ' + records.length + ' are shown. Use Source for the rest.' : ''}
            {clipped && ' · Long cells are shortened here. Check the full text below.'}
            {repeats.some(Boolean) && ' · Repeated header rows are kept in place.'}
          </small>
          <RecordTable
            label={file.name + ' · exact data records'}
            headings={labels}
            rows={rows}
            selected={selected ? [a, b] : undefined}
            select={chooseRecord}
            details={(i) => recordLocation(records[i]) + (repeats[i] ? ' · Repeated header' : '')}
            mark={marker}
          />
          <div className="record-bounds">
            <label className="ws-field inline">
              First record
              <input
                type="number"
                min={1}
                max={records.length}
                placeholder="1"
                value={first}
                onChange={(e) => {
                  begin(e.target.value)
                  anchor.current = undefined
                }}
              />
            </label>
            <label className="ws-field inline">
              Last record
              <input
                type="number"
                min={1}
                max={records.length}
                placeholder={String(records.length)}
                value={last}
                onChange={(e) => {
                  finish(e.target.value)
                  anchor.current = undefined
                }}
              />
            </label>
            {header && (
              <label className="ws-choice">
                <input type="checkbox" checked={include} onChange={(e) => add(e.target.checked)} />
                Include header as a separate excerpt
              </label>
            )}
          </div>
          {selected ? (
            <div className="record-excerpt">
              <div key={a + '-' + b} aria-hidden className="ws-trace" />
              <strong>
                {a === b ? 'Exact source' : lineLocator(file.text, selected)}·{' '}
                {bytes(file.text.slice(selected.start, selected.end)).toLocaleString()} UTF-8 bytes
                {ranges.length > 1 ? ' + separate header' : ''}
              </strong>
              {ranges.map((range, i) => (
                <div key={range.start}>
                  {range !== selected && <small>Header · {lineLocator(file.text, range)}</small>}
                  <pre
                    tabIndex={0}
                    role="region"
                    aria-label={i === 0 && range !== selected ? 'Exact header' : 'Exact selected source'}
                    className="ws-quote record-slice"
                  >
                    {file.text.slice(range.start, range.end)}
                  </pre>
                </div>
              ))}
            </div>
          ) : first || last ? (
            <p role="alert">
              Choose a contiguous range from 1 to {records.length}. The last record must be at or after the first.
            </p>
          ) : (
            <small>
              Select a record number or enter a range. Use ↑ and ↓ to move, Enter to select and Shift to extend.
            </small>
          )}
        </>
      )}
    </div>
  )
}
