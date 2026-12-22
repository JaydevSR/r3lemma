import { useState } from 'react'
import { Modal } from '../Dialogs'
import { RichText } from '../RichText'
import { sourceText } from '../sourceRange'
import { selectRange } from './quote'

export function QuoteReview({ quote, answer, close }: { quote: string; answer?: HTMLElement; close: () => void }) {
  const [limit, more] = useState(20)
  const text = sourceText(answer)
  const choices: number[] = []
  for (let n = text.indexOf(quote); n >= 0 && choices.length <= limit; n = text.indexOf(quote, n + 1))
    choices.push(n)
  return (
    <Modal title="Check the original passage" close={close}>
      <div className="dialog-stack material-box match-review">
        <div
          className="dialog-stack material-scroll"
          data-focus
          tabIndex={0}
          role="region"
          aria-label="Exact matches"
        >
          <p>
            The original location could not be verified.{' '}
            {choices.length
              ? 'Choose a matching passage to inspect.'
              : 'No exact match is available in this answer.'}
          </p>
          <div className="ws-quote" tabIndex={0}>
            <RichText>{quote}</RichText>
          </div>
          {choices.slice(0, limit).map((n, i) => (
            <button
              type="button"
              className="ws-row"
              key={n}
              onClick={() => {
                close()
                requestAnimationFrame(() => {
                  if (answer?.isConnected) selectRange(answer, n, quote)
                })
              }}
            >
              <span>
                <strong>
                  Match {i + 1} · line {text.slice(0, n).split('\n').length}
                </strong>
                <span className="ws-quote">
                  {text.slice(Math.max(0, n - 52), n)}
                  <mark>{quote.slice(0, 120)}</mark>
                  {text.slice(n + quote.length, n + quote.length + 52)}
                </span>
              </span>
            </button>
          ))}
          {choices.length > limit && (
            <button className="ws-btn" onClick={() => more(limit + 20)}>
              More matches
            </button>
          )}
        </div>
        <div className="material-footer ws-actions">
          <button className="ws-btn" onClick={close}>
            Return without selecting
          </button>
        </div>
      </div>
    </Modal>
  )
}
