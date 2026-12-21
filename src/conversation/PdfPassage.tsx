import type { Ref } from 'react'
import type { PdfReview } from './types'
import type { PageInfo } from './pdfSession'
import { bytes } from './Paste'

export function reviewIssue(review: PdfReview) {
  if (!review.title.trim() || /[/\\]/.test(review.title) || bytes(review.title) > 500)
    return 'Enter a short source name without a file path.'
  if (!review.text.trim()) return 'Enter a nonempty passage.'
  if (bytes(review.text) > 500000) return 'The passage exceeds 500,000 UTF-8 bytes. Shorten it before attaching.'
  return ''
}

export function PdfPassage({
  passage,
  review,
  info,
  change,
  busy,
  checked,
  confirm,
  include,
  share,
  onlyQuestion,
}: {
  passage: Ref<HTMLTextAreaElement>
  review: PdfReview
  info: PageInfo
  change: (r: PdfReview) => void
  busy: boolean
  checked: boolean
  confirm: (value: boolean) => void
  include: boolean
  share: (value: boolean) => void
  onlyQuestion: boolean
}) {
  const edited = review.text !== review.original
  function patch(changes: Partial<PdfReview>) {
    confirm(false)
    change({ ...review, ...changes })
  }
  return (
    <fieldset className="dialog-stack pdf-passage" disabled={busy} data-unsubmitted>
      <legend>Review passage · Physical page {info.page}</legend>
      <small>
        Compare the wording, symbols and order with the page image. The original extraction stays here during
        review.
      </small>
      <label className="ws-field">
        Passage text
        <textarea ref={passage} rows={4} value={review.text} onChange={(e) => patch({ text: e.target.value })} />
      </label>
      {edited ? (
        <div className="pdf-original">
          <strong>Original extraction</strong>
          <div className="ws-quote" tabIndex={0}>
            {review.original}
          </div>
          <button type="button" className="ws-btn quiet compact" onClick={() => patch({ text: review.original })}>
            Restore extraction
          </button>
        </div>
      ) : (
        <label className="ws-choice">
          <input
            type="checkbox"
            checked={review.uncertain}
            onChange={(e) => patch({ uncertain: e.target.checked })}
          />
          Mark extraction as uncertain
        </label>
      )}
      <label className="ws-field">
        Source name
        <input maxLength={120} value={review.title} onChange={(e) => patch({ title: e.target.value })} />
      </label>
      <div className="pdf-locator">
        <label className="ws-field">
          Printed page label
          <input maxLength={100} value={review.label} onChange={(e) => patch({ label: e.target.value })} />
        </label>
        <label className="ws-field">
          Column, figure or section
          <input
            maxLength={200}
            value={review.detail}
            placeholder="Optional"
            onChange={(e) => patch({ detail: e.target.value })}
          />
        </label>
      </div>
      <div className="pdf-scope">
        <strong role="status" data-caution={edited || review.uncertain}>
          {edited
            ? 'Edited transcription · Unverified'
            : review.uncertain
              ? 'Uncertain extraction · Unverified'
              : checked
                ? 'Reviewed extraction'
                : 'Awaiting your check'}
        </strong>
        <small>
          Physical page {review.page}
          {review.label.trim()
            ? (review.label.trim() === info.label ? ' · Printed label ' : ' · Corrected label ') +
              review.label.trim()
            : ''}
          {review.detail.trim() ? ' · ' + review.detail.trim() : ''} · {bytes(review.text).toLocaleString()} UTF-8
          bytes
        </small>
      </div>
      <label className="ws-choice">
        <input type="checkbox" checked={checked} onChange={(e) => confirm(e.target.checked)} />I checked the passage
        against this page
      </label>
      {onlyQuestion ? (
        <p>Question alone is on. This passage stays local.</p>
      ) : (
        <label className="ws-choice">
          <input type="checkbox" checked={include} onChange={(e) => share(e.target.checked)} />
          Include in the request when context is enabled
        </label>
      )}
      <small>
        Only the passage, source name and locator will be attached. File access is temporary and the file is checked
        before use. Nothing is sent now.
      </small>
    </fieldset>
  )
}
