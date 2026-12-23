import { RichText } from './RichText'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { changedSpan, lineChanges } from './evidenceDiff'
import { displayTime } from './displayTime'
import { EvidenceRecords } from './EvidenceRecords'
import { atLine, compareRecords, summarySource, type RecordSource } from './recordComparison'
import { concerns, readable, type Concern } from './impact'
import { assessment, revision } from './review'
import type { Project, Update } from './model'
import { progress } from './decisions'
import { Modal } from './Dialogs'
import { Objection } from './DecisionPanel'
import { desktop } from './platform/desktop'
import './result-evidence.css'

type Selection = { text: string; origin: string }
type Props = {
  before: string | null
  after: string | null
  name: string
  partial?: boolean
  unverified?: boolean
  fullBelow?: boolean
  records?: { before: RecordSource; after: RecordSource }
  oldLabel?: string
  newLabel?: string
  stage?: (selection: Selection) => void
  action?: string
}

function Side({
  lines,
  start,
  count,
  other,
  offset,
  old,
  label,
  stage,
  action,
}: {
  lines: string[]
  start: number
  count: number
  other: string[]
  offset?: number
  old: boolean
  label: string
  stage?: Props['stage']
  action?: string
}) {
  const root = useRef<HTMLDivElement>(null)
  const first = start + 1 - (offset ?? 0)
  const range = count > 1 ? first + '–' + (first + count - 1) : String(first)
  const location = (offset === undefined ? '' : 'Table ') + (count === 1 ? 'line ' : 'lines ') + range
  const origin = label + ' · ' + location
  return (
    <section className="difference-side" data-old={old}>
      <strong title={label}>{label.split(' · ').map(displayTime).join(' · ')}</strong>
      {!count ? (
        <p>No corresponding line</p>
      ) : (
        <>
          <small>
            {old ? 'Removed' : 'Inserted'} · {location}
          </small>
          {start > 0 && <pre className="difference-context">{lines[start - 1]}</pre>}
          <div ref={root} tabIndex={0} role="region" className="changed-lines" aria-label={origin}>
            {lines.slice(start, start + Math.min(count, 80)).map((text, index) => {
              const [prefix, change, suffix] = changedSpan(text, other[index] ?? '')
              return (
                <pre key={index}>
                  {prefix}
                  {old ? <del>{change}</del> : <ins>{change}</ins>}
                  {suffix}
                  {text === '' && <small>Empty line</small>}
                </pre>
              )
            })}
          </div>
          {count > 80 && <small>Showing the first 80 of {count} changed lines. Full text follows.</small>}
          {start + count < lines.length && <pre className="difference-context">{lines[start + count]}</pre>}
          {stage && (
            <button
              className="ws-btn quiet compact"
              onClick={() => {
                const selection = window.getSelection()
                const selected =
                  selection?.rangeCount && root.current?.contains(selection.getRangeAt(0).commonAncestorContainer)
                    ? selection.toString()
                    : ''
                const raw = lines.slice(start, start + count).join('\n')
                const text = selected && raw.includes(selected) ? selected : raw
                stage({ text, origin })
              }}
            >
              {action} · {old ? 'recorded' : 'current'}
            </button>
          )}
        </>
      )}
    </section>
  )
}

export function EvidenceComparison({
  before,
  after,
  name,
  oldLabel = 'Recorded',
  newLabel = 'Current',
  partial,
  unverified,
  stage,
  action,
  fullBelow,
  records,
}: Props) {
  const [at, jump] = useState(0)
  const [row, select] = useState<number>()
  const table = useMemo(
    () => records && compareRecords(records.before.text, records.after.text),
    [records?.before.text, records?.after.text],
  )
  const result = useMemo(
    () => (before !== null && after !== null ? lineChanges(before, after) : undefined),
    [before, after],
  )
  const blocks = result?.blocks ?? []
  function belongs(i: number, block: (typeof blocks)[number]) {
    return (
      table &&
      records &&
      block &&
      (atLine(table.current[i], records.after.offset, block.newStart, block.newCount) ||
        atLine(table.old[i], records.before.offset, block.oldStart, block.oldCount))
    )
  }
  const aligned = row !== undefined && table?.rows[row] ? blocks.findIndex((b) => belongs(row, b)) : -1
  const index = aligned >= 0 ? aligned : Math.min(at, blocks.length - 1)
  const change = blocks[index]
  const active =
    table && row !== undefined && table.rows[row]
      ? row
      : (table?.affected.find((i) => belongs(i, change)) ?? table?.affected[0])
  function offset(old: boolean) {
    if (!table || !records || !change) return
    const base = old ? records.before.offset : records.after.offset
    const start = old ? change.oldStart : change.newStart
    const count = old ? change.oldCount : change.newCount
    const end = (old ? table.old : table.current).at(-1)!.last
    return start >= base && start + count <= base + end ? base : undefined
  }
  function navigate(next: number) {
    jump(next)
    select(undefined)
  }
  return (
    <div className="evidence-diff">
      <strong>{name}</strong>
      {before === null && <p>Recorded text unavailable. The original source cannot be compared.</p>}
      {after === null && <p>Current source missing or deleted.</p>}
      {partial && <p>Partial input. Only the recorded excerpt or description is available.</p>}
      {unverified && (
        <p>Unverified content. A file identifier or version alone does not establish what the file says.</p>
      )}
      {result && !blocks.length && (
        <small>
          {partial || unverified
            ? 'No difference in the available text. Other content is unknown.'
            : 'Text unchanged.'}
        </small>
      )}
      {table && active !== undefined && (
        <EvidenceRecords
          table={table}
          index={active}
          oldLabel={oldLabel}
          newLabel={newLabel}
          choose={(i) => {
            select(i)
            const block = blocks.findIndex((b) => belongs(i, b))
            if (block >= 0) jump(block)
          }}
        />
      )}
      {change && result && (
        <>
          {blocks.length > 1 ? (
            <div className="difference-controls">
              <button className="ws-btn quiet compact" disabled={index === 0} onClick={() => navigate(index - 1)}>
                Previous change
              </button>
              <span role="status">
                Change {index + 1} of {blocks.length}
              </span>
              <button
                className="ws-btn quiet compact"
                disabled={index === blocks.length - 1}
                onClick={() => navigate(index + 1)}
              >
                Next change
              </button>
            </div>
          ) : (
            <strong className="difference-count">1 text change</strong>
          )}
          {result.grouped && <small>Large difference grouped into one range.</small>}
          {stage && <small>Select text in a changed line to use it, or use the whole changed range.</small>}
          <div className="evidence-comparison" key={index}>
            <Side
              lines={result.old}
              offset={offset(true)}
              start={change.oldStart}
              count={change.oldCount}
              old
              label={oldLabel}
              other={result.current.slice(change.newStart, change.newStart + change.newCount)}
              stage={stage}
              action={action}
            />
            <Side
              lines={result.current}
              offset={offset(false)}
              start={change.newStart}
              count={change.newCount}
              old={false}
              label={newLabel}
              other={result.old.slice(change.oldStart, change.oldStart + change.oldCount)}
              stage={stage}
              action={action}
            />
          </div>
        </>
      )}
      {!fullBelow && (
        <details>
          <summary>Full source text</summary>
          <div className="evidence-comparison">
            {[before, after].map((text, i) => (
              <div key={i}>
                <small>{i ? newLabel : oldLabel}</small>
                <pre tabIndex={0} className="evidence-text">
                  {text ?? 'Unavailable'}
                </pre>
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  )
}

export function CompareConcern({
  project,
  targetKey,
  concern: c,
  update,
  pending,
  prepare,
}: {
  project: Project
  concern: Concern
  targetKey?: string
  update?: Update
  pending?: boolean
  prepare?: (text: string, origin: string) => void
}) {
  const targets = progress(project, c).targets
  const [id, choose] = useState('')
  const [error, warn] = useState('')
  const [checking, check] = useState(false)
  const [draft, set] = useState<{ target: string; subject: string; evidence: string }>()
  const source = project.items.find((i) => i.id === c.source)
  const target = targets.find((t) => t.key === (targetKey ?? id)) ?? targets[0]
  const edge = project.items
    .flatMap((i) => assessment(i).inputs)
    .filter((d) => d.source === c.source && d.recorded === c.before)
    .sort((a, b) => Number(b.locator === target?.locator) - Number(a.locator === target?.locator))[0]
  const unverified = c.comparison === 'file'
  const wording = c.comparison === 'wording'
  const before = wording ? c.before : c.before ? readable(c.before) : null
  const after = wording ? c.after : c.after && c.after !== 'unavailable' ? readable(c.after) : null
  const metadata = before === after && c.before !== c.after
  const recorded = useMemo(() => summarySource(c.before), [c.before])
  const current = useMemo(() => summarySource(c.after), [c.after])
  const generation = useRef(0)
  useLayoutEffect(() => {
    check(false)
    return () => {
      generation.current++
    }
  }, [project.id, c.key, target?.key, target?.subject, source?.updated, pending])
  async function stage(selection: Selection) {
    if (!target || pending || checking) return
    const attempt = ++generation.current
    check(true)
    try {
      const latest = await desktop.open(project.id)
      if (attempt !== generation.current) return
      const now = latest.document.items.find((i) => i.id === target.item.id)
      const input = latest.document.items.find((i) => i.id === c.source)
      if (
        !now ||
        !concerns(latest.document, new Map()).some((issue) => issue.key === c.key) ||
        revision(now) !== target.subject ||
        source?.updated !== input?.updated ||
        (source && input && revision(source) !== revision(input))
      )
        throw new Error('The target or source changed. Reopen this project and compare again.')
      const origin = [c.name, selection.origin, target.item.title, target.locator, target.quote]
        .filter(Boolean)
        .join(' · ')
      if (prepare) prepare(selection.text, origin)
      else set({ target: target.key, subject: target.subject, evidence: origin + '\n' + selection.text })
      warn('')
    } catch (error) {
      if (attempt === generation.current) warn(String(error))
    } finally {
      if (attempt === generation.current) check(false)
    }
  }
  return (
    <>
      {!targetKey && targets.length > 1 && (
        <label className="ws-field">
          Affected passage
          <select value={target.key} disabled={checking} onChange={(e) => choose(e.target.value)}>
            {targets.map((t) => (
              <option key={t.key} value={t.key}>
                {t.item.title} · {t.locator || t.quote.slice(0, 60)}
              </option>
            ))}
          </select>
        </label>
      )}
      {!targetKey && target && (
        <div className="affected-passage">
          <strong>
            {[target.quote ? 'Kept passage' : 'Affected item', target.item.title, target.locator]
              .filter(Boolean)
              .join(' · ')}
          </strong>
          <blockquote>
            <RichText>{target.quote || assessment(target.item).claim || target.item.summary}</RichText>
          </blockquote>
          <small title={target.item.updated}>
            {displayTime(target.item.updated)} · Review the effect on this wording.
          </small>
        </div>
      )}
      <EvidenceComparison
        records={recorded && current && !metadata ? { before: recorded, after: current } : undefined}
        before={metadata ? c.before : before}
        after={metadata ? c.after : after}
        name={c.name + ' · ' + c.reason}
        oldLabel={
          wording ? 'Previous wording' : unverified
            ? 'Recorded identifier'
            : ['Recorded', edge?.revision, edge?.locator].filter(Boolean).join(' · ')
        }
        newLabel={
          wording ? 'Current wording' : unverified
            ? 'Current identifier'
            : ['Current', source?.updated, source?.locator].filter(Boolean).join(' · ')
        }
        unverified={unverified}
        stage={!pending && !unverified && (update || prepare) ? stage : undefined}
        action={prepare ? 'Prepare follow-up' : 'Stage objection'}
      />
      {error && <p role="alert">{error}</p>}
      {draft && update && target && (
        <Modal title="Review proposed objection" close={pending ? undefined : () => set(undefined)}>
          <div className="dialog-stack">
            <strong>{target.item.title}</strong>
            <Objection
              item={target.item}
              update={update}
              pending={!!pending || target.key !== draft.target}
              staged={draft}
            />
            <button className="ws-btn" disabled={pending} onClick={() => set(undefined)}>
              Close objection
            </button>
          </div>
        </Modal>
      )}
    </>
  )
}
