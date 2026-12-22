import { RichText } from '../RichText'
import { useRef, useState } from 'react'
import { Modal } from '../Dialogs'
import { Copy, Clipboard, ClipboardPaste, LoaderCircle } from 'lucide-react'
import type { Draft, Material, Submission } from './types'
import { desktop } from '../platform/desktop'
import { checkedCopies } from './pdfPassages'
import { bytes } from './Paste'
import { uid } from '../model'

// Validate only the grants used by this exact clipboard selection. An
// excluded file must not cause another read or prevent copying a question.
export async function checkClipboard(draft: Draft, excerpts: Submission['excerpts']) {
  await checkedCopies(draft, excerpts)
  const checked = new Map<string, string>()
  for (const file of draft.files ?? []) {
    const excerpt = excerpts.find((e) => e.id === file.id)
    if (!excerpt) continue
    const digest = checked.get(file.token) ?? (await desktop.readText(file.token)).digest
    if (digest !== file.digest)
      throw new Error(excerpt.title + ' changed. Remove it from the copy or reselect the file.')
    checked.set(file.token, digest)
  }
}

function requestText(submission: Submission) {
  return [
    submission.question,
    ...submission.excerpts.map((e) => [e.title, e.locator].filter(Boolean).join(' · ') + '\n' + e.text),
  ].join('\n\n')
}

export function ExternalExchange({
  mode,
  input,
  check,
  materials,
  excluded = [],
  copiedRequest,
  sourceNote,
  copied,
  close,
  save,
  busy,
  error,
}: {
  mode: 'copy' | 'paste'
  input: Submission
  check: (excerpts: Submission['excerpts']) => Promise<unknown>
  copiedRequest?: Submission
  sourceNote?: string
  materials: Material[]
  excluded?: string[]
  copied: (s: Submission) => void
  close: () => void
  save: (s: Submission) => void
  busy: boolean
  error: string
}) {
  // Keep the copied snapshot independent from subsequent edits to this draft.
  const [omittedNote] = useState(sourceNote)
  const [omittedCount] = useState(() => input.excerpts.filter((e) => excluded.includes(e.id)).length)
  const [options] = useState(() => [
    ...input.excerpts.filter((e) => !excluded.includes(e.id)),
    ...materials
      .filter((m) => m.revision)
      .map((m) => ({ id: uid(), title: m.title, text: m.text, locator: m.locator })),
  ])
  const [usingCopy, fromCopy] = useState(mode === 'paste' && !!copiedRequest)
  const [value, set] = useState<Submission>(() => (usingCopy ? copiedRequest! : { ...input, excerpts: options }))
  const [current, editCurrent] = useState(input.question)
  const [answer, reply] = useState('')
  const [problem, warn] = useState('')
  const [checking, verify] = useState(false)
  const text = requestText(value)
  const copying = useRef(false)
  const copyingOut = mode === 'copy'
  const original = copiedRequest && requestText(copiedRequest)
  const differs = !!copiedRequest && original !== requestText({ ...input, excerpts: options })
  const tooLarge = bytes(value.question) > 500000 || bytes(answer) > 500000
  const working = busy || checking
  async function copy() {
    if (copying.current) return
    copying.current = true
    warn('')
    verify(true)
    try {
      await check(value.excerpts)
    } catch (e) {
      warn(e instanceof Error ? e.message : String(e))
      copying.current = false
      verify(false)
      return
    }
    try {
      await navigator.clipboard.writeText(text)
      copied(value)
    } catch {
      warn('Select and copy the displayed text manually.')
    } finally {
      copying.current = false
      verify(false)
    }
  }

  return (
    <Modal title={copyingOut ? 'Copy for my agent' : 'Paste answer'} close={working ? undefined : close}>
      <div
        className="dialog-stack material-box"
        data-busy={working}
        data-unsubmitted={!!answer || current !== input.question}
      >
        <div className="material-scroll dialog-stack">
          <div className="material-origin">
            {copyingOut ? <Clipboard aria-hidden /> : <ClipboardPaste aria-hidden />}
            <div>
              <strong>{copyingOut ? 'Clipboard only' : 'Externally supplied answer'}</strong>
              <p>
                {copyingOut
                  ? 'Copy the displayed text to use in another app. Nothing will run or be saved.'
                  : 'Save this exchange locally. There is no provider request or recorded model run.'}
              </p>
            </div>
          </div>
          {omittedNote && !usingCopy && <p className="material-note">{omittedNote}</p>}
          {copyingOut ? (
            <>
              {!!options.length && (
                <fieldset className="copy-options" disabled={checking}>
                  <legend>
                    Include in copied text · {value.excerpts.length} of {options.length}
                  </legend>
                  {options.map((e) => (
                    <label key={e.id} className="ws-choice">
                      <input
                        type="checkbox"
                        checked={value.excerpts.includes(e)}
                        onChange={(ev) => {
                          warn('')
                          set({
                            ...value,
                            excerpts: options.filter((x) =>
                              x.id === e.id ? ev.target.checked : value.excerpts.includes(x),
                            ),
                          })
                        }}
                      />
                      <span>
                        {e.title} {e.locator && <small> · {e.locator}</small>}
                      </span>
                    </label>
                  ))}
                </fieldset>
              )}
              {omittedCount > 0 && (
                <small>
                  {omittedCount} local-only excerpt{omittedCount === 1 ? '' : 's'} left out.
                </small>
              )}
              <label className="ws-field">
                Text to copy
                <textarea
                  className="material-raw"
                  data-focus
                  readOnly
                  rows={8}
                  value={text}
                  onFocus={(e) => e.target.select()}
                />
              </label>
            </>
          ) : (
            <>
              {copiedRequest && (
                <>
                  <div className="copy-snapshot">
                    <strong>{usingCopy ? 'Using the copied request' : 'Using the current draft'}</strong>
                    {differs && usingCopy && (
                      <p>The draft has changed since copying. Saving this answer keeps the changed draft.</p>
                    )}
                    <button
                      className="ws-btn compact"
                      disabled={busy}
                      onClick={() => {
                        if (usingCopy) set({ ...input, question: current, excerpts: options })
                        else set(copiedRequest)
                        fromCopy(!usingCopy)
                      }}
                    >
                      {usingCopy ? 'Use current draft instead' : 'Return to copied request'}
                    </button>
                  </div>
                  {usingCopy && (
                    <details>
                      <summary>Exact text copied</summary>
                      <div className="ws-quote ws-disclosure" tabIndex={0}>
                        {original}
                      </div>
                    </details>
                  )}
                </>
              )}
              <label className="ws-field">
                Original question
                <textarea
                  rows={3}
                  readOnly={usingCopy || busy}
                  value={value.question}
                  onChange={(e) => {
                    editCurrent(e.target.value)
                    set({ ...value, question: e.target.value })
                  }}
                />
              </label>
              {!usingCopy && value.question !== input.question && (
                <small>Manually edited question. The text below will be recorded as an external answer.</small>
              )}
              {value.excerpts.map((e) => (
                <details key={e.id}>
                  <summary>
                    {e.title} {e.locator}
                  </summary>
                  <div tabIndex={0} className="ws-quote ws-disclosure">
                    <RichText>{e.text}</RichText>
                  </div>
                </details>
              ))}
              <label className="ws-field">
                External answer
                <textarea
                  rows={7}
                  data-focus
                  readOnly={busy}
                  value={answer}
                  onChange={(e) => reply(e.target.value)}
                />
              </label>
            </>
          )}
        </div>
        <div className="material-footer">
          {tooLarge && !copyingOut && (
            <p role="alert">
              Keep the question and answer at or below 500,000 UTF-8 bytes each. Your text is still here.
            </p>
          )}
          {(problem || error) && <p role="alert">{problem || error}</p>}
          <div className="ws-actions">
            <small>{(copyingOut ? bytes(text) : bytes(answer)).toLocaleString()} UTF-8 bytes</small>
            <button type="button" className="ws-btn" disabled={working} onClick={close}>
              Cancel
            </button>
            {copyingOut ? (
              <button type="button" className="ws-btn primary" onClick={copy} disabled={checking}>
                {checking ? <LoaderCircle aria-hidden className="spin" /> : <Copy aria-hidden />} Copy text
              </button>
            ) : (
              <button
                className="ws-btn primary"
                disabled={busy || tooLarge || !value.question.trim() || !answer.trim()}
                onClick={() => save({ ...value, externalAnswer: answer })}
              >
                {busy && <LoaderCircle className="spin" aria-hidden />} Save exchange
              </button>
            )}
          </div>
        </div>
      </div>
    </Modal>
  )
}
