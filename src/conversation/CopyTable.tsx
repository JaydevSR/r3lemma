import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Copy, LoaderCircle, TriangleAlert } from 'lucide-react'
import { Modal } from '../Dialogs'
import { answerTables, exportCsv, type AnswerTable, type HeaderMode, type FormulaMode } from './answerTable'
import { RecordTable } from './RecordTable'
import { bytes } from './Paste'

export function CopyTable({ answer }: { answer: string }) {
  const { tables, problem } = useMemo(() => answerTables(answer), [answer])
  const [picked, open] = useState<number>()
  const [copying, lock] = useState(false)
  const source = useRef<HTMLTextAreaElement>(null)
  const selector = useRef<HTMLSelectElement>(null)
  useLayoutEffect(() => {
    // A new block resets header and formula consent. Keep keyboard focus here.
    selector.current?.focus({ preventScroll: true })
  }, [picked])
  if (!tables.length && !problem) return null
  const close = () => open(undefined)
  return (
    <>
      <button className="ws-btn" type="button" onClick={() => open(0)}>
        {tables.length ? 'Copy table as CSV' : 'Check table source'}
      </button>
      {picked !== undefined && (
        <Modal title={tables.length ? 'Copy table as CSV' : 'Table source'} close={copying ? undefined : close}>
          <div className="dialog-stack material-box csv-review" data-busy={copying}>
            {tables[picked] ? (
              <TablePreview
                key={picked}
                table={tables[picked]}
                original={answer.slice(tables[picked].start, tables[picked].end)}
                copying={copying}
                lock={lock}
                close={close}
                issue={problem}
                chooser={
                  tables.length > 1 && (
                    <label className="ws-field inline">
                      Table to copy
                      <select
                        ref={selector}
                        data-focus
                        value={picked}
                        disabled={copying}
                        onChange={(e) => open(Number(e.target.value))}
                      >
                        {tables.map((table, i) => (
                          <option value={i} key={table.start}>
                            {table.format} · Line {table.line} · {table.rows[0].join(' · ').slice(0, 80)}
                          </option>
                        ))}
                      </select>
                    </label>
                  )
                }
              />
            ) : (
              <>
                <div className="dialog-stack material-scroll">
                  <p role="alert">{problem}</p>
                  <p>
                    Copy a complete CSV or TSV block, a standalone data table, or a simple Markdown table with outer
                    pipes. Inspect values beginning with =, +, − or @ before pasting into a spreadsheet.
                  </p>
                  <label className="ws-field">
                    Original table source
                    <textarea
                      data-focus
                      ref={source}
                      className="material-raw"
                      wrap="off"
                      readOnly
                      rows={10}
                      value={answer}
                    />
                  </label>
                </div>
                <div className="material-footer ws-actions">
                  <button type="button" className="ws-btn" onClick={close}>
                    Cancel
                  </button>
                  <button type="button" className="ws-btn primary" onClick={() => source.current?.select()}>
                    Select source
                  </button>
                </div>
              </>
            )}
          </div>
        </Modal>
      )}
    </>
  )
}

function TablePreview({
  table,
  original,
  copying,
  lock,
  close,
  issue,
  chooser,
}: {
  table: AnswerTable
  original: string
  copying: boolean
  lock: (b: boolean) => void
  close: () => void
  issue: string
  chooser: React.ReactNode
}) {
  const [header, first] = useState<HeaderMode>('header')
  const [handling, decide] = useState<FormulaMode>('ask')
  const [error, warn] = useState('')
  const [raw, source] = useState(false)
  const preview = useRef<HTMLTextAreaElement>(null)
  const pending = useRef(false)
  const csv = useMemo(() => exportCsv(table, header, handling), [table, header, handling])
  const flags = useMemo(() => new Set(csv.flags), [csv])
  const displayed = useMemo(() => (header === 'header' ? csv.rows.slice(1) : csv.rows), [csv, header])
  const undecided = !!csv.flags.length && handling === 'ask'
  const output = raw ? original : csv.text
  async function copy() {
    if (pending.current || (!raw && undecided)) return
    pending.current = true
    lock(true)
    warn('')
    try {
      await navigator.clipboard.writeText(output)
      close()
    } catch {
      warn('Clipboard access failed. The text is selected. Use the system Copy command or retry.')
      preview.current?.focus()
      preview.current?.select()
    } finally {
      lock(false)
      pending.current = false
    }
  }
  return (
    <>
      <div className="dialog-stack material-scroll">
        <div className="record-options csv-options">
          {chooser}
          {!raw && (
            <label className="ws-field inline">
              First row
              <select
                data-focus
                value={header}
                disabled={copying}
                onChange={(e) => {
                  first(e.target.value as HeaderMode)
                  decide('ask')
                  warn('')
                }}
              >
                <option value="header">Include as header</option>
                <option value="data">Include as data</option>
                <option value="omit">Omit header</option>
              </select>
            </label>
          )}
        </div>
        {!!issue && <small>Another block could not be copied. {issue}</small>}
        <div className="csv-mode">
          <div className="material-switch" role="group" aria-label="Text to copy">
            {[false, true].map((mode) => (
              <button
                type="button"
                key={String(mode)}
                className="ws-btn compact"
                disabled={copying}
                aria-pressed={raw === mode}
                onClick={() => {
                  source(mode)
                  warn('')
                }}
              >
                {mode ? 'Original table source' : 'CSV preview'}
              </button>
            ))}
          </div>
          <small>
            {table.format} · Source line {table.line}
          </small>
        </div>
        {raw ? (
          <p>
            Original block including the first row. No CSV changes or formula protection. Use text columns when
            importing into a spreadsheet.
          </p>
        ) : (
          <>
            <strong>
              {csv.count} rows × {csv.columns} columns
              {header === 'header'
                ? ' including header'
                : header === 'omit'
                  ? ' without header · 1 row omitted'
                  : ' · all data'}
            </strong>
            <RecordTable
              label="Values in the CSV preview"
              rows={displayed}
              headings={header === 'header' ? csv.rows[0] : undefined}
              mark={(i, j) =>
                flags.has('R' + (i + (header === 'header' ? 2 : 1)) + 'C' + (j + 1))
                  ? handling === 'prefix'
                    ? 'Apostrophe added'
                    : 'Check formula'
                  : undefined
              }
            />
            {!!csv.flags.length && (
              <div className="csv-warning">
                <strong>
                  <TriangleAlert aria-hidden size={16} />
                  Possible spreadsheet formulas · {csv.flags.length} cells
                </strong>
                <small>
                  {csv.flags.slice(0, 10).join(', ')}
                  {csv.flags.length > 10 ? ' and ' + (csv.flags.length - 10) + ' more' : ''}. Coordinates count
                  exported rows, including any header. A spreadsheet may evaluate these values, including signed
                  numbers. An apostrophe changes the exported text.
                </small>
                {csv.flags.length > 10 && (
                  <details>
                    <summary>All flagged cells</summary>
                    <div tabIndex={0} className="ws-quote ws-disclosure">
                      {csv.flags.join(', ')}
                    </div>
                  </details>
                )}
                <label className="ws-field inline">
                  Formula handling
                  <select
                    disabled={copying}
                    value={handling}
                    onChange={(e) => {
                      decide(e.target.value as FormulaMode)
                      warn('')
                    }}
                  >
                    <option value="ask">Choose how to copy</option>
                    <option value="original">Keep the original values</option>
                    <option value="prefix">Add an apostrophe to flagged cells</option>
                  </select>
                </label>
              </div>
            )}
            <small>
              {table.format === 'Markdown'
                ? 'Remove Markdown borders, alignment marks and outer cell spaces. '
                : table.format === 'TSV'
                  ? 'Replace tab separators with commas. '
                  : ''}
              Comma-separated fields, quoted as needed, with LF between records. Import as text to keep zeros and
              scientific notation.
            </small>
          </>
        )}
        <textarea
          ref={preview}
          className="material-raw"
          aria-label={raw ? 'Original table source' : 'CSV preview'}
          wrap="off"
          readOnly
          rows={raw ? 12 : 5}
          value={output}
        />
        {raw && (
          <button type="button" className="ws-btn quiet compact" onClick={() => preview.current?.select()}>
            Select original source
          </button>
        )}
      </div>
      <div className="material-footer">
        {error && <p role="alert">{error}</p>}
        <div className="ws-actions">
          <small role="status">
            {!raw && undecided
              ? 'Choose formula handling before copying.'
              : bytes(output).toLocaleString() + ' UTF-8 bytes'}
          </small>
          <button type="button" className="ws-btn" disabled={copying} onClick={close}>
            Cancel
          </button>
          <button type="button" className="ws-btn primary" disabled={copying || (!raw && undecided)} onClick={copy}>
            {copying ? <LoaderCircle className="spin" aria-hidden /> : <Copy aria-hidden />}
            {raw ? 'Copy original source' : 'Copy confirmed CSV'}
          </button>
        </div>
      </div>
    </>
  )
}
