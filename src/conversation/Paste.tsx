import { Modal } from '../Dialogs'
import type { Excerpt } from './types'

export const pasteThreshold = 4096
export const bytes = (value: string) => new TextEncoder().encode(value).length
export type Paste = {
  text: string
  question: string
  start: number
  end: number
  direction: 'forward' | 'backward' | 'none'
  draft: string
}

export function selectionForPaste(el: HTMLTextAreaElement, draft: string, text: string): Paste {
  return {
    text,
    question: el.value,
    start: el.selectionStart,
    end: el.selectionEnd,
    direction: el.selectionDirection,
    draft,
  }
}
export function pastedText(p: Paste) {
  return p.question.slice(0, p.start) + p.text.replace(/\r\n?/g, '\n') + p.question.slice(p.end)
}
export function excerptProblem(e: Excerpt, others: Excerpt[]) {
  if (!others.some((item) => item.id === e.id) && others.length >= 100)
    return 'A question can include up to 100 excerpts. Remove one before attaching another.'
  if (bytes(e.title) > 1000) return 'Shorten the name to 1,000 UTF-8 bytes or less.'
  if (bytes(e.locator) > 2000) return 'Shorten the location to 2,000 UTF-8 bytes or less.'
  if (bytes(e.text) > 500000)
    return 'This excerpt exceeds 500,000 UTF-8 bytes. Select a smaller passage. The full paste is still here.'
  return ''
}

export function PasteChoice({
  paste,
  cancel,
  inline,
  excerpt,
}: {
  paste: Paste
  cancel: () => void
  inline: () => void
  excerpt: () => void
}) {
  return (
    <Modal title="Large paste" close={cancel}>
      <div className="dialog-stack material-box" data-unsubmitted>
        <div className="material-scroll dialog-stack">
          <strong>Clipboard · {bytes(paste.text).toLocaleString()} UTF-8 bytes</strong>
          <p>
            {paste.start !== paste.end
              ? 'Keeping this inline replaces the selected question text.'
              : 'Keep this text at the cursor.'}{' '}
            Making an excerpt keeps the question intact and lets you choose what to include.
          </p>
          <textarea data-focus aria-label="Full paste" readOnly rows={8} value={paste.text} />
          {bytes(pastedText(paste)) > 500000 && (
            <p role="alert">
              This would exceed the 500,000-byte question limit. Shorten it before saving or sending.
            </p>
          )}
        </div>
        <div className="material-footer ws-actions">
          <button className="ws-btn" onClick={cancel}>
            Cancel
          </button>
          <button className="ws-btn" onClick={inline}>
            Keep inline
          </button>
          <button className="ws-btn primary" onClick={excerpt}>
            Make excerpt
          </button>
        </div>
      </div>
    </Modal>
  )
}
