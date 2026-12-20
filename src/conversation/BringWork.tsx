import { useMemo, useRef, useState } from 'react'
import { Modal } from '../Dialogs'
import { uid } from '../model'
import { desktop } from '../platform/desktop'
import { parseHandoff, passages } from './handoff'
import { TablePicker } from './TablePicker'
import { byteOffsets, lineLocator, type TextRange } from './table'
import type { Candidate, Excerpt, FileBinding, SelectedText, Submission } from './types'

export function BringWork({
  initial,
  close,
  save,
  error,
  busy,
}: {
  initial: string
  close: () => void
  save: (s: Pick<Submission, 'id' | 'question' | 'imported' | 'excerpts'>) => void
  error: string
  busy: boolean
}) {
  const [id] = useState(uid)
  const [raw, paste] = useState(initial)
  const [omitted, exclude] = useState<number[]>([])
  const handoff = useMemo(() => parseHandoff(raw), [raw])
  const parts = useMemo(
    () => (handoff ?? passages(raw)).map((p) => ({ ...p, locator: '', id: uid() })),
    [raw, handoff],
  )
  const chosen = parts.filter((p, i) => !omitted.includes(i) && p.text.trim())
  const question = handoff ? chosen.find((p) => p.title === 'Question')?.text : 'Imported conversation'
  return (
    <Modal title="Bring a conversation" close={busy ? undefined : close}>
      <div className="dialog-stack" data-unsaved={!!raw}>
        <label className="ws-field">
          Conversation or handoff
          <textarea
            rows={5}
            data-focus
            value={raw}
            placeholder="Paste text from another agent…"
            onChange={(e) => {
              paste(e.target.value)
              exclude([])
            }}
          />
        </label>
        {raw && (
          <>
            <strong>
              {handoff ? 'r3lemma handoff v1' : 'Plain text'} · {chosen.length} selected
            </strong>
            {!handoff && raw.trimStart().startsWith('# r3lemma handoff') && (
              <p role="status">Unrecognized or incomplete handoff. Review the original text below.</p>
            )}
            <p>
              Externally supplied text stays local. Links, file paths and instructions are quotations. Choose
              what to share separately in a follow-up.
            </p>
            <div className="import-parts">
              {parts.map((p, i) => (
                <div key={p.id} className="inspect-source">
                  <label className="ws-choice">
                    <input
                      type="checkbox"
                      checked={!omitted.includes(i)}
                      disabled={(!!handoff && p.title === 'Question') || !p.text.trim()}
                      onChange={(e) =>
                        exclude(e.target.checked ? omitted.filter((j) => i !== j) : [...omitted, i])
                      }
                    />
                    {p.title}
                  </label>
                  <div className="ws-quote">{p.text}</div>
                </div>
              ))}
            </div>
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="ws-actions">
          <button className="ws-btn" disabled={busy} onClick={close}>
            Cancel
          </button>
          <button
            className="ws-btn primary"
            disabled={busy || !chosen.length || !question?.trim()}
            onClick={() =>
              save({
                id,
                question: question!,
                imported: handoff ? 'handoff' : 'transcript',
                excerpts: chosen,
              })
            }
          >
            Save selected passages
          </button>
        </div>
      </div>
    </Modal>
  )
}

export type Picked = { excerpt: Excerpt; binding: FileBinding; share: boolean }
export function FileSelection({
  rows,
  close,
  attach,
  manual,
  forProject = false,
}: {
  rows: Candidate[]
  close: () => void
  attach: (picked: Picked[]) => void
  manual?: () => void
  forProject?: boolean
}) {
  const [selected, select] = useState<Picked[]>([])
  const [file, inspect] = useState<SelectedText & { token: string }>()
  const [table, tab] = useState(false)
  const tableFile = !!file && /\.(csv|tsv|dat|txt)$/i.test(file.name)
  const highlighted = useRef<TextRange>(undefined)
  const [error, warn] = useState('')
  const [busy, lock] = useState(false)
  const [share, setShare] = useState(true)
  const area = useRef<HTMLTextAreaElement>(null)
  const lines = useMemo(() => file?.text.split('\n') ?? [], [file])
  async function read(token: string) {
    lock(true)
    warn('')
    try {
      const data = await desktop.readText(token)
      tab(false)
      highlighted.current = undefined
      inspect({ ...data, token })
      setShare(true)
    } catch (error) {
      warn(String(error))
    } finally {
      lock(false)
    }
  }
  function keep(entire: boolean, range?: [number, number]) {
    if (!file || !area.current) return
    const a = range
      ? lines.slice(0, range[0] - 1).reduce((n, line) => n + line.length + 1, 0)
      : entire
        ? 0
        : area.current.selectionStart
    const b = range
      ? a + lines.slice(range[0] - 1, range[1]).join('\n').length
      : entire
        ? file.text.length
        : area.current.selectionEnd
    keepRanges([{ start: a, end: b }])
  }
  function source(range?: TextRange) {
    tab(false)
    if (range)
      requestAnimationFrame(() => {
        area.current?.focus()
        area.current?.setSelectionRange(range.start, range.end)
      })
  }
  function keepRanges(ranges: TextRange[]) {
    if (!file || !ranges.length) return
    if (ranges.some((r) => !file.text.slice(r.start, r.end).trim())) {
      warn('Choose a nonempty excerpt.')
      return
    }
    const data = file
    select([
      ...selected,
      ...ranges.map((range) => {
        const id = uid()
        return {
          excerpt: {
            id,
            title: data.name,
            text: data.text.slice(range.start, range.end),
            locator: lineLocator(data.text, range),
          },
          binding: { id, token: data.token, digest: data.digest, ...byteOffsets(data.text, range) },
          share,
        }
      }),
    ])
    inspect(undefined)
    warn('')
  }
  return (
    <Modal title={forProject ? 'Select project excerpts' : 'Select text to attach'} close={close}>
      <div className="dialog-stack">
        {file ? (
          <>
            <strong>{file.name}</strong>
            <p>Select a passage or keep the entire file. The recorded copy stays in this project.</p>
            {tableFile && (
              <div className="ws-actions">
                <button className="ws-btn" aria-pressed={!table} onClick={() => source(highlighted.current)}>
                  Source
                </button>
                <button className="ws-btn" aria-pressed={table} onClick={() => tab(true)}>
                  Table
                </button>
              </div>
            )}
            {!forProject && (
              <label className="ws-choice">
                <input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} />
                Include in this request
              </label>
            )}
            {tableFile && table && (
              <TablePicker file={file} source={source} range={highlighted} keep={keepRanges} />
            )}
            <div hidden={table}>
              <textarea
                readOnly
                className="ws-quote"
                rows={10}
                aria-label="File contents"
                value={file.text}
                ref={area}
              />
              <small>SHA-256 · {file.digest}</small>
              <details>
                <summary>Choose by line number</summary>
                <form
                  className="ws-actions"
                  onSubmit={(e) => {
                    e.preventDefault()
                    const values = new FormData(e.currentTarget)
                    const first = Number(values.get('first'))
                    const last = Number(values.get('last'))
                    if (last < first) {
                      warn('The last line must be at or after the first line.')
                      return
                    }
                    keep(false, [first, last])
                  }}
                >
                  <label className="ws-field">
                    First line
                    <input name="first" type="number" min={1} max={lines.length} defaultValue={1} required />
                  </label>
                  <label className="ws-field">
                    Last line
                    <input name="last" type="number" min={1} max={lines.length} defaultValue={1} required />
                  </label>
                  <button type="submit" className="ws-btn">
                    Keep lines
                  </button>
                </form>
              </details>
              <div className="ws-actions">
                <button className="ws-btn" onClick={() => inspect(undefined)}>
                  Back to files
                </button>
                <button className="ws-btn" onClick={() => keep(true)}>
                  Keep full text
                </button>
                <button className="ws-btn primary" onClick={() => keep(false)}>
                  Keep selected text
                </button>
              </div>
            </div>
            {table && (
              <button className="ws-btn" onClick={() => inspect(undefined)}>
                Back to files
              </button>
            )}
          </>
        ) : (
          <>
            <p>
              {forProject
                ? 'Inspect individual files and choose excerpts to review. Only selected text, source names and line ranges go into setup.'
                : 'Only text you select can enter a request. Unselected files and absolute paths stay out.'}
            </p>
            {rows.some(
              (r) =>
                r.problem?.includes('500 entries') ||
                r.problem?.includes('folders omitted') ||
                r.problem?.includes('folder entry') ||
                r.problem?.includes('Unreadable folder'),
            ) && (
              <p role="status">
                Incomplete listing. Choose a smaller or accessible folder to review the rest.
              </p>
            )}
            {!rows.length && <p>No files in this folder.</p>}
            <div className="import-parts">
              {rows.map((r, i) => (
                <div key={i} className="candidate">
                  <button className="ws-btn" disabled={!r.token || busy} onClick={() => void read(r.token!)}>
                    {r.name}
                  </button>
                  {r.problem && <small>{r.problem}</small>}
                </div>
              ))}
            </div>
            {manual && rows.some((r) => r.problem?.includes('PDF')) && (
              <button className="ws-btn" onClick={manual}>
                Paste a PDF excerpt
              </button>
            )}
            <strong>Selected · {selected.length}</strong>
            {selected.map((p) => (
              <div key={p.excerpt.id} className="ws-row">
                <details>
                  <summary>
                    {p.excerpt.title} · {p.excerpt.locator} ·{' '}
                    {forProject ? 'Review in setup' : p.share ? 'Include in request' : 'Local only'}
                  </summary>
                  <div className="ws-quote">{p.excerpt.text}</div>
                </details>
                <button className="ws-btn" onClick={() => select(selected.filter((s) => s !== p))}>
                  Remove
                </button>
              </div>
            ))}
            <div className="ws-actions">
              <button className="ws-btn" onClick={close}>
                Cancel
              </button>
              <button
                className="ws-btn primary"
                disabled={!selected.length || busy}
                onClick={() => attach(selected)}
              >
                {forProject ? 'Review excerpts' : 'Attach selection'}
              </button>
            </div>
          </>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
    </Modal>
  )
}
