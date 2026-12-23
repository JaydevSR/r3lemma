import { RichText } from './RichText'
import { usePaneFocus } from './usePaneFocus'
import { useRef, useState } from 'react'
import { ArrowUpRight, Check, Plus, X } from 'lucide-react'
import { displayTime } from './displayTime'
import { useReviewSave } from './useReviewSave'
import { locateQuote } from './impact'
import { assessment, dependency, evidenceRevision, recommended, revision, saveAssessment } from './review'
import { draftQuote } from './passageReview'
import type { Item, Project, Update } from './model'
import './review.css'

export type ReviewProps = {
  item: Item
  project: Project
  update: Update
  pending: boolean
  open: (id: string) => void
}

export function AssessmentEditor({ project: p, item, open, update, pending }: ReviewProps) {
  const current = assessment(item)
  const editor = useRef<HTMLFieldSetElement>(null)
  const focusPane = usePaneFocus()
  const edit = useRef<HTMLButtonElement>(null)
  const [notice, report] = useState('')
  const [draft, set] = useState<typeof current>()
  const [base, setBase] = useState('')
  const [choice, choose] = useState('')
  const [locator, locate] = useState('')
  const [quote, quotePassage] = useState('')
  const finding = item.kind === 'Result'
  const related = p.links.filter((l) => l.from === item.id || l.to === item.id)
  const sources = p.items
    .filter((i) => i !== item)
    .flatMap<{ key: string; i: Item; l: (typeof related)[number] | undefined; group: number }>((i) => {
      const connected = related.filter((l) => l.to === i.id || l.from === i.id)
      return connected.length
        ? connected.map((l) => ({ key: 'link-' + l.id, i, l, group: recommended(l, item.id) ? 0 : 1 }))
        : [{ key: 'item-' + i.id, i, l: undefined, group: item.contextIds?.includes(i.id) ? 1 : 2 }]
    })
    .sort((a, b) => a.group - b.group)
  const selected = sources.find((s) => s.key === choice)
  const value = draft ?? current
  const stale =
    draft &&
    (base !== revision(item) ||
      draft.inputs.some(
        (d) =>
          !current.inputs.includes(d) &&
          !current.inputs.some((old) => old.id === d.id) &&
          !p.items.some((i) => i.id === d.source && revision(i) === d.recorded),
      ))
  const duplicate =
    selected &&
    value.inputs.some(
      (d) =>
        d.source === selected.i.id &&
        d.locator === locator.trim() &&
        d.quote === quote.trim() &&
        d.link?.id === selected.l?.id &&
        d.recorded === evidenceRevision(selected.i, d),
    )
  const changed = !!draft && JSON.stringify(current) !== JSON.stringify(draft)
  const typed = !!(draft && (changed || choice || locator || quote))
  const { busy, error, submit } = useReviewSave(
    pending,
    revision(item),
    (id) => item.history.some((entry) => entry.id === id),
    () => {
      reset()
      report('Review details saved.')
    },
  )
  function reset() {
    set(undefined)
    choose('')
    locate('')
    quotePassage('')
    focusPane(() => edit.current?.focus({ preventScroll: true }))
  }
  return (
    <details className="review-box" data-review-note={typed} data-unsaved={typed}>
      <summary>
        {finding ? 'Claim and evidence' : 'Passage dependencies'} · {value.inputs.length}
      </summary>
      <div className="review-stack">
        <small>
          {finding ? 'Your assessment' : 'Supporting material'} · The original wording and links stay in the
          project.
        </small>
        <fieldset ref={editor} className="review-stack" disabled={busy}>
          {finding &&
            (['claim', 'assumptions', 'limits'] as const).map((field, index) => {
              const name = ['Claim', 'Assumptions', 'Limits'][index]
              return draft ? (
                <label className="ws-field" key={field}>
                  {name}
                  <textarea
                    rows={2}
                    value={value[field]}
                    onChange={(e) => set({ ...value, [field]: e.target.value })}
                  />
                </label>
              ) : (
                <div key={field}>
                  <strong>{name}</strong>
                  <div>
                    <RichText>{value[field] || 'Not recorded'}</RichText>
                  </div>
                </div>
              )
            })}
          {!!value.inputs.length && <strong>Confirmed dependencies</strong>}
          {value.inputs.map((input) => {
            const source = p.items.find((i) => i.id === input.source)
            const wording = draftQuote(item, input)
            return (
              <div key={input.id} className="review-note">
                <div className="review-actions">
                  {source && !draft ? (
                    <button className="review-link-button" onClick={() => open(input.source)}>
                      {source.title} <ArrowUpRight aria-hidden />
                    </button>
                  ) : (
                    <strong>{input.title}</strong>
                  )}
                  {draft && (
                    <button
                      className="ws-btn quiet compact"
                      aria-label={'Remove dependency · ' + input.title}
                      onClick={() => set({ ...draft, inputs: value.inputs.filter((d) => d.id !== input.id) })}
                    >
                      <X aria-hidden />
                      Remove dependency
                    </button>
                  )}
                </div>
                <small title={input.revision}>
                  {[input.link?.label, input.locator, 'Recorded ' + displayTime(input.revision)]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
                {!source ? (
                  <small className="review-caution">Source unavailable</small>
                ) : (
                  evidenceRevision(source, input) !== input.recorded && (
                    <small className="review-caution">Evidence changed since first recorded</small>
                  )
                )}
                {input.quote && (
                  <>
                    <blockquote>
                      <RichText>{wording || input.quote}</RichText>
                    </blockquote>
                    <small>{wording ? locateQuote(item, wording) : 'Removed from draft'}</small>
                  </>
                )}
              </div>
            )
          })}
          {!draft ? (
            <div className="review-actions">
              <button
                ref={edit}
                className="ws-btn"
                onClick={() => {
                  report('')
                  setBase(revision(item))
                  set(current)
                  focusPane(() => editor.current?.querySelector<HTMLElement>('textarea,select')?.focus())
                }}
              >
                {finding ? 'Edit claim and evidence' : 'Edit dependencies'}
              </button>
              {notice && <small role="status">{notice}</small>}
            </div>
          ) : (
            <>
              <label className="ws-field">
                This {finding ? 'finding' : 'passage'} relies on
                <select
                  value={choice}
                  onChange={(e) => {
                    choose(e.target.value)
                    locate(sources.find((s) => s.key === e.target.value)?.l?.locator ?? '')
                  }}
                >
                  <option value="">Select supporting material…</option>
                  {['Suggested by link direction', 'Related or selected', 'Other project items'].map((name, g) => (
                    <optgroup key={name} label={name}>
                      {sources
                        .filter((s) => s.group === g)
                        .map(({ i, l, key }) => (
                          <option key={key} value={key}>
                            {[i.title, l?.label || i.kind, l?.locator].filter(Boolean).join(' · ')}
                          </option>
                        ))}
                    </optgroup>
                  ))}
                </select>
              </label>
              <small>
                Links give background until you confirm a dependency. Only confirmed inputs affect review.
              </small>
              {selected && (
                <div className="review-stack review-dependency">
                  <div>
                    <strong>{selected.i.title}</strong>
                    <small title={selected.i.updated}>
                      {selected.i.kind} · {displayTime(selected.i.updated)}
                    </small>
                    <div>
                      <RichText>
                        {assessment(selected.i).claim || selected.i.summary || selected.i.objective}
                      </RichText>
                    </div>
                  </div>
                  <label className="ws-field">
                    Source locator
                    <input value={locator} onChange={(e) => locate(e.target.value)} />
                  </label>
                  <label className="ws-field">
                    Quote from this {finding ? 'finding' : 'passage'}
                    <textarea
                      value={quote}
                      rows={2}
                      placeholder="Optional exact words to find later"
                      onChange={(e) => quotePassage(e.target.value)}
                    />
                  </label>
                  {quote.trim() && <small>{locateQuote({ ...item, assessment: value }, quote.trim())}</small>}
                  {duplicate && <p role="status">This passage already has that dependency.</p>}
                  <div className="review-actions">
                    <button
                      className="ws-btn"
                      disabled={duplicate || !!stale}
                      onClick={() => {
                        const d = dependency(selected.i, locator.trim(), quote.trim(), selected.l)
                        set({ ...draft, inputs: [...draft.inputs, d] })
                        choose('')
                        locate('')
                        quotePassage('')
                        editor.current?.querySelector('select')?.focus({ preventScroll: true })
                      }}
                    >
                      <Plus aria-hidden />
                      Confirm dependency
                    </button>
                  </div>
                </div>
              )}
              {stale && !busy && <p role="alert">This record changed. Copy your draft and reopen it to compare.</p>}
              {error && <p role="alert">{error}</p>}
              <div className="review-actions">
                <button
                  className="ws-btn primary"
                  disabled={!!stale || !!choice || !changed}
                  onClick={() => submit((id) => update((doc) => saveAssessment(doc, item.id, draft, id)))}
                >
                  <Check aria-hidden />
                  Save review details
                </button>
                <button className="ws-btn quiet" onClick={reset}>
                  Cancel
                </button>
              </div>
            </>
          )}
        </fieldset>
      </div>
    </details>
  )
}
