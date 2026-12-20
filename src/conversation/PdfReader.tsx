import { useEffect, useRef, useState } from 'react'
import { Modal } from '../Dialogs'
import { useFileTarget } from '../desktop/fileDrop'
import { desktop, type SelectedPdf } from '../platform/desktop'
import type { PdfSession, PageInfo, PdfHit } from './pdfSession'
import type { PdfAttachment, PdfReview, Excerpt } from './types'
import { uid } from '../model'
import { PdfPassage } from './PdfPassage'
import { releasePassages } from './pdfPassages'
import { byteOffsets } from './table'
import './pdf.css'

type Search = { term: string; hits: PdfHit[]; more: boolean; at: number }

export function PdfReader({
  close,
  manual,
  attach,
}: {
  close: () => void
  manual: (e?: Excerpt) => void
  attach: (p: PdfAttachment, include: boolean) => void
}) {
  const [file, select] = useState<SelectedPdf>()
  const [issue, warn] = useState('')
  const [busy, working] = useState('')
  const [pages, count] = useState(0)
  const [info, show] = useState<PageInfo>()
  const [zoom, rescale] = useState(1)
  const [search, results] = useState<Search>()
  const [term, type] = useState('')
  const [review, edit] = useState<PdfReview>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const text = useRef<HTMLTextAreaElement>(null)
  const reader = useRef<PdfSession>(undefined)
  const current = useRef<SelectedPdf>(undefined)
  const request = useRef(0)
  const saving = useRef(false)
  const drop = useFileTarget('pdf-reader', busy || file ? undefined : 'attachments', (paths) => {
    if (paths.length === 1) void open(paths[0])
    else warn('Select one PDF at a time.')
  })
  function release() {
    reader.current?.close()
    reader.current = undefined
    if (current.current) void desktop.closePdf(current.current.token).catch(() => {})
    current.current = undefined
    if (canvas.current) canvas.current.width = canvas.current.height = 0
  }
  useEffect(
    () => () => {
      request.current++
      release()
    },
    [],
  )
  function reset() {
    request.current++
    release()
    select(undefined)
    show(undefined)
    edit(undefined)
    count(0)
    rescale(1)
    results(undefined)
    type('')
    warn('')
  }
  async function run(label: string, task: (live: () => boolean) => Promise<void>) {
    if (saving.current) return
    saving.current = true
    const id = ++request.current
    const live = () => request.current === id
    working(label)
    warn('')
    try {
      await task(live)
    } catch (e) {
      if (!live()) return
      release()
      show(undefined)
      select(undefined)
      results(undefined)
      count(0)
      const error = e instanceof Error ? e.message : ''
      warn(
        /^(PDF |The PDF|The local PDF|Encrypted|Page too large|Only static|Select |Choose |Invalid or oversized|Links and junctions|Unavailable|Cannot read|Could not read)/.test(
          error,
        )
          ? error
          : 'Unable to read this PDF offline. Choose another document or paste an excerpt.',
      )
    } finally {
      saving.current = false
      if (live()) working('')
    }
  }
  function open(path?: string) {
    return run('Opening PDF…', async (live) => {
      const source = path ?? (await desktop.choosePdf())
      if (!source || !live()) return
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
      const first = await session.page(1, 1, canvas.current!)
      if (live()) {
        rescale(1)
        select(chosen)
        count(total)
        show(first)
      }
    })
  }
  async function display(live: () => boolean, page: number, scale: number, hit?: PdfHit) {
    const value = await reader.current!.page(page, scale, canvas.current!)
    if (!live()) return
    rescale(scale)
    show(value)
    if (!hit) results(undefined)
    requestAnimationFrame(() => {
      if (!live()) return
      canvas.current?.parentElement?.scrollTo(0, 0)
      const area = text.current
      if (!area) return
      if (hit) {
        area.focus({ preventScroll: true })
        area.setSelectionRange(hit.start, hit.end)
        area.scrollIntoView({ block: 'nearest' })
      } else area.scrollTop = 0
    })
  }
  function move(page: number, scale = zoom) {
    void run('Loading page…', (live) => display(live, page, scale))
  }
  async function visit(live: () => boolean, next: Search) {
    const hit = next.hits[next.at]
    if (hit) await display(live, hit.page, zoom, hit)
    if (live()) results(next)
  }
  function find() {
    if (!term.trim()) return
    void run('Searching…', async (live) => {
      const matches = await reader.current!.find(term, (page) => {
        if (live()) working('Searching page ' + page + ' of ' + pages + '…')
      })
      if (live()) await visit(live, { term, ...matches, at: 0 })
    })
  }
  function step(delta: number) {
    if (!search?.hits.length) return
    const n = search.hits.length
    void run('Opening match…', (live) => visit(live, { ...search, at: (search.at + n + delta) % n }))
  }
  function stage() {
    const field = text.current
    if (!file || !info || !field || field.value !== info.text) return
    const start = field.selectionStart,
      end = field.selectionEnd
    const original = info.text.slice(start, end)
    if (!original.trim()) {
      warn('Select one passage in Extracted page text first.')
      field.focus()
      return
    }
    warn('')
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
    requestAnimationFrame(() => document.querySelector<HTMLInputElement>('.pdf-passage input')?.focus())
  }
  async function add(include: boolean) {
    if (!file || !review || saving.current) return
    saving.current = true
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
      if (id === request.current)
        warn(String(error) + ' Reselect the file or continue with a manual transcription.')
    } finally {
      saving.current = false
      if (id === request.current) working('')
    }
  }
  function transcribe() {
    if (!file || !info) {
      manual()
      return
    }
    const label = review?.label ?? info.label
    const detail = review?.detail
    manual({
      id: uid(),
      title: review?.title ?? file.name,
      text: review?.text ?? '',
      locator:
        'Manual PDF transcription · Unverified · Physical page ' +
        info.page +
        (label ? ' · Printed label ' + label : '') +
        (detail ? ' · ' + detail : ''),
    })
  }
  return (
    <Modal title="Read a PDF locally" close={close}>
      <div className="dialog-stack pdf-reader">
        {!file && (
          <div className="dialog-stack" ref={drop.attachments}>
            <p>
              Choose or drop one PDF. Opening reads this document locally for up to 15 minutes. Nothing is
              attached, sent or saved.
            </p>
            <small>
              Static PDFs up to 12 MiB and 200 pages. No scripts, links, forms, OCR or embedded file actions.
              Complex fonts and images may be unavailable.
            </small>
            <div>
              <button className="ws-btn" data-focus disabled={!!busy} onClick={() => void open()}>
                Choose PDF
              </button>
            </div>
          </div>
        )}
        {issue && <p role="alert">{issue}</p>}
        {file && info && (
          <fieldset className="dialog-stack" disabled={!!busy || !!review}>
            <strong>
              {file.name} · Physical page {info.page} of {pages}
              {info.label ? ' · Printed label ' + info.label : ' · No printed label'}
            </strong>
            <div className="ws-row">
              <button className="ws-btn" disabled={info.page === 1} onClick={() => move(info.page - 1)}>
                Previous page
              </button>
              <label>
                Go to page{' '}
                <select value={info.page} onChange={(e) => move(Number(e.target.value))}>
                  {Array.from({ length: pages }, (_, i) => (
                    <option value={i + 1} key={i}>
                      {i + 1}
                    </option>
                  ))}
                </select>
              </label>
              <button className="ws-btn" disabled={info.page === pages} onClick={() => move(info.page + 1)}>
                Next page
              </button>
              <label>
                Zoom{' '}
                <select value={zoom} onChange={(e) => move(info.page, Number(e.target.value))}>
                  {[0.5, 0.75, 1, 1.25, 1.5, 2].map((n) => (
                    <option key={n} value={n}>
                      {n * 100}%
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <form
              className="ws-row"
              onSubmit={(e) => {
                e.preventDefault()
                find()
              }}
            >
              <input
                aria-label="Find text in PDF"
                type="search"
                maxLength={200}
                value={term}
                onChange={(e) => {
                  type(e.target.value)
                  results(undefined)
                }}
              />
              <button className="ws-btn" disabled={!term.trim()}>
                Search PDF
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
                      <button type="button" className="ws-btn" onClick={() => step(-1)}>
                        Previous match
                      </button>
                      <button type="button" className="ws-btn" onClick={() => step(1)}>
                        Next match
                      </button>
                    </>
                  )}
                </>
              )}
            </form>
          </fieldset>
        )}
        {busy && <p role="status">{busy}</p>}
        <div className={review ? 'pdf-spread' : ''}>
          <div
            className="pdf-canvas"
            hidden={!file || (!!busy && !review)}
            tabIndex={0}
            aria-label="Scrollable page image"
          >
            <canvas ref={canvas} aria-label={'PDF page ' + (info?.page ?? '')} />
          </div>
          {file && info && review && (
            <PdfPassage
              review={review}
              info={info}
              change={edit}
              attach={add}
              busy={!!busy}
              cancel={() => {
                warn('')
                edit(undefined)
                requestAnimationFrame(() => text.current?.focus())
              }}
            />
          )}
        </div>
        {file && info && !busy && !review && (
          <>
            {info.text.trim() ? (
              <>
                <small>
                  Extracted text can differ from the image, especially in columns, equations and reading
                  order.
                </small>
                <textarea ref={text} readOnly aria-label="Extracted page text" rows={5} value={info.text} />
                <div>
                  <button className="ws-btn" onClick={stage}>
                    Review selected passage
                  </button>
                </div>
              </>
            ) : (
              <p>No selectable text on this page. No OCR was run.</p>
            )}
          </>
        )}
        <div className="ws-actions">
          <button className="ws-btn" onClick={close}>
            Close reader
          </button>
          {file && (
            <button className="ws-btn" disabled={!!busy} onClick={reset}>
              Choose another PDF
            </button>
          )}
          <button className="ws-btn" disabled={!!busy} onClick={transcribe}>
            Paste a passage manually
          </button>
        </div>
      </div>
    </Modal>
  )
}
