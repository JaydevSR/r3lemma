import { RichText } from '../RichText'
import { useState } from 'react'
import { Modal } from '../Dialogs'
import { SearchField, useResults, Match } from '../Find'
import type { Project, Simulation } from '../platform/desktop'
import type { Turn, Navigation } from './types'
import { affectsPassage, kept } from './passages'
import { draftQuote } from '../passageReview'
import { progress } from '../decisions'

export function Outline({
  turns,
  current,
  heading,
  project,
  history,
  navigation,
  close,
  choose,
}: {
  turns: Turn[]
  current: string
  heading: string
  project: Project
  history: Simulation[]
  navigation: Navigation
  close: () => void
  choose: (id: string) => void
}) {
  const [query, filter] = useState('')
  const phrase = query.trim().toLowerCase()
  const done = new Set(history.filter((r) => r.state === 'Completed').map((r) => r.id))
  const entries = turns.flatMap((turn, index) => {
    const passages = kept(project.document, turn.id)
    const unresolved = navigation.concerns.filter(
      (c) =>
        passages.some((p) => affectsPassage(c, p)) &&
        !progress(project.document, c).resolved,
    )
    const status = [
      !turn.externalAnswer && !turn.runs.some((id) => done.has(id)) ? 'Unanswered' : '',
      passages.length ? passages.length + ' kept' : '',
      unresolved.length ? 'Open concern' : '',
      turn.id === current ? 'Reading here' : '',
    ]
      .filter(Boolean)
      .join(' · ')
    const at = turn.question.toLowerCase().indexOf(phrase)
    const quote = passages.map((p) => draftQuote(p.item, p.passage)).find((q) => q.toLowerCase().includes(phrase))
    if (at < 0 && !status.toLowerCase().includes(phrase) && !quote) return []
    const text = at < 0 && quote ? quote : turn.question
    const start = Math.max(0, text.toLowerCase().indexOf(phrase) - 56)
    const snippet = (start ? '…' : '') + text.slice(start, start + 188) + (text.length > start + 188 ? '…' : '')
    return [{ turn, index, status, unresolved, snippet, passage: at < 0 && !!quote }]
  })
  const results = useResults(entries.length, (index) => choose(entries[index].turn.id), query)
  const selected = entries[results.index]
  return (
    <Modal title="Question outline" close={close}>
      <div className="dialog-stack search-layout outline" data-short={turns.length < 5 || undefined}>
        <strong>
          <RichText compact>{heading}</RichText>
        </strong>
        <SearchField
          results={results}
          label="Filter questions"
          query={query}
          change={filter}
          hint="Find a question, kept passage or unanswered turn"
        />
        <small role="status">
          {entries.length
            ? entries.length + ' of ' + turns.length + (turns.length === 1 ? ' question' : ' questions')
            : 'No matching questions in this discussion.'}
        </small>
        <div {...results.list} className="ws-find-list" aria-label={entries.length ? 'Questions' : undefined}>
          {entries.map(({ turn, index, status, snippet, passage }, i) => (
            <button
              key={turn.id}
              {...results.option(i)}
              data-outline
              aria-current={current === turn.id ? 'location' : undefined}
            >
              <strong>
                {index + 1} · {passage && 'Kept passage · '}
                {query ? <Match text={snippet} query={query} /> : <RichText compact>{snippet}</RichText>}
              </strong>
              {status && (
                <small>
                  <Match text={status} query={query} />
                </small>
              )}
            </button>
          ))}
        </div>
        {!!selected?.unresolved.length && (
          <div className="outline-concerns">
            {selected.unresolved.map((c) => (
              <button
                key={c.key}
                className="ws-btn quiet compact"
                onClick={() => {
                  close()
                  navigation.inbox(c.key)
                }}
              >
                Review · {c.name}
              </button>
            ))}
          </div>
        )}
      </div>
    </Modal>
  )
}
