import { useState } from 'react'
import type { PdfReview } from './types'
import type { PageInfo } from './pdfSession'

export function PdfPassage({
  review,
  info,
  change,
  attach,
  cancel,
  busy,
}: {
  review: PdfReview
  info: PageInfo
  change: (r: PdfReview) => void
  attach: (include: boolean) => void
  cancel: () => void
  busy: boolean
}) {
  const [include, share] = useState(true)
  const [checked, confirm] = useState(false)
  const edited = review.text !== review.original
  function patch(changes: Partial<PdfReview>) {
    confirm(false)
    change({ ...review, ...changes })
  }
  return (
    <fieldset className="dialog-stack pdf-passage" disabled={busy} data-unsubmitted>
      <strong>Review passage · Physical page {info.page}</strong>
      <small>
        {info.label ? 'Printed label ' + info.label : 'No printed label'} · Compare the text with the image,
        especially columns, symbols and order.
      </small>
      <label className="ws-field">
        Source name
        <input maxLength={120} value={review.title} onChange={(e) => patch({ title: e.target.value })} />
      </label>
      <div className="ws-row">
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
      <label className="ws-field">
        Passage text
        <textarea rows={5} value={review.text} onChange={(e) => patch({ text: e.target.value })} />
      </label>
      {edited ? (
        <details>
          <summary>Original extraction</summary>
          <div className="ws-quote">{review.original}</div>
        </details>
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
      <strong>
        {edited
          ? 'Edited transcription · Unverified'
          : review.uncertain
            ? 'Uncertain extraction · Unverified'
            : 'Reviewed extraction'}
      </strong>
      <label className="ws-choice">
        <input type="checkbox" checked={checked} onChange={(e) => confirm(e.target.checked)} />I checked the
        passage against this page
      </label>
      <label className="ws-choice">
        <input type="checkbox" checked={include} onChange={(e) => share(e.target.checked)} />
        Include in the request when context is enabled
      </label>
      <small>
        Only this text, source name and locator will be attached. The file is rechecked locally until access
        expires. Nothing is sent now.
      </small>
      <div className="ws-actions">
        <button className="ws-btn" onClick={cancel}>
          Cancel passage
        </button>
        <button
          className="ws-btn primary"
          disabled={!checked || !review.title.trim() || !review.text.trim()}
          onClick={() => attach(include)}
        >
          Add PDF excerpt
        </button>
      </div>
    </fieldset>
  )
}
