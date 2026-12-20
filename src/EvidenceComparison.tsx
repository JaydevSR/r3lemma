import { useMemo, useRef, useState } from 'react'
import { changedSpan, lineChanges } from './evidenceDiff'
import { readable, type Concern } from './impact'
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
  old,
  label,
  stage,
  action,
}: {
  lines: string[]
  start: number
  count: number
  other: string[]
  old: boolean
  label: string
  stage?: Props['stage']
  action?: string
}) {
  const root = useRef<HTMLDivElement>(null)
  const range = count > 1 ? start + 1 + '–' + (start + count) : String(start + 1)
  const origin = label + ' · ' + (count === 1 ? 'line ' : 'lines ') + range
  return (
    <section className="difference-side">
      <strong>{label}</strong>
      {!count ? (
        <p>No corresponding line</p>
      ) : (
        <>
          <small>
            {old ? 'Removed' : 'Inserted'} · {range}
          </small>
          {start > 0 && <pre className="difference-context">{lines[start - 1]}</pre>}
          <div ref={root} tabIndex={0} className="changed-lines" aria-label={origin}>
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
              className="ins-text"
              onClick={() => {
                const selection = window.getSelection()
                const selected =
                  selection?.rangeCount &&
                  root.current?.contains(selection.getRangeAt(0).commonAncestorContainer)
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
}: Props) {
  const [at, jump] = useState(0)
  const result = useMemo(
    () => (before !== null && after !== null ? lineChanges(before, after) : undefined),
    [before, after],
  )
  const blocks = result?.blocks ?? []
  const index = Math.min(at, blocks.length - 1)
  const change = blocks[index]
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
      {change && result && (
        <>
          <div className="difference-controls">
            <button className="ins-text" disabled={index === 0} onClick={() => jump(index - 1)}>
              Previous change
            </button>
            <span role="status">
              Change {index + 1} of {blocks.length}
            </span>
            <button
              className="ins-text"
              disabled={index === blocks.length - 1}
              onClick={() => jump(index + 1)}
            >
              Next change
            </button>
          </div>
          {result.grouped && <small>Large difference grouped into one range.</small>}
          {stage && <small>Select text in a changed line to use it, or use the whole changed range.</small>}
          <div className="evidence-comparison" key={index}>
            <Side
              lines={result.old}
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
  concern: c,
  update,
  pending,
  prepare,
}: {
  project: Project
  concern: Concern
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
  const target = targets.find((t) => t.key === id) ?? targets[0]
  const edge = project.items
    .flatMap((i) => assessment(i).inputs)
    .find((d) => d.source === c.source && d.recorded === c.before)
  const unverified = /File |version unavailable/i.test(c.reason)
  const before = c.before ? readable(c.before) : null
  const after = c.after && c.after !== 'unavailable' ? readable(c.after) : null
  const metadata = before === after && c.before !== c.after
  async function stage(selection: Selection) {
    if (!target || pending || checking) return
    check(true)
    try {
      const latest = await desktop.open(project.id)
      const now = latest.document.items.find((i) => i.id === target.item.id)
      const input = latest.document.items.find((i) => i.id === c.source)
      if (
        !now ||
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
      warn(String(error))
    } finally {
      check(false)
    }
  }
  return (
    <>
      {targets.length > 1 && (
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
      {target && (
        <div className="evidence-text">
          <strong>
            {target.item.title} · {target.locator} · {target.item.updated}
          </strong>
          <p>{target.quote || assessment(target.item).claim || target.item.summary}</p>
        </div>
      )}
      <EvidenceComparison
        before={metadata ? c.before : before}
        after={metadata ? c.after : after}
        name={c.name + ' · ' + c.reason}
        oldLabel={'Recorded' + (edge ? ' · ' + edge.revision + ' · ' + edge.locator : '')}
        newLabel={'Current' + (source ? ' · ' + source.updated + ' · ' + (source.locator ?? '') : '')}
        unverified={unverified}
        stage={!pending && !unverified && (update || prepare) ? stage : undefined}
        action={prepare ? 'Prepare follow-up' : 'Stage objection'}
      />
      {error && <p role="alert">{error}</p>}
      {draft && update && target && (
        <Modal title="Review proposed objection" close={() => set(undefined)}>
          <div className="dialog-stack">
            <strong>{target.item.title}</strong>
            <Objection
              item={target.item}
              update={update}
              pending={!!pending || target.key !== draft.target}
              staged={draft}
            />
            <button className="ws-btn" onClick={() => set(undefined)}>
              Close objection
            </button>
          </div>
        </Modal>
      )}
    </>
  )
}
