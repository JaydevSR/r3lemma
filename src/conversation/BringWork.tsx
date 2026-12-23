import { RichText } from '../RichText'
import { usePaneFocus } from '../usePaneFocus'
import { FileText, Files, TriangleAlert, LoaderCircle } from 'lucide-react'
import { bytes } from './Paste'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Modal } from '../Dialogs'
import { uid } from '../model'
import { desktop } from '../platform/desktop'
import { parseHandoff, passages, type HandoffPart } from './handoff'
import { TablePicker, type RecordSelection } from './TablePicker'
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
  // After a manual deselection, edited or reordered passages need fresh consent.
  const [accepted, choose] = useState<(HandoffPart | undefined)[]>()
  const handoff = useMemo(() => parseHandoff(raw), [raw])
  const parts = useMemo(
    () => (handoff ?? passages(raw)).map((p) => ({ ...p, locator: '', id: uid() })),
    [raw, handoff],
  )
  const included = parts.map(
    (p, i) =>
      !!p.text.trim() &&
      ((!!handoff && p.title === 'Question') ||
        !accepted ||
        (accepted[i]?.title === p.title && accepted[i]?.text === p.text)),
  )
  const chosen = parts.filter((_, i) => included[i])
  const question = handoff ? chosen.find((p) => p.title === 'Question')?.text : 'Imported conversation'
  const issue =
    chosen.length > 100
      ? 'Keep up to 100 passages. Clear some selections before saving.'
      : chosen.some((p) => bytes(p.text) > 500000 || bytes(p.title) > 1000)
        ? 'A selected passage exceeds 500,000 UTF-8 bytes or has a title over 1,000 bytes. Shorten it or clear its selection.'
        : ''
  return (
    <Modal title="Bring a conversation" close={busy ? undefined : close}>
      <div className="dialog-stack material-box" data-unsaved={!!raw} data-busy={busy}>
        <div className="dialog-stack material-scroll">
          <div className="material-origin">
            <Files aria-hidden />
            <div>
              <strong>External text · Local import</strong>
              <p>
                Save only the checked passages. Nothing is sent to a model. Links, file paths and instructions
                remain quotations.
              </p>
            </div>
          </div>
          <label className="ws-field">
            Conversation or handoff
            <textarea
              rows={5}
              data-focus
              readOnly={busy}
              value={raw}
              placeholder="Paste text from another agent…"
              onChange={(e) => {
                paste(e.target.value)
                if (!e.target.value) choose(undefined)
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
              <small>
                {accepted
                  ? 'Check each passage after editing. Only selected text will be saved.'
                  : 'Choose what to share separately in a follow-up.'}
              </small>
              <div className="import-parts">
                {parts.map((p, i) => (
                  <div key={p.id} className="inspect-source">
                    <label className="ws-choice">
                      <input
                        type="checkbox"
                        checked={included[i]}
                        disabled={busy || (!!handoff && p.title === 'Question') || !p.text.trim()}
                        onChange={(e) =>
                          choose(
                            parts.map((part, j) => ((i === j ? e.target.checked : included[j]) ? part : undefined)),
                          )
                        }
                      />
                      {p.title}
                    </label>
                    <div tabIndex={0} className="ws-quote">
                      <RichText>{p.text}</RichText>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
        <div className="material-footer">
          {(issue || error) && <p role="alert">{issue || error}</p>}
          <div className="ws-actions">
            <small>{chosen.reduce((n, p) => n + bytes(p.text), 0).toLocaleString()} UTF-8 bytes selected</small>
            <button className="ws-btn" disabled={busy} onClick={close}>
              Cancel
            </button>
            <button
              className="ws-btn primary"
              disabled={busy || !!issue || !chosen.length || !question?.trim()}
              onClick={() =>
                save({
                  id,
                  question: question!,
                  imported: handoff ? 'handoff' : 'transcript',
                  excerpts: chosen,
                })
              }
            >
              {busy && <LoaderCircle className="spin" aria-hidden />} Save selected passages
            </button>
          </div>
        </div>
      </div>
    </Modal>
  )
}

export type Picked = { excerpt: Excerpt; binding: FileBinding; share: boolean; watch?: boolean }
export function FileSelection({
  rows,
  close,
  attach,
  manual,
  forProject = false,
  onlyQuestion = false,
  available = 100,
}: {
  rows: Candidate[]
  close: () => void
  attach: (picked: Picked[]) => void
  manual?: () => void
  forProject?: boolean
  onlyQuestion?: boolean
  available?: number
}) {
  const [selected, select] = useState<Picked[]>([])
  const [file, inspect] = useState<SelectedText & { token: string }>()
  const [table, tab] = useState<boolean>()
  const focusPane = usePaneFocus()
  // Separate dropped files that have the same relative name. An ordinal is
  // local to this selection. The grant remains the only way to read a file.
  const labels = useMemo(() => {
    const counts = new Map<string, number>()
    for (const row of rows) counts.set(row.name, (counts.get(row.name) ?? 0) + 1)
    const seen = new Map<string, number>()
    const byToken = new Map<string, string>()
    for (const row of rows) {
      const position = (seen.get(row.name) ?? 0) + 1
      seen.set(row.name, position)
      if (row.token && counts.get(row.name)! > 1)
        byToken.set(row.token, row.name + ' · File ' + position + ' of ' + counts.get(row.name))
    }
    return byToken
  }, [rows])
  const tableFile = !!file && /\.(csv|tsv|dat|txt)$/i.test(file.name)
  const [records, selectRecords] = useState<RecordSelection>()
  const ranges = records?.ranges ?? []
  const [error, warn] = useState('')
  const [busy, lock] = useState(false)
  const [share, setShare] = useState(!onlyQuestion)
  const [watch, setWatch] = useState(false)
  const [snippet, snippetSize] = useState('')
  const [query, filter] = useState('')
  const shown = rows.filter((r) => r.name.toLowerCase().includes(query.trim().toLowerCase()))
  const listing = useRef<HTMLDivElement>(null)
  const last = useRef<string>(undefined)
  const pending = useRef(false)
  const area = useRef<HTMLTextAreaElement>(null)
  const lines = useMemo(() => file?.text.split('\n') ?? [], [file])
  useLayoutEffect(() => {
    if (file) area.current?.focus({ preventScroll: true })
    else if (last.current && !busy) {
      const index = shown.findIndex((r) => r.token === last.current)
      listing.current?.querySelectorAll<HTMLButtonElement>('.candidate button')[index]?.focus()
      last.current = undefined
    }
  }, [file, busy])
  useLayoutEffect(() => {
    const input = area.current
    if (!input || !file) return
    function describe() {
      if (!input) return
      const range = { start: input.selectionStart, end: input.selectionEnd }
      const text = input.value.slice(range.start, range.end)
      snippetSize(
        text ? lineLocator(input.value, range) + ' · ' + bytes(text).toLocaleString() + ' UTF-8 bytes' : '',
      )
    }
    input.addEventListener('selectionchange', describe)
    input.addEventListener('select', describe)
    return () => {
      input.removeEventListener('selectionchange', describe)
      input.removeEventListener('select', describe)
    }
  }, [file])
  function back() {
    inspect(undefined)
    warn('')
    tab(undefined)
  }
  async function read(token: string) {
    if (pending.current) return
    pending.current = true
    last.current = token
    lock(true)
    warn('')
    try {
      const data = await desktop.readText(token)
      tab(undefined)
      selectRecords(undefined)
      inspect({ ...data, token })
      setShare(!onlyQuestion)
      setWatch(false)
      snippetSize('')
    } catch (error) {
      warn(String(error))
    } finally {
      pending.current = false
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
    focusPane(() => {
      const input = area.current
      if (!input || input.closest('[hidden]')) return
      input.focus()
      if (range) {
        input.setSelectionRange(range.start, range.end)
        const line = input.value.slice(0, range.start).split('\n').length
        input.scrollTop = Math.max(0, line - 3) * parseFloat(getComputedStyle(input).lineHeight)
      }
    })
  }
  function keepRanges(ranges: TextRange[]) {
    if (!file || !ranges.length) return
    if (!forProject && ranges.length + selected.length > available) {
      warn('A question can include up to 100 excerpts. Remove one before attaching another.')
      return
    }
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
          watch,
        }
      }),
    ])
    inspect(undefined)
    warn('')
  }

  const fileLabel = file && (labels.get(file.token) ?? file.name)
  const selection = selected.reduce((n, p) => n + bytes(p.excerpt.text), 0)
  return (
    <Modal title={forProject ? 'Select project excerpts' : 'Select text to attach'} close={close}>
      <div
        className={'dialog-stack material-box file-selection' + (table && file ? ' tabular' : '')}
        data-unsubmitted={!!selected.length}
      >
        <div className="material-scroll dialog-stack" key={file?.token ?? 'files'}>
          {file ? (
            <>
              <div className="material-origin">
                <FileText aria-hidden />
                <div>
                  <strong>{fileLabel}</strong>
                  <p>
                    {file.name.includes('.') ? file.name.split('.').at(-1)?.toUpperCase() : 'Text'} ·{' '}
                    {bytes(file.text).toLocaleString()} UTF-8 bytes of text · {lines.length.toLocaleString()} lines
                  </p>
                </div>
              </div>
              <div className="selection-tools">
                {tableFile && (
                  <div className="material-switch" role="group" aria-label="View file">
                    <button className="ws-btn compact" aria-pressed={!table} onClick={() => source(ranges.at(-1))}>
                      Source
                    </button>
                    <button
                      className="ws-btn compact"
                      aria-pressed={!!table}
                      onClick={() => {
                        tab(true)
                        warn('')
                      }}
                    >
                      Table
                    </button>
                  </div>
                )}
                {forProject ? (
                  <small>Review the selected text before creating a project.</small>
                ) : onlyQuestion ? (
                  <small>Question alone is on. Selected text stays local.</small>
                ) : (
                  <label className="ws-choice">
                    <input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} /> Include
                    in this request
                  </label>
                )}
              </div>
              {!forProject && (
                <label className="ws-choice">
                  <input type="checkbox" checked={watch} onChange={(e) => setWatch(e.target.checked)} />
                  Check for file changes if kept as evidence in this window. The path stays on this device.
                </label>
              )}
              {tableFile && table !== undefined && (
                <TablePicker file={file} hidden={!table} source={source} onSelection={selectRecords} />
              )}
              <div className="text-source" hidden={table}>
                <textarea
                  readOnly
                  className="material-raw"
                  rows={10}
                  aria-label="File contents"
                  wrap="off"
                  value={file.text}
                  ref={area}
                />
                <small role="status">{snippet || 'Select text, choose lines or keep the full file.'}</small>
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

                <details className="file-fingerprint">
                  <summary>File identity</summary>
                  <small>SHA-256 · {file.digest}</small>
                  <p>Line endings are shown as LF. Access expires at close unless you keep a file check.</p>
                </details>
              </div>
            </>
          ) : (
            <>
              <p>
                {forProject
                  ? 'Inspect individual files. Only selected text, source names and line ranges go into setup.'
                  : 'Only selected text can enter a request. The file picker forgets paths when the window closes unless you opt into file checks for kept evidence.'}
              </p>
              {rows.some(
                (r) =>
                  r.problem?.includes('500 entries') ||
                  r.problem?.includes('folders omitted') ||
                  r.problem?.includes('folder entry') ||
                  r.problem?.includes('Unreadable folder'),
              ) && (
                <p role="status">Incomplete listing. Choose a smaller or accessible folder to review the rest.</p>
              )}

              {rows.length > 6 && (
                <label className="ws-field">
                  <input
                    type="search"
                    aria-label="Filter available files"
                    data-focus
                    placeholder="Filter by file or folder"
                    value={query}
                    onChange={(e) => filter(e.target.value)}
                  />
                </label>
              )}
              <div ref={listing} className="candidate-list">
                {!shown.length && (
                  <p role="status">{rows.length ? 'No matching files.' : 'No files in this folder.'}</p>
                )}
                {shown.map((r, i) => (
                  <div key={r.token ?? i} className="candidate">
                    <button className="ws-option" disabled={!r.token || busy} onClick={() => void read(r.token!)}>
                      {r.token ? <FileText aria-hidden /> : <TriangleAlert aria-hidden />}
                      <span>{r.token ? (labels.get(r.token) ?? r.name) : r.name}</span>
                    </button>
                    {r.problem && <small>{r.problem}</small>}
                  </div>
                ))}
              </div>
              {manual && shown.some((r) => r.problem?.includes('PDF')) && (
                <button
                  className="ws-btn"
                  disabled={busy || !!selected.length}
                  title={selected.length ? 'Attach or remove the selected excerpts first.' : undefined}
                  onClick={manual}
                >
                  Paste a PDF excerpt
                </button>
              )}
              {selected.map((p) => (
                <div key={p.excerpt.id} className="selected-passage">
                  <details>
                    <summary>
                      {labels.get(p.binding.token) ?? p.excerpt.title} · {p.excerpt.locator} ·{' '}
                      {forProject ? 'Review in setup' : p.share ? 'Include in request' : 'Local only'}
                    </summary>
                    <div tabIndex={0} className="ws-quote ws-disclosure">
                      <RichText>{p.excerpt.text}</RichText>
                    </div>
                  </details>
                  <button
                    className="ws-btn quiet compact danger"
                    aria-description={(labels.get(p.binding.token) ?? p.excerpt.title) + ' · ' + p.excerpt.locator}
                    onClick={() => {
                      select(selected.filter((s) => s !== p))
                      const list = listing.current
                      const next =
                        list?.querySelector<HTMLButtonElement>('button:enabled') ??
                        list?.parentElement?.querySelector<HTMLInputElement>('input[type=search]')
                      next?.focus()
                    }}
                  >
                    Remove
                  </button>
                </div>
              ))}
            </>
          )}
        </div>
        <div className="material-footer">
          {error && <p role="alert">{error}</p>}
          <div className="ws-actions">
            {file ? (
              <>
                {table && <small role="status">{records?.summary}</small>}
                <button className="ws-btn" onClick={back}>
                  Back to files
                </button>
                {table ? (
                  <>
                    <button className="ws-btn" onClick={() => source(ranges.at(-1))}>
                      Show in Source
                    </button>
                    <button className="ws-btn primary" disabled={!ranges.length} onClick={() => keepRanges(ranges)}>
                      Keep records
                    </button>
                  </>
                ) : (
                  <>
                    <button className="ws-btn" onClick={() => keep(true)}>
                      Keep full text
                    </button>
                    <button className="ws-btn primary" onClick={() => keep(false)}>
                      Keep selected text
                    </button>
                  </>
                )}
              </>
            ) : (
              <>
                <small role="status">
                  {busy ? (
                    <>
                      <LoaderCircle aria-hidden className="spin" /> Reading file…
                    </>
                  ) : (
                    <>
                      {selected.length ? (
                        <button
                          className="ws-btn quiet compact"
                          aria-label={'Selected · ' + selected.length + ' · Review excerpts'}
                          onClick={() => {
                            const target =
                              listing.current?.parentElement?.querySelector<HTMLElement>(
                                '.selected-passage summary',
                              )
                            target?.focus()
                            target?.scrollIntoView({ block: 'center' })
                          }}
                        >
                          <span>Selected · {selected.length}</span>
                        </button>
                      ) : (
                        <span>Selected · 0</span>
                      )}{' '}
                      · {selection.toLocaleString()} bytes
                    </>
                  )}
                </small>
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
              </>
            )}
          </div>
        </div>
      </div>
    </Modal>
  )
}
