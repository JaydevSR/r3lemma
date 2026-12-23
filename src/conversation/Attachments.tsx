import { RichText } from '../RichText'
import { type Ref } from 'react'
import { Files, FileText, FolderOpen, LoaderCircle, MessagesSquare, Paperclip } from 'lucide-react'
import { DescribedOption, Modal } from '../Dialogs'
import { bytes } from './Paste'
import type { Draft, Excerpt } from './types'
import './materials.css'

export function Attachments({
  target,
  inspect,
  pdf,
  handoff,
  close,
  busy,
  error,
}: {
  target: Ref<HTMLDivElement>
  inspect: (from: 'files' | 'folder' | string[]) => void
  pdf: () => void
  handoff: () => void
  close: () => void
  busy: boolean
  error: string
}) {
  return (
    <Modal title="Bring existing work" close={close}>
      <div className="dialog-stack attachment-menu" ref={target}>
        <div className="material-origin">
          <Paperclip aria-hidden />
          <div>
            <strong>Drop files or a folder here to inspect</strong>
            <p>Review locally before attaching. Only selected text can enter a request.</p>
          </div>
        </div>
        <fieldset disabled={busy} className="attachment-options">
          <DescribedOption
            icon={<Files size={18} aria-hidden />}
            description="UTF-8 · 500 KB per file"
            data-focus
            onClick={() => inspect('files')}
          >
            Choose text files
          </DescribedOption>
          <DescribedOption
            icon={<FolderOpen size={18} aria-hidden />}
            description="Inspect up to 500 entries"
            onClick={() => inspect('folder')}
          >
            Choose a research folder
          </DescribedOption>
          <DescribedOption
            icon={<FileText size={18} aria-hidden />}
            description="Check a passage and its page"
            onClick={pdf}
          >
            Read a PDF locally
          </DescribedOption>
          <DescribedOption
            icon={<MessagesSquare size={18} aria-hidden />}
            description="Save selected passages locally"
            onClick={handoff}
          >
            Paste conversation or handoff
          </DescribedOption>
          <details>
            <summary>Enter a file or folder path</summary>
            <form
              className="path-row"
              onSubmit={(e) => {
                e.preventDefault()
                const path = String(new FormData(e.currentTarget).get('path')).trim()
                if (path) inspect([path])
              }}
            >
              <label className="ws-field">
                Local path
                <input dir="ltr" spellCheck={false} autoComplete="off" required name="path" />
              </label>
              <button type="submit" className="ws-btn">
                Inspect selection
              </button>
            </form>
          </details>
        </fieldset>
        {busy && (
          <div role="status">
            <LoaderCircle className="spin" aria-hidden /> Checking local files…
          </div>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
    </Modal>
  )
}

export function StoredExcerpt({
  excerpt,
  draft,
  manual,
  close,
}: {
  excerpt: Excerpt
  draft: Draft
  manual: () => void
  close: () => void
}) {
  const pdf = draft.pdfs?.find((b) => b.id === excerpt.id)
  const original = draft.files?.find((b) => b.id === excerpt.id) ?? pdf
  const expired = !!draft.needsFiles?.includes(excerpt.id)
  const local = draft.onlyQuestion || draft.excluded?.includes(excerpt.id)
  return (
    <Modal title={excerpt.title} close={close}>
      <div className="dialog-stack material-box">
        <div className="dialog-stack material-scroll">
          <div className="material-origin">
            <FileText aria-hidden />
            <div>
              <strong>{expired ? 'File access expired' : local ? 'Local only' : 'Included in request'}</strong>
              <p>
                {excerpt.locator} · {bytes(excerpt.text).toLocaleString()} UTF-8 bytes
              </p>
            </div>
          </div>
          <div data-focus tabIndex={0} className="ws-quote">
            <RichText>{excerpt.text}</RichText>
          </div>
          {!!original && (
            <details className="file-fingerprint">
              <summary>Recorded file identity</summary>
              <small>SHA-256 · {original.digest}</small>
            </details>
          )}
          {expired || pdf ? (
            <p>Confirm this as an unverified manual excerpt or remove it and select the original file again.</p>
          ) : (
            <p>
              This copy is read-only. Reselect the file to change the passage. File access expires at close
              unless you keep a file check with the evidence.
            </p>
          )}
        </div>
        <div className="ws-actions material-footer">
          {(expired || pdf) && (
            <button className="ws-btn" onClick={manual}>
              Use as manual excerpt
            </button>
          )}
          <button className="ws-btn primary" onClick={close}>
            Back to question
          </button>
        </div>
      </div>
    </Modal>
  )
}
