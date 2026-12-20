import { useState } from 'react'
import { Modal } from '../Dialogs'
import { uid } from '../model'
import type { Simulation } from '../platform/desktop'
import type { Draft, Fork, Turn, ChatPreview } from './types'

export function AskQuote({
  quote,
  draft,
  apply,
  close,
}: {
  quote: Fork
  draft: Draft
  apply: (next: Partial<Draft>) => void
  close: () => void
}) {
  const [question, edit] = useState(draft.question)
  return (
    <Modal title="Ask about this" close={close}>
      <form
        className="dialog-stack"
        data-unsubmitted={question !== draft.question}
        onSubmit={(e) => {
          e.preventDefault()
          const id = uid()
          apply({
            question,
            excerpts: [...draft.excerpts, { id, title: 'Quote', locator: '', text: quote.quote }],
            quotes: { ...draft.quotes, [id]: quote },
          })
        }}
      >
        <p>Add this selection to your question as a Quote excerpt. Your other attachments stay in place.</p>
        <div className="ws-quote">{quote.quote}</div>
        <label className="ws-field">
          Follow-up question
          <textarea data-focus rows={3} value={question} onChange={(e) => edit(e.target.value)} />
        </label>
        {draft.onlyQuestion && <p>Question alone is on. The quote stays local until you include context.</p>}
        <div className="ws-actions">
          <button type="button" className="ws-btn" onClick={close}>
            Cancel
          </button>
          <button className="ws-btn primary">Add quote to question</button>
        </div>
      </form>
    </Modal>
  )
}

export function PriorQuotes({
  draft,
  preview,
  turns,
  history,
}: {
  draft: Draft
  preview?: ChatPreview
  turns: Turn[]
  history: Simulation[]
}) {
  const removed = Object.entries(draft.quotes ?? {}).filter(
    ([id]) => !preview?.record.materials.some((m) => m.id === id),
  )
  if (!removed.length || !preview?.record.history.length) return null
  return (
    <>
      {turns
        .filter((t) => {
          if (!preview.record.history.includes(t.id)) return false
          const reply =
            t.externalAnswer ?? history.find((run) => run.id === t.runs.at(-1))?.attempts[0]?.response
          return removed.some(
            ([, q]) => t.question.includes(q.quote) || (typeof reply === 'string' && reply.includes(q.quote)),
          )
        })
        .map((t) => (
          <div key={t.id} className="conversation-note">
            Earlier exchange still contains the quote ·{' '}
            <button
              className="ins-text"
              onClick={() => {
                const control = document.getElementById('context-' + t.id)
                const details = control?.closest('details')
                if (details) details.open = true
                control?.focus()
              }}
            >
              {t.question.slice(0, 100)}
            </button>
          </div>
        ))}
    </>
  )
}
