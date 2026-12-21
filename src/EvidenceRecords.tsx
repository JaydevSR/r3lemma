import { useMemo, useRef } from 'react'
import { RecordTable } from './conversation/RecordTable'
import { recordLocation } from './conversation/table'
import { pairedDifferences, type ComparedRecords } from './recordComparison'
import { move } from './motion'

type Props = {
  table: ComparedRecords
  index: number
  choose: (row: number) => void
  oldLabel: string
  newLabel: string
}

export function EvidenceRecords({ table, index, choose, oldLabel, newLabel }: Props) {
  const { current, old, headings, rows, changed, affected } = table
  const columns = changed[index]
  const rule = useRef<HTMLSpanElement>(null)
  const differences = pairedDifferences(table, index)
  const mark = useMemo(() => (i: number, j: number) => (changed[i]?.includes(j) ? 'Changed' : undefined), [changed])
  const same =
    columns.length === 1
      ? old.flatMap((r, i) =>
          !changed[i].length && r.cells[columns[0]] === old[index].cells[columns[0]] ? [i + 1] : [],
        )
      : []
  const identity = headings
    .flatMap((name, j) => (columns.includes(j) ? [] : [name + ' = ' + rows[index][j]]))
    .join(' · ')
  function select(row: number) {
    choose(row)
    if (row === index) return
    if (rule.current) {
      rule.current.getAnimations().forEach((a) => a.cancel())
      move(rule.current, 'scaleY(0)', 'trace')
    }
  }
  return (
    <section className="evidence-records" aria-label="Compare records by position">
      <div className="record-change">
        <span ref={rule} aria-hidden className="record-rule" />
        <div role="status">
          <strong>
            Record {index + 1} · {recordLocation(current[index])}
          </strong>
          {' · '}
          {columns.length ? columns.map((j) => headings[j]).join(', ') + ' changed' : 'Unchanged'}
          <span className="record-identity">{identity}</span>
        </div>
      </div>
      {columns.map((column) => (
        <div key={column} className="evidence-comparison record-values">
          <div>
            <small>
              {oldLabel.split(' · ')[0]} · {headings[column]}
            </small>
            <del>{old[index].cells[column] || 'Empty cell'}</del>
          </div>
          <div>
            <small>
              {newLabel.split(' · ')[0]} · {headings[column]}
            </small>
            <ins>{rows[index][column] || 'Empty cell'}</ins>
          </div>
        </div>
      ))}
      {same.length > 0 && (
        <small>
          {same.length === 1 ? 'Record ' + same[0] + ' has' : same.length + ' other records have'} the same recorded{' '}
          {headings[columns[0]]} and remain{same.length === 1 ? 's' : ''} unchanged.
        </small>
      )}
      {differences.length > 0 && (
        <details className="evidence-arithmetic">
          <summary>
            Check{' '}
            {differences.length === 2
              ? 'both differences'
              : differences.length === 1
                ? 'the difference'
                : differences.length + ' differences'}
          </summary>
          <p>
            Absolute differences in {headings[columns[0]]} using the {newLabel.split(' · ')[0].toLowerCase()}{' '}
            values. Only one other column varies within each pair.
          </p>
          {differences.map((d) => (
            <div key={d.from + '-' + d.to}>
              <strong>
                {d.variable} · {d.fixed}
              </strong>
              <code>{d.expression}</code>
              <small>
                Records {d.from + 1} and {d.to + 1}
              </small>
            </div>
          ))}
        </details>
      )}
      <details>
        <summary>
          Inspect all {rows.length} records · {affected.length} changed
        </summary>
        <p>Compared by position. The first row supplies the headings.</p>
        <RecordTable
          label={newLabel.split(' · ')[0] + ' records'}
          headings={headings}
          rows={rows}
          mark={mark}
          selected={[index, index]}
          select={select}
          action="Inspect"
          details={(i) =>
            recordLocation(current[i]) +
            ' · ' +
            (changed[i].length
              ? changed[i]
                  .map((j) => headings[j] + ' changed from ' + old[i].cells[j] + ' to ' + rows[i][j])
                  .join(', ')
              : 'Unchanged')
          }
        />
      </details>
    </section>
  )
}
