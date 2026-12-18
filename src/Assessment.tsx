import { useState } from 'react'
import { assessment, dependency, recommended, revision, saveAssessment } from './review'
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
  function reset() {
    set(undefined)
    choose('')
    locate('')
    quotePassage('')
  }
  return (
    <details className="review-box">
      <summary>
        {finding ? 'Claim and evidence' : 'Passage dependencies'} · {value.inputs.length}
      </summary>
      {finding &&
        (['claim', 'assumptions', 'limits'] as const).map((field, index) => (
          <label key={field}>
            {['Claim', 'Assumptions', 'Limits'][index]}
            {draft ? (
              <textarea
                rows={2}
                value={value[field]}
                onChange={(e) => set({ ...value, [field]: e.target.value })}
              />
            ) : (
              <p>{value[field] || 'Not recorded'}</p>
            )}
          </label>
        ))}
      {value.inputs.map((input) => (
        <div key={input.id} className="review-note">
          <button
            className="ins-text"
            disabled={!!draft || !p.items.some((i) => i.id === input.source)}
            onClick={() => open(input.source)}
          >
            {input.title} ↗
          </button>
          <small>
            {input.locator} · recorded {new Date(input.revision).toLocaleString()}
          </small>
          {input.quote && <blockquote>{input.quote}</blockquote>}
          {draft && (
            <button
              className="ins-text"
              onClick={() => set({ ...draft, inputs: value.inputs.filter((d) => d !== input) })}
            >
              Remove dependency
            </button>
          )}
        </div>
      ))}
      {!draft ? (
        <button
          className="ins-button"
          onClick={() => {
            setBase(revision(item))
            set(current)
          }}
        >
          {finding ? 'Edit claim and evidence' : 'Edit dependencies'}
        </button>
      ) : (
        <fieldset disabled={pending}>
          <label>
            This {finding ? 'finding' : 'passage'} relies on
            <select
              value={choice}
              onChange={(e) => {
                choose(e.target.value)
                locate(sources.find((s) => s.key === e.target.value)?.l?.locator ?? '')
              }}
            >
              <option value="">Select supporting material…</option>
              {['Suggested by link direction', 'Related or selected', 'Other project items'].map(
                (name, g) => (
                  <optgroup key={name} label={name}>
                    {sources
                      .filter((s) => s.group === g)
                      .map(({ i, l, key }) => (
                        <option key={key} value={key}>
                          {i.title}
                          {l ? ' · ' + l.label + (l.locator ? ' · ' + l.locator : '') : ''}
                        </option>
                      ))}
                  </optgroup>
                ),
              )}
            </select>
          </label>
          {selected && (
            <>
              <label>
                Source locator
                <input value={locator} onChange={(e) => locate(e.target.value)} />
              </label>
              <label>
                Quote from this {finding ? 'finding' : 'passage'}
                <textarea
                  value={quote}
                  rows={2}
                  placeholder="Optional exact words to find later"
                  onChange={(e) => quotePassage(e.target.value)}
                />
              </label>
              <button
                className="ins-button"
                onClick={() => {
                  const d = dependency(selected.i, locator.trim(), quote.trim(), selected.l)
                  set({ ...draft, inputs: [...draft.inputs, d] })
                  choose('')
                  locate('')
                  quotePassage('')
                }}
              >
                Confirm dependency
              </button>
            </>
          )}
          {stale && (
            <p role="alert">This record changed. Keep a copy of your draft and reopen it to compare.</p>
          )}
          <div className="ws-row">
            <button
              className="ins-button ins-primary"
              disabled={!!stale || !!choice}
              onClick={() => {
                update((doc) => saveAssessment(doc, item.id, draft))
                reset()
              }}
            >
              Save review details
            </button>
            <button className="ins-text" onClick={reset}>
              Cancel
            </button>
          </div>
        </fieldset>
      )}
    </details>
  )
}
