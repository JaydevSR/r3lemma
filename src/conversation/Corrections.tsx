import { useState } from 'react'
import { Modal } from '../Dialogs'
import { locateQuote, readable } from '../impact'
import { progress } from '../decisions'
import { assessment } from '../review'
import type { Item } from '../model'
import type { Suggestion } from './types'
import { labels, type Action } from './ResearchActions'
import { changeText, kept, replaceOnce } from './passages'
import { useLocalEdit, type Context } from './useLocalEdit'
import { CompareConcern } from '../EvidenceComparison'

export function SavedPassages({ c, correct }: { c: Context; correct: (source: Item) => void }) {
  const doc = c.project.document
  const passages = kept(doc, c.turn.id)
  return (
    <>
      {passages.map(({ passage, item }) => {
        const support = assessment(item).inputs.filter((i) => passage.dependencies.includes(i.id))
        return (
          <section className="kept" key={passage.id}>
            <button
              className="inline-link"
              onClick={() => c.navigation.open(item.id, { turnId: c.turn.id, quote: passage.quote })}
            >
              Kept in {item.title}
            </button>
            <p>{passage.quote}</p>
            <small>
              {locateQuote(item, passage.quote)} ·{' '}
              {support.length ? 'Confirmed evidence' : 'Text only · support unknown'}
            </small>
            {support.map((s) => {
              const source = doc.items.find((i) => i.id === s.source)
              return (
                <div key={s.id} className="answer-actions">
                  <button
                    disabled={!source}
                    className="ws-btn"
                    onClick={() => c.navigation.open(s.source, { turnId: c.turn.id, quote: passage.quote })}
                  >
                    {s.title} {s.locator}
                  </button>
                  {source && (
                    <button className="ws-btn" onClick={() => correct(source)}>
                      Correct a value
                    </button>
                  )}
                </div>
              )
            })}
          </section>
        )
      })}
    </>
  )
}

export function Changes({ c }: { c: Pick<Context, 'navigation' | 'prepare' | 'project'> }) {
  const doc = c.project.document
  const items = c.navigation.concerns.filter((issue) => !progress(doc, issue).resolved)
  if (!items.length) return null
  return (
    <div className="conversation-changes">
      {items.map((issue) => {
        const before = readable(issue.before)
        const status = progress(doc, issue)
        const source = doc.items.find((i) => i.id === issue.source)
        return (
          <details className="kept" key={issue.key} open={items.length === 1 ? true : undefined}>
            <summary>
              {issue.reason} · {issue.name}
            </summary>
            {status.targets.map((t) => (
              <div key={t.key}>
                <strong>{t.item.title}</strong>
                <p>{t.quote}</p>
                <small>
                  {locateQuote(t.item, t.quote)} {t.locator} {t.last?.action}
                </small>
              </div>
            ))}
            <details>
              <summary>Recorded and current input</summary>
              <CompareConcern
                project={doc}
                concern={issue}
                prepare={(text, origin) =>
                  c.prepare({
                    excerpts: [{ id: crypto.randomUUID(), title: 'Compared input', text, locator: origin }],
                    question: 'How does this change affect the selected passage?',
                  })
                }
              />
            </details>
            <div className="answer-actions">
              <button className="ws-btn" onClick={() => c.navigation.inbox(issue.key)}>
                Review this change
              </button>
              {issue.reason === 'Evidence changed' && source && (
                <button
                  className="ws-btn"
                  onClick={() => {
                    const quotes = status.targets
                      .map((t) => t.quote)
                      .filter(Boolean)
                      .join('\n')
                    c.prepare({
                      question:
                        'Does the main conclusion still hold? Explain what changes and what survives. Propose revised wording for the supported sentence.\n\n' +
                        quotes,
                      excerpts: [
                        {
                          id: crypto.randomUUID(),
                          title: 'Recorded input · ' + issue.name,
                          text: before,
                          locator: '',
                        },
                      ],
                      projectSources: [source.id, ...new Set(status.targets.map((t) => t.item.id))],
                      onlyQuestion: false,
                    })
                  }}
                >
                  Does the main conclusion still hold?
                </button>
              )}
            </div>
          </details>
        )
      })}
    </div>
  )
}

type EditProposal = { suggestion: Suggestion; index: number }
export function Correction({
  c,
  target,
  proposal,
  close,
  choose = false,
}: {
  c: Context
  target: Item
  proposal?: EditProposal
  close: () => void
  choose?: boolean
}) {
  const { snapshot, busy, error, save } = useLocalEdit(c, close)
  const doc = snapshot.document
  const [id, select] = useState(choose ? '' : target.id)
  const source = doc.items.find((i) => i.id === id)
  const suggestion = proposal?.suggestion
  const stale =
    suggestion &&
    (!source || source.updated !== suggestion.revision || !source.summary.includes(suggestion.quote))
  const [value, set] = useState(suggestion?.text ?? source?.summary ?? '')
  const rewrite = suggestion?.kind === 'rewrite'
  const original = suggestion?.quote ?? source?.summary
  return (
    <Modal title={rewrite ? 'Review revised wording' : 'Correct a value'} close={busy ? undefined : close}>
      <div className="dialog-stack" data-unsaved={!!value && value !== original}>
        {choose && (
          <label className="ws-field">
            Which source?
            <select
              value={id}
              onChange={(e) => {
                select(e.target.value)
                set(doc.items.find((i) => i.id === e.target.value)?.summary ?? '')
              }}
            >
              <option value="">Choose one</option>
              {doc.items
                .filter((i) => i.kind === 'Data')
                .map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.title} · {i.id.slice(0, 8)}
                  </option>
                ))}
            </select>
          </label>
        )}
        {source && (
          <>
            <strong>
              {source.title} · {source.updated}
            </strong>
            <div className="ws-quote">{source.summary}</div>
            {suggestion && (
              <>
                <strong>Original passage · {suggestion.revision}</strong>
                <div className="ws-quote">{original}</div>
              </>
            )}
            <label className="ws-field">
              {rewrite ? 'Proposed wording' : 'Corrected text'}
              <textarea rows={7} data-focus value={value} onChange={(e) => set(e.target.value)} />
            </label>
            {stale && (
              <p role="alert">
                This proposal uses an earlier revision. Review the current record before making your own edit.
              </p>
            )}
            <p>
              Saving keeps the previous text in history. Existing answers, evidence reviews and objections
              remain unchanged.
            </p>
            {error && <p role="alert">{error}</p>}
            <div className="ws-actions">
              <button className="ws-btn" disabled={busy} onClick={close}>
                Cancel
              </button>
              <button
                className="ws-btn primary"
                disabled={busy || stale || !value.trim() || value === original}
                onClick={() => {
                  void save(
                    () =>
                      changeText(
                        doc,
                        source,
                        suggestion ? replaceOnce(source.summary, suggestion.quote, value) : value,
                        rewrite ? 'Reviewed and changed a draft passage.' : 'Corrected the saved source.',
                      ),
                    proposal ? { runId: c.run!.id, index: proposal.index, accepted: true } : undefined,
                  )
                }}
              >
                {rewrite ? 'Accept wording' : 'Confirm correction'}
              </button>
            </div>
          </>
        )}
      </div>
    </Modal>
  )
}

export function Proposals({ c, expanded, act }: { c: Context; expanded: boolean; act: (a: Action) => void }) {
  const [active, set] = useState<EditProposal>()
  const actions = c.run?.chat?.suggestions ?? []
  const { busy, error, save } = useLocalEdit(c, () => {})
  const pending = actions
    .map((suggestion, index) => ({ suggestion, index }))
    .filter(
      ({ index, suggestion }) =>
        !(
          suggestion.kind === 'explore' && c.project.journal.threads.some((t) => t.id === c.turn.id && t.fork)
        ) && !c.project.journal.decisions.some((d) => d.runId === c.run?.id && d.index === index),
    )
  return (
    <>
      {pending.slice(0, expanded ? undefined : 1).map((p) => {
        const s = p.suggestion
        const item = c.project.document.items.find((i) => i.id === s.targetId)
        const stale = !!s.targetId && item?.updated !== s.revision
        return (
          <div className="kept" key={p.index}>
            <strong>
              {labels[s.kind]} {s.targetId && ' · ' + (item?.title ?? 'Missing record')}
            </strong>
            <p>
              {s.quote &&
                (s.kind === 'correct' || s.kind === 'rewrite' ? (
                  <>
                    <del>{s.quote}</del> →{' '}
                  </>
                ) : (
                  <q>{s.quote}</q>
                ))}{' '}
              {s.text}
            </p>
            {stale && (
              <p role="status">
                The record changed or is missing. Check the original request before making a new proposal.
              </p>
            )}
            <div className="answer-actions">
              <button
                className="ws-btn"
                disabled={
                  (!!s.targetId && !item) || (stale && s.kind !== 'correct' && s.kind !== 'rewrite') || busy
                }
                onClick={() => {
                  if (s.kind === 'correct' || s.kind === 'rewrite') set(p)
                  else if (s.kind === 'explore') c.explore({ turnId: c.turn.id, quote: c.quote }, s.text)
                  else act({ ...p, kind: s.kind })
                }}
              >
                Review proposal
              </button>
              <button
                className="ws-btn"
                disabled={busy}
                onClick={() => void save(undefined, { runId: c.run!.id, index: p.index, accepted: false })}
              >
                Dismiss
              </button>
            </div>
          </div>
        )
      })}
      {error && <p role="alert">{error}</p>}
      {active && (
        <Correction
          c={c}
          target={c.project.document.items.find((i) => i.id === active.suggestion.targetId)!}
          proposal={active}
          close={() => set(undefined)}
        />
      )}
    </>
  )
}
