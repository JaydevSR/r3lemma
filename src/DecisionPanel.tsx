import { RichText } from './RichText'
import { useRef, useState } from 'react'
import { ArrowRight, Check, History, RotateCcw } from 'lucide-react'
import { assessment, revision } from './review'
import { progress, record, currentDecision, decisionContext, type Action, type Citation, type ReviewTarget } from './decisions'
import { readable, type Concern } from './impact'
import type { Item, Project, Update } from './model'
import { displayTime } from './displayTime'
import { currentComparison, useReviewSave } from './useReviewSave'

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
  const subject = revision(item)
  const [reason, set] = useState(citation?.excerpt ?? '')
  const [evidence, note] = useState(staged?.evidence ?? '')
  const [correction, propose] = useState('')
  const [base, bind] = useState(staged?.subject ?? subject)
  const [edited, edit] = useState(false)
  const [saved, report] = useState(false)
  const stale = base !== subject && (edited || !!citation || !!staged)
  const dirty = edited && !!(reason || evidence || correction)
  const duplicate = item.reviewLog?.some(
    (r) =>
      r.action === 'Objection' &&
      r.subject === subject &&
      r.reason === reason.trim() &&
      r.evidence === evidence &&
      r.correction === correction &&
      r.citation?.review === citation?.review &&
      r.citation?.excerpt === citation?.excerpt,
  )
  const { busy, error, submit } = useReviewSave(
    pending,
    subject,
    (id) => !!item.reviewLog?.some((r) => r.id === id),
    () => {
      set('')
      note('')
      propose('')
      edit(false)
      report(true)
    },
  )
  return (
    <details className="review-box" open={!!citation || !!staged} data-review-note={dirty} data-unsaved={dirty}>
      <summary>{citation ? 'Use review excerpt' : 'Raise objection'}</summary>
      <div className="review-stack">
        <div>
          <small title={item.updated}>Current wording · {displayTime(item.updated)}</small>
          <blockquote>
            <RichText>{assessment(item).claim || item.summary || item.objective}</RichText>
          </blockquote>
        </div>
        {citation && (
          <div>
            <small>Reviewer excerpt · {citation.review.slice(0, 8)}</small>
            <blockquote>
              <RichText>{citation.excerpt}</RichText>
            </blockquote>
          </div>
        )}
        <fieldset
          className="review-stack"
          disabled={busy}
          onChange={() => {
            if (!edited && !staged && !citation) bind(subject)
            edit(true)
            report(false)
          }}
        >
          <label className="ws-field">
            Objection
            <textarea rows={2} value={reason} onChange={(e) => set(e.target.value)} />
          </label>
          <label className="ws-field">
            Evidence
            <textarea rows={staged ? 5 : 2} value={evidence} onChange={(e) => note(e.target.value)} />
          </label>
          <label className="ws-field">
            Proposed correction (optional)
            <input value={correction} onChange={(e) => propose(e.target.value)} />
          </label>
          {stale && (
            <div role="alert">
              <p>The wording has changed since you began this objection.</p>
              {staged ? (
                <small>Compare the new version and select the evidence again.</small>
              ) : (
                <button className="review-link-button" onClick={() => bind(subject)}>
                  Wording changed · Use displayed revision
                </button>
              )}
            </div>
          )}
          {duplicate && <p role="status">This objection is already recorded for these words.</p>}
          {error && <p role="alert">{error}</p>}
          <div className="review-actions">
            <button
              className="ws-btn primary"
              disabled={stale || !reason.trim() || saved || duplicate}
              onClick={() =>
                submit((id) =>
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
                      id,
                    ),
                  ),
                )
              }
            >
              Save objection
            </button>
            {saved && <small role="status">Objection recorded</small>}
            {!saved && <small>Opens a separate concern for your review.</small>}
          </div>
        </fieldset>
      </div>
    </details>
  )
}

export type InboxActions = {
  position?: (stop: import('./ImpactPanel').ReviewStop) => void
  next?: () => void
  editing: (key: string) => void
  completed?: (action: Action) => void
}
type DecisionProps = {
  project: Project
  update: Update
  pending: boolean
  concern: Concern
  target: ReviewTarget
  superseded: boolean
  editing: (dirty: boolean) => void
  inbox?: InboxActions
  historyOpen: boolean
  toggleHistory: (open: boolean) => void
}
export function Decisions({
  project: p,
  concern: c,
  update,
  pending,
  target,
  superseded,
  editing,
  inbox,
  historyOpen,
  toggleHistory,
}: DecisionProps) {
  const { targets, history, remaining, resolved } = progress(p, c)
  const { item, last, corrected, key } = target
  const [base, bind] = useState('')
  const [reason, set] = useState('')
  const [choice, choose] = useState<Action>('Keep wording')
  const [status, report] = useState('')
  const advance = useRef(false)
  const action = useRef<Action>('Keep wording')
  const result = useRef<HTMLDivElement>(null)
  const context = decisionContext(p, c)
  const { busy, checking, error, submit, clearError } = useReviewSave(
    pending,
    context,
    (id) => history.some((h) => h.record.id === id && currentDecision(h.item, h.record)),
    () => {
      clear()
      report(
        action.current === 'Sign off'
          ? 'Concern signed off.'
          : action.current === 'Reopen'
            ? 'Concern reopened.'
            : 'Decision recorded.',
      )
      if (advance.current && inbox?.next) inbox.next()
      else {
        inbox?.completed?.(action.current)
        requestAnimationFrame(() => result.current?.focus({ preventScroll: true }))
      }
    },
  )
  const stale = !!base && base !== context
  const correction = choice === 'Confirm correction'
  const duplicate = last?.action === choice && !target.stale && last.reason === reason.trim()
  const cannotSave = busy || superseded || stale || !reason.trim() || (correction && !corrected) || duplicate
  function clear() {
    set('')
    bind('')
    choose('Keep wording')
    editing(false)
    report('')
    clearError()
  }
  const canSignTogether = targets.length === 1 && item.kind === 'Section' &&
    !!target.original && (choice === 'Keep wording' || correction) && target.location === 'Exact quote'
  function save(next: Action, move = false, finish = false) {
    const sign = next === 'Sign off' || next === 'Reopen'
    if (busy || superseded || (finish && !canSignTogether) || (sign ? remaining || reason : cannotSave)) return
    action.current = finish ? 'Sign off' : next
    advance.current = move
    void submit(
      (id) =>
        update((doc) => {
          const owner = doc.items.find((i) => i.id === item.id)!
          if (sign)
            record(
              owner,
              next,
              c.key,
              '',
              '',
              JSON.stringify(targets.map((t) => t.last?.id).sort()),
              '',
              undefined,
              id,
            )
          else {
            const decision = record(
              owner,
              next,
              c.key,
              reason.trim(),
              key,
              '',
              next === 'Needs revision'
                ? reason.trim()
                : correction
                  ? target.quote || assessment(owner).claim || owner.summary
                  : '',
              undefined,
              id,
            )
            if (finish) record(owner, 'Sign off', c.key, '', '', JSON.stringify([decision.id]))
          }
        }),
      () => currentComparison(p, c),
    )
  }
  return (
    <section
      className="review-stack review-decision"
      aria-label="Researcher’s decision"
      data-review-note={!!reason}
      data-unsaved={!!reason}
    >
      <div className="review-actions">
        <strong>Researcher’s decision</strong>
        <span className="ws-badge" data-outstanding={!!remaining}>
          {resolved ? 'Signed off' : remaining ? remaining + ' awaiting a decision' : 'Ready for sign-off'}
        </span>
      </div>
      {last && (
        <div className="review-note">
          <strong>
            {last.action}
            {target.stale ? ' · Previous revision' : ''}
          </strong>
          <div>
            <RichText>{last.reason}</RichText>
          </div>
        </div>
      )}
      <fieldset className="review-stack" disabled={busy}>
        {!resolved && (
          <>
            <label className="ws-field">
              Decision
              <select
                aria-label="Decision"
                value={choice}
                onChange={(e) => {
                  choose(e.target.value as Action)
                  if (!base) bind(context)
                  report('')
                }}
              >
                <option>Keep wording</option>
                <option>Needs revision</option>
                {item.kind === 'Result' && <option>Keep historical</option>}
                {corrected && <option>Confirm correction</option>}
              </select>
            </label>
            {choice === 'Needs revision' && (
              <small>The decision stays open until you edit the wording and confirm the correction.</small>
            )}
            {choice === 'Keep historical' && (
              <small>Retain the finding as an account of the earlier evidence.</small>
            )}
            <label className="ws-field">
              {choice === 'Needs revision' ? 'Proposed change' : 'Reason'}
              <textarea
                rows={2}
                value={reason}
                onChange={(e) => {
                  if (!base) bind(context)
                  editing(!!e.target.value)
                  set(e.target.value)
                  report('')
                }}
              />
            </label>
            {superseded && (
              <p role="alert">
                This comparison is out of date. Copy your note before discarding it to see the latest check.
              </p>
            )}
            {stale && !busy && !superseded && (
              <div role="alert">
                <p>The wording or review changed. Check this passage again before recording your decision.</p>
                <button
                  className="review-link-button"
                  onClick={() => {
                    bind(context)
                    choose('Keep wording')
                  }}
                >
                  Review changed wording again
                </button>
              </div>
            )}
            {duplicate && !busy && <p role="status">This decision is already recorded for the current version.</p>}
            <div className="review-actions">
              <button
                className={'ws-btn' + (remaining ? ' primary' : '')}
                disabled={cannotSave}
                onClick={() => save(choice)}
              >
                Record decision
              </button>
              {canSignTogether && (
                <button className="ws-btn" disabled={cannotSave} onClick={() => save(choice, false, true)}>
                  Record and sign off
                </button>
              )}
              {inbox?.next && (
                <button className="ws-btn" disabled={cannotSave} onClick={() => save(choice, true)}>
                  Save and next <ArrowRight aria-hidden />
                </button>
              )}
              {reason && (
                <button className="ws-btn quiet" onClick={clear}>
                  Discard note
                </button>
              )}
            </div>
          </>
        )}
        {remaining === 0 && !reason && (
          <div className="review-actions">
            <button className="ws-btn primary" onClick={() => save(resolved ? 'Reopen' : 'Sign off')}>
              {resolved ? <RotateCcw aria-hidden /> : <Check aria-hidden />}
              {resolved ? 'Reopen concern' : 'Sign off'}
            </button>
            <small>Applies only to this concern and its recorded revisions.</small>
          </div>
        )}
      </fieldset>
      {error && !superseded && <p role="alert">{error}</p>}
      <div ref={result} className="review-receipt" role="status" tabIndex={-1}>
        {checking ? 'Checking current evidence…' : status}
      </div>
      {!!history.length && (
        <details open={historyOpen}>
          <summary
            onClick={(event) => {
              event.preventDefault()
              toggleHistory(!historyOpen)
            }}
          >
            Decision history · {history.length}
          </summary>
          {[...history].reverse().map(({ item, record: r }) => (
            <div className="review-note" key={r.id}>
              <strong>
                <History size={14} aria-hidden /> {item.title} · {r.action}
              </strong>
              <small title={r.created}>
                {displayTime(r.created)} · {currentDecision(item, r) ? 'Current revision' : 'Earlier revision'}
              </small>
              {r.reason && (
                <div>
                  <RichText>{r.reason}</RichText>
                </div>
              )}
              {r.action === 'Objection' && r.evidence && (
                <div>
                  <RichText>{r.evidence}</RichText>
                </div>
              )}
              {r.correction && r.reason !== r.correction && <p>{r.correction}</p>}
              {r.citation && (
                <p>
                  Original answer · {r.citation.run.slice(0, 8)} · {displayTime(r.citation.answer)} · Reviewer
                  excerpt · {r.citation.review.slice(0, 8)} · {r.citation.excerpt}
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
    </section>
  )
}
