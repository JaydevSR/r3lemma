import { useMemo, useRef, useState } from 'react'
import { Modal } from '../Dialogs'
import { answerTables, exportCsv, type AnswerTable, type HeaderMode, type FormulaMode } from './answerTable'

export function CopyTable({ answer }: { answer: string }) {
  const { tables, problem } = useMemo(() => answerTables(answer), [answer])
  const [picked, open] = useState<number>()
  const [copying, lock] = useState(false)
  const source = useRef<HTMLTextAreaElement>(null)
  if (!tables.length && !problem) return null
  const close = () => open(undefined)
  return (
    <>
      <button className="ws-btn" type="button" onClick={() => open(0)}>
        {tables.length ? 'Copy table as CSV' : 'Check table source'}
      </button>
      {picked !== undefined && (
        <Modal
          title={tables.length ? 'Copy table as CSV' : 'Table source'}
          close={copying ? undefined : close}
        >
          <div className="dialog-stack csv-review">
            {!!problem && (
              <small>
                {tables.length ? 'Another block could not be copied. ' : ''}
                {problem}
              </small>
            )}
            {tables.length > 1 && (
              <label className="ws-field">
                Table to copy
                <select value={picked} disabled={copying} onChange={(e) => open(Number(e.target.value))}>
                  {tables.map((table, i) => (
                    <option value={i} key={table.start}>
                      {table.format} · Line {table.line} · {table.rows[0].join(' · ').slice(0, 80)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {tables[picked] ? (
              <TablePreview
                key={picked}
                answer={answer}
                table={tables[picked]}
                copying={copying}
                lock={lock}
                close={close}
              />
            ) : (
              <>
                <p>
                  Copy a complete CSV or TSV block, a standalone data table, or a simple Markdown table with
                  outer pipes. Inspect values beginning with =, +, − or @ before pasting into a spreadsheet.
                </p>
                <textarea ref={source} aria-label="Original table source" readOnly rows={9} value={answer} />
                <div className="ws-actions">
                  <button type="button" className="ws-btn" onClick={close}>
                    Cancel
                  </button>
                  <button type="button" className="ws-btn" onClick={() => source.current?.select()}>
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
  answer,
  copying,
  lock,
  close,
}: {
  table: AnswerTable
  answer: string
  copying: boolean
  lock: (b: boolean) => void
  close: () => void
}) {
  const [header, first] = useState<HeaderMode>('header')
  const [handling, decide] = useState<FormulaMode>('ask')
  const [error, warn] = useState('')
  const preview = useRef<HTMLTextAreaElement>(null)
  const source = useRef<HTMLTextAreaElement>(null)
  const pending = useRef(false)
  const csv = useMemo(() => exportCsv(table, header, handling), [table, header, handling])
  const undecided = !!csv.flags.length && handling === 'ask'
  async function copy() {
    if (pending.current || undecided) return
    pending.current = true
    lock(true)
    warn('')
    try {
      await navigator.clipboard.writeText(csv.text)
      close()
    } catch {
      warn('Clipboard access failed. Select the CSV preview and use the system Copy command, or retry.')
      preview.current?.select()
    } finally {
      lock(false)
      pending.current = false
    }
  }
  return (
    <>
      <strong>
        {table.format} · Source line {table.line} · {csv.count} rows × {csv.columns} columns
        {header === 'header' ? ' including header' : header === 'omit' ? ' without header' : ' · all data'}
      </strong>
      <label className="ws-field">
        First row
        <select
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
      {!!csv.flags.length && (
        <div className="dialog-stack csv-warning">
          <strong>Possible spreadsheet formulas · {csv.flags.length} cells</strong>
          <small>
            {csv.flags.slice(0, 10).join(', ')}
            {csv.flags.length > 10 ? ' and ' + (csv.flags.length - 10) + ' more' : ''}. A spreadsheet may
            evaluate these values, including signed numbers. An apostrophe changes the exported text. To
            preserve exact values, import columns as text.
          </small>
          {csv.flags.length > 10 && (
            <details>
              <summary>All flagged cells</summary>
              <div className="ws-quote">{csv.flags.join(', ')}</div>
            </details>
          )}
          <label className="ws-field">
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
      <label className="ws-field">
        CSV preview
        <textarea data-focus wrap="off" ref={preview} readOnly rows={8} value={csv.text} />
      </label>
      <small>
        Import the copied text as comma-separated values. Use text columns to keep zeros and scientific
        notation.
      </small>
      <details>
        <summary>Original table source</summary>
        <textarea
          ref={source}
          readOnly
          rows={6}
          aria-label="Original table source"
          value={answer.slice(table.start, table.end)}
        />
        <button type="button" className="ins-text" onClick={() => source.current?.select()}>
          Select original source
        </button>
      </details>
      {error && <p role="alert">{error}</p>}
      <div className="ws-actions">
        <button type="button" className="ws-btn" disabled={copying} onClick={close}>
          Cancel
        </button>
        <button type="button" className="ws-btn primary" disabled={copying || undecided} onClick={copy}>
          Copy confirmed CSV
        </button>
      </div>
    </>
  )
}
