import { useState } from 'react'
import { Modal } from '../Dialogs'
import { Copy } from 'lucide-react'
import type { Material, Submission } from './types'
import { uid } from '../model'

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
  materials: Material[]
  excluded?: string[]
  copied: (s: Submission) => void
  close: () => void
  save: (s: Submission) => void
  busy: boolean
  error: string
}) {
  // Keep the copied snapshot independent from subsequent edits to this draft.
  const [options] = useState(() => [
    ...input.excerpts.filter((e) => !excluded.includes(e.id)),
    ...materials
      .filter((m) => m.revision)
      .map((m) => ({ id: uid(), title: m.title, text: m.text, locator: m.locator })),
  ])
  const [usingCopy, fromCopy] = useState(mode === 'paste' && !!copiedRequest)
  const [value, set] = useState<Submission>(() =>
    usingCopy ? copiedRequest! : { ...input, excerpts: options },
  )
  const [answer, reply] = useState('')
  const [problem, warn] = useState('')
  const [checking, verify] = useState(false)
  const text = requestText(value)
  async function copy() {
    if (checking) return
    verify(true)
    try {
      await check(value.excerpts)
    } catch (e) {
      warn(String(e))
      verify(false)
      return
    }
    try {
      await navigator.clipboard.writeText(text)
      copied(value)
    } catch {
      warn('Select and copy the displayed text manually.')
    } finally {
      verify(false)
    }
  }
  return (
    <Modal
      title={mode === 'copy' ? 'Copy for my agent' : 'Paste answer'}
      close={busy || checking ? undefined : close}
    >
      <div
        className="dialog-stack"
        data-unsubmitted={
          !!answer || value.question !== (usingCopy ? copiedRequest?.question : input.question)
        }
      >
        {mode === 'copy' ? (
          <>
            <p>Only the text below will go to your clipboard. Paste it into the agent you choose.</p>
            {options.map((e) => (
              <label key={e.id} className="ws-choice">
                <input
                  type="checkbox"
                  disabled={checking}
                  checked={value.excerpts.includes(e)}
                  onChange={(ev) =>
                    set({
                      ...value,
                      excerpts: options.filter((x) =>
                        x.id === e.id ? ev.target.checked : value.excerpts.includes(x),
                      ),
                    })
                  }
                />
                {e.title}
              </label>
            ))}
            <textarea
              className="ws-quote"
              data-focus
              readOnly
              rows={7}
              aria-label="Text to copy"
              value={text}
              onFocus={(e) => e.target.select()}
            />
            <div className="ws-actions">
              <button type="button" className="ws-btn primary" onClick={copy} disabled={checking}>
                <Copy />
                Copy text
              </button>
            </div>
          </>
        ) : (
          <>
            <p>Save an externally supplied answer on this computer. Nothing is sent to a provider.</p>
            {usingCopy && (
              <>
                <details>
                  <summary>Exact text copied</summary>
                  <div className="ws-quote">{text}</div>
                </details>
                <button
                  className="ws-btn"
                  onClick={() => {
                    fromCopy(false)
                    set({ ...input, excerpts: options })
                  }}
                >
                  Use current draft instead
                </button>
              </>
            )}
            <label className="ws-field">
              Original question
              <textarea
                rows={3}
                readOnly={usingCopy}
                value={value.question}
                onChange={(e) => set({ ...value, question: e.target.value })}
              />
            </label>
            {value.excerpts.map((e) => (
              <details key={e.id}>
                <summary>
                  {e.title} {e.locator}
                </summary>
                <div className="ws-quote">{e.text}</div>
              </details>
            ))}
            <label className="ws-field">
              External answer
              <textarea rows={7} data-focus value={answer} onChange={(e) => reply(e.target.value)} />
            </label>
            <div className="ws-actions">
              <button
                className="ws-btn primary"
                disabled={busy || !value.question.trim() || !answer.trim()}
                onClick={() => save({ ...value, externalAnswer: answer })}
              >
                Save exchange
              </button>
            </div>
          </>
        )}
        {(problem || error) && <p role="alert">{problem || error}</p>}
      </div>
    </Modal>
  )
}
