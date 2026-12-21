import { useLayoutEffect, useRef, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  FileText,
  FileUp,
  LoaderCircle,
  Search as SearchIcon,
  ArrowUp,
  ArrowDown,
  TextSelect,
} from 'lucide-react'
import { Modal } from '../Dialogs'
import { useFileTarget } from '../desktop/fileDrop'
import { desktop, type SelectedPdf } from '../platform/desktop'
import type { PdfSession, PdfHit } from './pdfSession'
import type { PdfAttachment, PdfReview, Excerpt } from './types'
import { uid } from '../model'
import { PdfPassage, reviewIssue } from './PdfPassage'
import { usePdfPage, type View } from './usePdfPage'
import { releasePassages } from './pdfPassages'
import { byteOffsets } from './table'
import { bytes } from './Paste'
import './pdf.css'

type Search = { hits: PdfHit[]; more: boolean; at: number; skipped: number[] }
type Destination = { page: number; zoom: View['zoom'] }
const initial: Destination = { page: 1, zoom: 'fit' }

export function PdfReader({
  close,
  manual,
  attach,
  onlyQuestion = false,
  full = false,
}: {
  close: () => void
  manual: (e?: Excerpt) => void
  attach: (p: PdfAttachment, include: boolean) => void
  onlyQuestion?: boolean
  full?: boolean
}) {
  const [file, select] = useState<SelectedPdf>()
  const [issue, warn] = useState('')
  const [busy, working] = useState('')
  const [pages, count] = useState(0)
  const [view, show] = useState<View>()
  const [target, choose] = useState(initial)
  const [search, results] = useState<Search>()
  const [term, type] = useState('')
  const [review, edit] = useState<PdfReview>()
  const [checked, confirm] = useState(false)
  const [include, share] = useState(!onlyQuestion)
  const [attaching, lock] = useState(false)
  const [expired, expire] = useState(false)
  const reader = useRef<PdfSession>(undefined)
  const current = useRef<SelectedPdf>(undefined)
  const until = useRef(0)
  const request = useRef(0)
  const queue = useRef(Promise.resolve())
  const pending = useRef(false)
  const chooser = useRef<HTMLButtonElement>(null)
  const findBox = useRef<HTMLInputElement>(null)
  const passage = useRef<HTMLTextAreaElement>(null)
  const destination = useRef<'chooser' | 'findBox' | 'passage' | 'text'>(undefined)
  const { image, paper, text, selection, readSelection } = usePdfPage(view)
  const info = view?.info
  const chosen = info?.text.slice(selection.start, selection.end) ?? ''
  const problem = full
    ? 'A question can include up to 100 excerpts. Remove one before attaching another.'
    : review
      ? reviewIssue(review)
      : ''
  const drop = useFileTarget('pdf-reader', busy || file ? undefined : 'attachments', (paths) => {
    if (paths.length === 1) open(paths[0])
    else warn('Select one PDF at a time.')
  })
  function release() {
    reader.current?.close()
    reader.current = undefined
    if (current.current) void desktop.closePdf(current.current.token).catch(() => {})
    current.current = undefined
  }
  useLayoutEffect(
    () => () => {
      request.current++
      release()
    },
    [],
  )
  useLayoutEffect(() => {
    if (!file) return
    const timeout = setTimeout(
      () => {
        if (current.current !== file) return
        request.current++
        release()
        pending.current = false
        lock(false)
        working('')
        expire(true)
        confirm(false)
        warn('PDF access expired. Choose the file again or continue with a manual transcription.')
      },
      Math.max(0, until.current - Date.now()),
    )
    return () => clearTimeout(timeout)
  }, [file])

  // Move focus with the pane change. A later frame could steal the first
  // keystroke from someone who already moved on to the source name.
  useLayoutEffect(() => {
    if (!destination.current || busy) return
    const target = { chooser, findBox, passage, text }[destination.current]
    destination.current = undefined
    target.current?.focus({ preventScroll: true })
  })

  function reset() {
    request.current++
    release()
    queue.current = Promise.resolve()
    pending.current = false
    select(undefined)
    show(undefined)
    edit(undefined)
    expire(false)
    count(0)
    choose(initial)
    results(undefined)
    type('')
    warn('')
    working('')
    confirm(false)
    destination.current = 'chooser'
  }
  // Serialize access to the worker and native page registration. A newer
  // navigation invalidates the previous result before it can become visible.
  function run(label: string, task: (live: () => boolean) => Promise<void>) {
    if (attaching || expired) return
    const id = ++request.current
    const live = () => id === request.current
    pending.current = true
    working(label)
    warn('')
    queue.current = queue.current.then(async () => {
      if (!live()) return
      try {
        await task(live)
      } catch (e) {
        if (!live()) return
        const error = e instanceof Error ? e.message : String(e)
        if (review) {
          release()
          expire(true)
          confirm(false)
          warn('This PDF could not be rechecked. Choose it again or continue with a manual transcription.')
        } else {
          reset()
          warn(
            /^(PDF |The PDF|The local PDF|Encrypted|Page too large|Only static|Select |Choose |Invalid or oversized|Links and junctions|Unavailable|Cannot read|Could not read)/.test(
              error,
            )
              ? error
              : 'Unable to read this PDF offline. Choose another document or paste an excerpt.',
          )
        }
      } finally {
        if (live()) {
          working('')
          pending.current = false
        }
      }
    })
  }
  function open(path?: string) {
    if (pending.current || current.current) return
    run('Opening PDF…', async (live) => {
      const source = path ?? (await desktop.choosePdf())
      if (!source || !live()) {
        if (live()) destination.current = 'chooser'
        return
      }
      until.current = Date.now() + 15 * 60 * 1000
      const chosen = await desktop.selectPdf(source)
      if (!live()) {
        void desktop.closePdf(chosen.token).catch(() => {})
        return
      }
      current.current = chosen
      const { PdfSession } = await import('./pdfSession')
      if (!live()) return
      const session = (reader.current = new PdfSession(chosen))
      const total = await session.open()
      if (!live()) return
      const first = await session.page(1, 1)
      if (!live()) return
      destination.current = 'findBox'
      select(chosen)
      count(total)
      show({ info: first, zoom: 'fit' })
    })
  }
  async function display(live: () => boolean, next: Destination, hit?: PdfHit) {
    const value = await reader.current!.page(next.page, next.zoom === 'fit' ? 1 : next.zoom)
    if (!live()) return
    if (review && (value.page !== review.page || value.text !== info?.text))
      throw Error('The PDF page or extracted text changed.')
    choose(next)
    show({ info: value, zoom: next.zoom, hit })
  }
  function move(next: Destination) {
    if (
      !file ||
      expired ||
      attaching ||
      next.page < 1 ||
      next.page > pages ||
      (review && next.page !== review.page)
    )
      return
    choose(next)
    if (next.page !== info?.page) results(undefined)
    run('Loading page…', (live) => display(live, next))
  }
  async function visit(live: () => boolean, next: Search) {
    const hit = next.hits[next.at]
    if (hit) await display(live, { page: hit.page, zoom: target.zoom }, hit)
    if (live()) results(next)
  }
  function find() {
    if (!term.trim() || pending.current || review) return
    run('Searching…', async (live) => {
      const matches = await reader.current!.find(term, (page) => {
        if (live()) working('Searching page ' + page + ' of ' + pages + '…')
      })
      if (live()) await visit(live, { ...matches, at: 0 })
    })
  }
  function step(delta: number) {
    if (!search?.hits.length || pending.current || review) return
    const n = search.hits.length
    run('Opening match…', (live) => visit(live, { ...search, at: (search.at + n + delta) % n }))
  }
  function stage() {
    const field = text.current
    if (!file || !info || !field || field.value !== info.text || pending.current || expired || review) return
    // Also cover selection and keyboard activation within the same frame.
    readSelection()
    const start = field.selectionStart,
      end = field.selectionEnd
    const original = info.text.slice(start, end)
    if (!original.trim()) {
      warn('Select one passage in Extracted page text first.')
      field.focus()
      return
    }
    warn('')
    confirm(false)
    share(!onlyQuestion)
    destination.current = 'passage'
    edit({
      page: info.page,
      ...byteOffsets(info.text, { start, end }),
      original,
      text: original,
      title: file.name,
      label: info.label ?? '',
      detail: '',
      uncertain: false,
    })
  }
  function back() {
    if (!expired) warn('')
    confirm(false)
    destination.current = 'text'
    edit(undefined)
  }
  async function add() {
    if (
      !file ||
      !info ||
      !review ||
      pending.current ||
      !checked ||
      !!problem ||
      expired ||
      file !== current.current ||
      review.page !== info.page ||
      review.original !== chosen
    )
      return
    pending.current = true
    lock(true)
    const id = ++request.current
    working('Checking PDF and selected passage…')
    warn('')
    try {
      const attachment = await desktop.attachPdf(file.token, review)
      if (id !== request.current) {
        releasePassages([attachment.binding])
        return
      }
      current.current = undefined
      release()
      attach(attachment, include)
    } catch (error) {
      if (id === request.current) {
        confirm(false)
        if (/expired|changed|unavailable/i.test(String(error))) expire(true)
        warn(String(error) + ' Reselect the file or continue with a manual transcription.')
      }
    } finally {
      if (id === request.current) {
        pending.current = false
        lock(false)
        working('')
      }
    }
  }
  function transcribe() {
    if (pending.current) return
    if (!file || !info) {
      manual()
      return
    }
    const label = review?.label ?? info.label
    const detail = review?.detail
    manual({
      id: uid(),
      title: review?.title ?? file.name,
      text: review?.text ?? chosen,
      locator:
        'Manual PDF transcription · Unverified · Physical page ' +
        info.page +
        (label ? ' · ' + (label === info.label ? 'Printed label ' : 'Corrected label ') + label : '') +
        (detail ? ' · ' + detail : ''),
    })
  }

  return (
    <Modal title="Read a PDF locally" close={attaching ? undefined : review ? back : close}>
      <div className="pdf-reader dialog-stack" data-open={!!file} data-busy={attaching}>
        {!file ? (
          <div className="dialog-stack pdf-choose" ref={drop.attachments}>
            <div className="material-origin">
              <FileText aria-hidden />
              <div>
                <strong>Inspect a local document</strong>
                <p>
                  Drop one PDF or choose a file. Access lasts up to 15 minutes. Nothing is attached, sent or saved.
                </p>
              </div>
            </div>
            <button
              type="button"
              ref={chooser}
              className="ws-btn primary"
              data-focus
              disabled={!!busy}
              onClick={() => open()}
            >
              <FileUp aria-hidden />
              Choose PDF
            </button>
            <small>
              Static PDFs up to 12 MiB and 200 pages. Scripts, links, forms and embedded file actions stay off.
              Complex fonts and images may be unavailable.
            </small>
          </div>
        ) : (
          info && (
            <>
              <div className="pdf-top">
                <div className="pdf-meta">
                  <FileText aria-hidden size={18} />
                  <div>
                    <strong title={file.name}>{file.name}</strong>
                    <small>
                      Physical page {info.page} of {pages}
                      {info.label ? ' · Printed label ' + info.label : ' · No printed label'}
                    </small>
                  </div>
                  <details className="file-fingerprint">
                    <summary>Revision {file.digest.slice(0, 10)}</summary>
                    <small>
                      {file.name} · SHA-256 · {file.digest} · Temporary local access
                    </small>
                  </details>
                  {!review && (
                    <button className="ws-btn compact" disabled={attaching} onClick={reset}>
                      Choose another PDF
                    </button>
                  )}
                </div>
                <div className="pdf-toolbar">
                  <div className="pdf-tools" role="group" aria-label="Page controls">
                    {!review && (
                      <>
                        <button
                          className="ws-icon"
                          aria-label="Previous page"
                          title="Previous page"
                          disabled={expired || target.page === 1}
                          onClick={() => move({ ...target, page: target.page - 1 })}
                        >
                          <ChevronLeft />
                        </button>
                        <label className="ws-field inline">
                          <span>Page</span>
                          <select
                            aria-label="Go to page"
                            disabled={expired}
                            value={target.page}
                            onChange={(e) => move({ ...target, page: Number(e.target.value) })}
                          >
                            {Array.from({ length: pages }, (_, i) => (
                              <option value={i + 1} key={i}>
                                {i + 1}
                              </option>
                            ))}
                          </select>
                        </label>
                        <button
                          className="ws-icon"
                          aria-label="Next page"
                          title="Next page"
                          disabled={expired || target.page === pages}
                          onClick={() => move({ ...target, page: target.page + 1 })}
                        >
                          <ChevronRight />
                        </button>
                      </>
                    )}
                    <label className="ws-field inline">
                      <span>Zoom</span>
                      <select
                        aria-label="Zoom"
                        disabled={attaching || expired}
                        value={target.zoom}
                        onChange={(e) =>
                          move({ ...target, zoom: e.target.value === 'fit' ? 'fit' : Number(e.target.value) })
                        }
                      >
                        <option value="fit">Fit page</option>
                        {[0.5, 0.75, 1, 1.25, 1.5, 2].map((n) => (
                          <option key={n} value={n}>
                            {n * 100}%
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  {!review ? (
                    <form
                      className="pdf-tools pdf-search"
                      onSubmit={(e) => {
                        e.preventDefault()
                        find()
                      }}
                    >
                      <input
                        ref={findBox}
                        aria-label="Find text in PDF"
                        type="search"
                        maxLength={200}
                        value={term}
                        disabled={expired}
                        readOnly={!!busy}
                        placeholder="Find in PDF"
                        onChange={(e) => {
                          type(e.target.value)
                          results(undefined)
                        }}
                      />
                      <button
                        className="ws-icon"
                        aria-label="Search PDF"
                        title="Search PDF"
                        disabled={!term.trim() || !!busy || expired}
                      >
                        <SearchIcon />
                      </button>
                      {search && (
                        <>
                          <span role="status">
                            {search.hits.length
                              ? search.at + 1 + ' of ' + search.hits.length + (search.more ? '+' : '') + ' matches'
                              : 'No matches'}
                          </span>
                          {!!search.hits.length && (
                            <>
                              <button
                                type="button"
                                className="ws-icon"
                                aria-label="Previous match"
                                title="Previous match"
                                disabled={!!busy || expired}
                                onClick={() => step(-1)}
                              >
                                <ArrowUp />
                              </button>
                              <button
                                type="button"
                                className="ws-icon"
                                aria-label="Next match"
                                title="Next match"
                                disabled={!!busy || expired}
                                onClick={() => step(1)}
                              >
                                <ArrowDown />
                              </button>
                            </>
                          )}
                        </>
                      )}
                    </form>
                  ) : (
                    <small>Check the passage against the image before attaching.</small>
                  )}
                </div>
                {!!search?.skipped.length && (
                  <small role="status">
                    Search skipped {search.skipped.length} pages where text extraction failed.
                  </small>
                )}
              </div>
              <div className="pdf-spread" aria-busy={!!busy}>
                <div
                  ref={image}
                  className="pdf-canvas"
                  tabIndex={0}
                  role="region"
                  aria-label="Scrollable page image"
                  inert={!!busy || expired}
                >
                  <div className="pdf-paper" ref={paper} inert={!!review} />
                </div>
                <div className="pdf-extract" hidden={!!review} inert={!!busy || expired}>
                  {info.text.trim() ? (
                    <>
                      <div className="pdf-text-top">
                        <strong>Extracted page text</strong>
                        <button
                          type="button"
                          className="ws-btn quiet compact"
                          onClick={() => {
                            text.current?.focus()
                            text.current?.select()
                          }}
                        >
                          <TextSelect aria-hidden />
                          Select all text
                        </button>
                      </div>
                      <textarea ref={text} readOnly aria-label="Extracted page text" rows={5} value={info.text} />
                      <small>
                        {info.overlay
                          ? 'Select on the page or in this text.'
                          : 'Page highlighting is unavailable. Select in this text.'}{' '}
                        Verify symbols, columns and reading order.
                      </small>
                    </>
                  ) : (
                    <p role="status">
                      {info.problem || 'No selectable text on this page. No OCR was run.'} Use a manual passage to
                      transcribe from the image.
                    </p>
                  )}
                </div>
                {review && (
                  <PdfPassage
                    passage={passage}
                    info={info}
                    review={review}
                    change={edit}
                    busy={!!busy || expired}
                    checked={checked}
                    confirm={confirm}
                    onlyQuestion={onlyQuestion}
                    include={include}
                    share={share}
                  />
                )}
              </div>
            </>
          )
        )}
        <div className="material-footer">
          {(issue || problem) && <p role="alert">{issue || problem}</p>}
          <div className="ws-actions">
            {busy ? (
              <small role="status">
                <LoaderCircle className="spin" aria-hidden /> {busy}
              </small>
            ) : (
              !!file &&
              info && (
                <small role="status">
                  {review
                    ? bytes(review.text).toLocaleString() + ' UTF-8 bytes to attach'
                    : chosen.trim()
                      ? bytes(chosen).toLocaleString() + ' UTF-8 bytes selected'
                      : 'No passage selected'}
                </small>
              )
            )}
            {!review ? (
              <button className="ws-btn" onClick={close}>
                Close reader
              </button>
            ) : (
              <button className="ws-btn" disabled={attaching} onClick={back}>
                Cancel passage
              </button>
            )}
            <button className="ws-btn" disabled={!!busy} onClick={transcribe}>
              Paste a passage manually
            </button>
            {review ? (
              <button
                className="ws-btn primary"
                disabled={!checked || !!busy || expired || !!problem || review.original !== chosen}
                onClick={() => void add()}
              >
                Add PDF excerpt
              </button>
            ) : (
              info?.text.trim() && (
                <button className="ws-btn primary" onClick={stage} disabled={expired || !!busy || full}>
                  Review selected passage
                </button>
              )
            )}
          </div>
        </div>
      </div>
    </Modal>
  )
}
