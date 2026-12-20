import { useState, useEffect } from 'react'
import { uid } from './model'
import { assessment, revision } from './review'
import { progress, record, type Action, type Citation } from './decisions'
import type { Concern } from './impact'
import type { Item, Project, Update } from './model'
import { readable } from './impact'

export function Objection({
  item,
  update,
  pending,
  citation,
  staged,
}: {
  item: Item
  update: Update
  pending: boolean
  citation?: Citation
  staged?: { subject: string; evidence: string }
}) {
  const [reason, set] = useState(citation?.excerpt ?? '')
  const [evidence, note] = useState(staged?.evidence ?? '')
  const [correction, propose] = useState('')
  const [base, bind] = useState(staged?.subject ?? '')
  const [saved, report] = useState(false)
  const subject = revision(item)
  const stale = !!base && base !== subject
  return (
    <details className="review-box" open={!!citation || !!staged}>
      <summary>{citation ? 'Use review excerpt' : 'Raise objection'}</summary>
      <p>{assessment(item).claim || item.summary}</p>
      <fieldset
        disabled={pending}
        onChange={() => {
          if (!base) bind(subject)
          report(false)
        }}
      >
        <label>
          Objection
          <textarea rows={2} value={reason} onChange={(e) => set(e.target.value)} />
        </label>
        <label>
          Evidence
          {staged ? (
            <textarea rows={5} value={evidence} onChange={(e) => note(e.target.value)} />
          ) : (
            <input value={evidence} onChange={(e) => note(e.target.value)} />
          )}
        </label>
        <label>
          Proposed correction (optional)
          <input value={correction} onChange={(e) => propose(e.target.value)} />
        </label>
        {stale && (
          <button className="ins-text" onClick={() => bind(subject)}>
            Wording changed · Use displayed revision
          </button>
        )}
        <button
          className="ins-button"
          disabled={stale || !reason.trim() || saved}
          onClick={() => {
            update((p) =>
              record(
                p.items.find((i) => i.id === item.id)!,
                'Objection',
                '',
                reason.trim(),
                '',
                evidence,
                correction,
                citation,
              ),
            )
            set('')
            note('')
            propose('')
            bind('')
            report(true)
          }}
        >
          Save objection
        </button>
        {saved && <small role="status">Objection recorded</small>}
      </fieldset>
    </details>
  )
}

export type DecisionProps = {
  project: Project
  update: Update
  pending: boolean
  concern: Concern
  inbox?: { revision: number; next?: () => void; editing: (key: string) => void }
}
export function Decisions({ project: p, concern: c, update, pending, inbox }: DecisionProps) {
  const { targets, history, remaining, resolved } = progress(p, c)
  const [selected, select] = useState('')
  const [base, bind] = useState('')
  const [reason, set] = useState('')
  const [choice, choose] = useState<Action>('Keep wording')
  const [submitted, wait] = useState<{ id: string; revision: number; advance: boolean }>()
  function clear() {
    select('')
    set('')
    bind('')
    choose('Keep wording')
    inbox?.editing('')
  }
  useEffect(() => {
    // The optimistic document already contains this entry during a write.
    // Only the acknowledged project revision may clear the note or move focus.
    if (!submitted || pending || !inbox) return
    const saved = history.find((h) => h.record.id === submitted.id)
    if (inbox.revision <= submitted.revision || !saved || saved.record.subject !== revision(saved.item)) {
      wait(undefined)
      return
    }
    wait(undefined)
    clear()
    if (submitted.advance) inbox.next?.()
  }, [pending, submitted, inbox?.revision])
  const target = targets.find((t) => t.key === selected) ?? targets.find((t) => !t.done) ?? targets[0]
  if (!target) return null
  const { item, last, subject, key } = target
  const stale = !!base && base !== subject
  const correction = choice === 'Confirm correction'
  const corrected =
    last?.action === 'Needs revision' && last.subject !== subject && wordingChanged(last.subject, subject)
  function save(action: Action, advance = false) {
    if (pending || submitted) return
    const id = uid()
    if (inbox && action !== 'Sign off' && action !== 'Reopen') {
      select(key)
      wait({ id, revision: inbox.revision, advance })
    }
    update((doc) => {
      const owner = doc.items.find((i) => i.id === item.id)!
      if (action === 'Sign off' || action === 'Reopen')
        record(owner, action, c.key, '', '', JSON.stringify(targets.map((t) => t.last?.id).sort()))
      else
        record(
          owner,
          action,
          c.key,
          reason.trim(),
          key,
          '',
          action === 'Needs revision'
            ? reason.trim()
            : correction
              ? assessment(owner).claim || owner.summary
              : '',
          undefined,
          id,
        )
    })
    if (!inbox) clear()
  }
  return (
    <div>
      <strong>{resolved ? 'Signed off' : remaining + ' awaiting a decision'}</strong>
      <fieldset disabled={pending}>
        {!resolved && (
          <>
            <select
              aria-label="Review target"
              value={key}
              disabled={!!inbox && !!reason}
              onChange={(e) => {
                select(e.target.value)
                bind('')
                set('')
                choose('Keep wording')
              }}
            >
              {targets.map((t) => (
                <option key={t.key} value={t.key}>
                  {t.done ? '✓ ' : ''}
                  {t.item.title} {t.quote || t.locator ? ' · ' + (t.quote || t.locator) : ''}
                </option>
              ))}
            </select>
            <blockquote>{assessment(item).claim || item.summary}</blockquote>
            {last && (
              <small>
                {last.action} · {last.reason}
                {last.subject !== subject ? ' · Previous revision' : ''}
              </small>
            )}
            <select
              aria-label="Decision"
              value={choice}
              onChange={(e) => {
                choose(e.target.value as Action)
                bind(subject)
              }}
            >
              <option>Keep wording</option>
              <option>Needs revision</option>
              {item.kind === 'Result' && <option>Keep historical</option>}
              {corrected && <option>Confirm correction</option>}
            </select>
            <label>
              {choice === 'Needs revision' ? 'Proposed change' : 'Reason'}
              <textarea
                rows={2}
                value={reason}
                onChange={(e) => {
                  if (!base) bind(subject)
                  inbox?.editing(e.target.value ? c.key : '')
                  set(e.target.value)
                }}
              />
            </label>
            {stale && (
              <button className="ins-text" onClick={() => bind(subject)}>
                Review changed wording again
              </button>
            )}
            <button
              className="ins-button"
              disabled={stale || !reason.trim() || (correction && !corrected)}
              onClick={() => save(choice)}
            >
              Record decision
            </button>
            {inbox?.next && (
              <button
                className="ins-button"
                disabled={!!submitted || stale || !reason.trim() || (correction && !corrected)}
                onClick={() => save(choice, true)}
              >
                Save and next
              </button>
            )}
            {inbox && reason && (
              <button className="ins-text" onClick={clear}>
                Discard note
              </button>
            )}
          </>
        )}
        {remaining === 0 && !(inbox && reason) && (
          <button className="ins-button ins-primary" onClick={() => save(resolved ? 'Reopen' : 'Sign off')}>
            {resolved ? 'Reopen concern' : 'Sign off'}
          </button>
        )}
      </fieldset>
      {!!history.length && (
        <details>
          <summary>Decision history · {history.length}</summary>
          {history.map(({ item, record: r }) => (
            <div className="review-note" key={r.id}>
              <strong>
                {item.title} · {r.action}
              </strong>
              <small>{new Date(r.created).toLocaleString()}</small>
              <p>{r.reason}</p>
              {r.action === 'Objection' && <p>{r.evidence}</p>}
              <p>{r.correction}</p>
              {r.citation && (
                <p>
                  Original answer · {r.citation.run.slice(0, 8)} ·{' '}
                  {new Date(r.citation.answer).toLocaleString()} · Reviewer excerpt ·{' '}
                  {r.citation.review.slice(0, 8)} · {r.citation.excerpt}
                </p>
              )}
              <details>
                <summary>Recorded revision</summary>
                <div className="evidence-text">{readable(r.subject)}</div>
              </details>
            </div>
          ))}
        </details>
      )}
    </div>
  )
}

function wordingChanged(previous: string, current: string) {
  try {
    const a = JSON.parse(previous),
      b = JSON.parse(current)
    return [0, 1, 2, 3, 4, 8, 9, 10].some((index) => a[index] !== b[index])
  } catch {
    return false
  }
}
