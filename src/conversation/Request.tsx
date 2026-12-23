import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpRight, FileText, LockKeyhole } from 'lucide-react'
import { Modal } from '../Dialogs'
import { destination, isSimulated } from '../model-picker/choices'
import { PriorQuotes } from './AskQuote'
import { desktop, type Project, type Simulation } from '../platform/desktop'
import type { ChatPreview, ChatRequest, Draft, Turn } from './types'
import { withSource } from './Sources'
import { OmissionNote } from './OmissionNote'

export function requestSummary({ materials, history, guidance }: ChatPreview['record']) {
  const count = (n: number, noun: string) => n + ' ' + noun + (n === 1 ? '' : 's')
  return [
    count(materials.length, 'source'),
    count(history.length, 'earlier exchange'),
    ...(guidance.length ? [count(guidance.length, 'guidance note')] : []),
  ].join(' · ')
}

// Keep the request and its approval token together. Old promises may finish
// after typing, switching threads, changing providers or receiving a reply.
export function usePreview(request: ChatRequest, project: Project | undefined, enabled: boolean) {
  const [revision, refresh] = useState(0)
  const [response, set] = useState<{ key: string; preview?: ChatPreview; problem?: string }>()
  const key =
    enabled && request.model && request.input.question.trim()
      ? JSON.stringify([request, project?.revision, project?.journal.revision, revision])
      : ''
  useEffect(() => {
    if (!key) {
      set(undefined)
      return
    }
    let live = true
    const id = window.setTimeout(
      () =>
        desktop.previewTurn(JSON.parse(key)[0]).then(
          (preview) => {
            if (live) set({ key, preview })
          },
          (reason) => {
            if (live) set({ key, problem: String(reason) })
          },
        ),
      45,
    )
    return () => {
      live = false
      window.clearTimeout(id)
    }
  }, [key])
  return {
    preview: response?.key === key ? response.preview : undefined,
    problem: response?.key === key ? response.problem : undefined,
    pending: !!key && response?.key !== key,
    refresh: () => refresh((n) => n + 1),
  }
}

export function Request({
  back,
  history,
  model,
  origin,
  draft,
  patch,
  project,
  preview,
  turns,
  previous,
  pending,
  problem,
  inspect,
}: {
  back: () => void
  history: Simulation[]
  model: string
  origin?: string
  draft: Draft
  patch: (p: Partial<Draft>) => void
  project?: Project
  preview?: ChatPreview
  turns: Turn[]
  previous?: string
  pending: boolean
  problem?: string
  inspect?: (runId: string) => void
}) {
  const [open, setOpen] = useState(false)
  const initial = useRef<string | undefined>(undefined)
  const body = useRef<HTMLDivElement>(null)
  const [expanded, expand] = useState(false)
  const used = useMemo(() => (preview ? new TextEncoder().encode(preview.text).length : 0), [preview])
  const count = preview?.omitted.length ?? 0
  const reasons = useMemo(
    () => new Map(preview?.record.omissions?.map((row) => [row.kind + '/' + row.id, row])),
    [preview],
  )
  function reveal(id: string) {
    const control = document.getElementById(id) ?? document.getElementById('question-alone')
    if (!control) return
    for (let el = control.parentElement; el; el = el.parentElement)
      if (el instanceof HTMLDetailsElement) el.open = true
    control.focus({ preventScroll: true })
    if (id === 'exact-request') control.closest('section')?.scrollIntoView({ block: 'start' })
    else control.scrollIntoView({ block: 'nearest' })
  }
  function review(id?: string) {
    if (open && id) return reveal(id)
    initial.current = id
    setOpen(true)
  }
  useLayoutEffect(() => {
    if (!open) return
    if (initial.current) reveal(initial.current)
    else body.current?.scrollTo(0, 0)
  }, [open])
  const close = () => setOpen(false)
  const status = pending
    ? 'Preparing request…'
    : problem?.includes('This destination allows')
      ? 'Over the request limit'
      : draft.question.trim()
        ? 'Request size unavailable'
        : 'Enter a question to prepare the request.'
  const limit = preview?.limit
  const known = typeof limit === 'number' && limit > 0
  const summary = preview && requestSummary(preview.record)
  const bytes = used.toLocaleString() + (known ? ' of ' + limit.toLocaleString() : '') + ' UTF-8 bytes'
  const omitted = count ? (
    <button type="button" className="request-link" onClick={() => review('first-omission')}>
      {count} omitted
    </button>
  ) : null
  const excluded = draft.excluded ?? []
  const sources = draft.projectSources ?? []
  const root = project?.document.items.find((i) => !i.parentId)
  const available = turns.slice(0, draft.retryRun ? turns.findIndex((t) => t.id === draft.id) : turns.length)
  function include(id: string, title: string, kind?: 'exchange' | 'excerpt') {
    const reason = kind && reasons.get(kind + '/' + id)
    return (
      <div key={id}>
        <label className="ws-choice">
          <input
            id={'context-' + id}
            type="checkbox"
            checked={!draft.onlyQuestion && !excluded.includes(id)}
            onChange={(e) =>
              patch({
                onlyQuestion: false,
                excluded: e.target.checked ? excluded.filter((x) => x !== id) : [...excluded, id],
              })
            }
          />
          {title} {kind && preview?.omitted.includes(id) && <small> · omitted</small>}
        </label>
        {reason && <OmissionNote row={reason} />}
      </div>
    )
  }
  return (
    <>
      <PriorQuotes
        draft={draft}
        history={history}
        turns={turns}
        preview={preview}
        review={(id) => review('context-' + id)}
      />
      <div className="request-bar">
        {preview ? (
          <div className="request-size">
            {known && <meter aria-label="Request bytes" max={limit} value={used} />}
            <span
              data-used={used}
              data-limit={known ? limit : undefined}
              title={known ? (limit - used).toLocaleString() + ' bytes remaining' : 'Capacity unknown'}
            >
              {bytes}
            </span>
            {omitted}
          </div>
        ) : draft.question.trim() ? (
          <div className="request-size" role="status">
            {status}
            {!pending && (
              <button
                type="button"
                className="request-link"
                onClick={() => document.querySelector<HTMLTextAreaElement>('.question-input')?.focus()}
              >
                Edit question
              </button>
            )}
          </div>
        ) : null}
        {previous && (
          <button className="request-link" type="button" onClick={() => review('prior-request')}>
            Previously displayed request
          </button>
        )}
        <button
          type="button"
          className="request-link request-open"
          aria-haspopup="dialog"
          onClick={() => review(!draft.question.trim() || (!preview && !pending) ? 'question-alone' : undefined)}
        >
          <FileText size={14} aria-hidden />
          <span>
            {preview || pending ? 'Review request' : 'Choose context'}
            {summary && ' · ' + summary}
          </span>
        </button>
        <Modal title="Review request" close={close} open={open}>
          <div className="request-details">
            <div
              className="request-controls"
              ref={body}
              tabIndex={0}
              role="region"
              aria-label="Request and context"
              data-focus
            >
              {open && (
                <>
                  <div className="request-destination">
                    {isSimulated(model) ? (
                      <span className="ws-badge" data-state="complete">
                        <LockKeyhole size={13} aria-hidden />
                        Simulation · No charges
                      </span>
                    ) : (
                      <span className="ws-badge" data-state="review">
                        <ArrowUpRight size={14} aria-hidden />1 launch · Charges may apply
                      </span>
                    )}
                    <span>
                      {destination(model)} · {origin}
                    </span>
                  </div>
                  <div className="request-scope">
                    <span role="status">{summary ?? status}</span>
                    {omitted}
                  </div>
                  {problem && <p role="alert">{problem}</p>}
                  {draft.retryRun && (
                    <p>Send approves a new attempt. The previous attempt may already have incurred charges.</p>
                  )}
                  {preview && count > 0 && (
                    <details
                      className="omission-list"
                      open={expanded}
                      onToggle={(e) => expand(e.currentTarget.open)}
                    >
                      <summary>Omitted material · {count}</summary>
                      <p>Earlier messages may still quote a source you removed. Review the exact text below.</p>
                      {preview.omitted.map((id, i) => {
                        const row = preview.record.omissions?.[i]
                        const excerpt = row?.kind !== 'exchange' && draft.excerpts.find((e) => e.id === id)
                        const turn = row?.kind === 'exchange' && available.find((t) => t.id === id)
                        return (
                          <div
                            key={(row?.kind ?? '') + id}
                            className="omission-entry"
                            data-reason={row?.reason}
                            data-id={id}
                          >
                            {row?.kind === 'earlierSource' ? (
                              <strong tabIndex={-1} id={i === 0 ? 'first-omission' : undefined}>
                                Earlier source · {row.title}
                              </strong>
                            ) : <button
                              type="button"
                              id={i === 0 ? 'first-omission' : undefined}
                              className="request-link"
                              onClick={() => reveal('context-' + id)}
                            >
                              {excerpt
                                ? 'Excerpt · ' + excerpt.title
                                : turn
                                  ? 'Earlier exchange · ' + turn.question.slice(0, 100)
                                  : 'Review context'}
                              {draft.onlyQuestion ? ' · Question alone' : ''}
                            </button>}
                            <OmissionNote row={row} />
                            {inspect && row?.attempt && row.reason === 'unfinishedReply' && (
                              <button type="button" className="request-link" onClick={() => inspect(row.attempt!)}>
                                Inspect attempt
                              </button>
                            )}
                            {(row?.reason === 'doesNotFit' || row?.reason === 'afterLimit') && (
                              <button
                                type="button"
                                className="request-link"
                                onClick={() => reveal('question-alone')}
                              >
                                Review included context
                              </button>
                            )}
                          </div>
                        )
                      })}
                    </details>
                  )}
                  <details className="request-context">
                    <summary>Choose context{draft.onlyQuestion ? ' · Question alone' : ''}</summary>
                    <div className="ws-disclosure">
                      <label className="ws-choice">
                        <input
                          id="question-alone"
                          type="checkbox"
                          checked={!!draft.onlyQuestion}
                          onChange={(e) => patch({ onlyQuestion: e.target.checked })}
                        />
                        Question alone
                      </label>
                      {!draft.onlyQuestion && (
                        <>
                          {root?.guidance && include(root.id, 'Project guidance · ' + root.guidance)}
                          {project?.journal.organization.notes
                            .filter(
                              (n) =>
                                n.scope === 'project' ||
                                (n.scope === 'branch' && turns.some((t) => t.id === n.turnId)),
                            )
                            .map((n) =>
                              include(
                                n.id,
                                (n.scope === 'project' ? 'Project' : 'Discussion') + ' guidance · ' + n.text,
                              ),
                            )}
                          {draft.excerpts.map((e) => include(e.id, e.title + ' ' + e.locator, 'excerpt'))}
                          {project && (
                            <details open={sources.length > 0 ? true : undefined}>
                              <summary>Select project sources</summary>
                              {project.document.items.map((i) => (
                                <label key={i.id} className="ws-choice">
                                  <input
                                    type="checkbox"
                                    checked={sources.includes(i.id)}
                                    onChange={(e) =>
                                      patch(withSource(draft, i.id, e.target.checked ? i : undefined))
                                    }
                                  />
                                  {i.kind} · {i.title}
                                  {sources.includes(i.id) && (
                                    <small>
                                      {' '}
                                      · {i.locator} · Revision {i.updated}
                                    </small>
                                  )}
                                </label>
                              ))}
                              {sources
                                .filter((id) => !project.document.items.some((i) => i.id === id))
                                .map((id) => (
                                  <button className="ws-btn" key={id} onClick={() => patch(withSource(draft, id))}>
                                    Remove missing source
                                  </button>
                                ))}
                            </details>
                          )}
                          {!!available.length && (
                            <>
                              <p>
                                History includes question and answer text only. Attach earlier sources again to
                                include them. Newer exchanges take priority. Messages may quote a removed source.
                              </p>
                              {available.map((t) => include(t.id, t.question.slice(0, 120), 'exchange'))}
                            </>
                          )}
                        </>
                      )}
                    </div>
                  </details>
                  {previous && (
                    <details>
                      <summary>Previous request · No longer approved</summary>
                      <pre id="prior-request" tabIndex={-1}>
                        {previous}
                      </pre>
                    </details>
                  )}
                </>
              )}
              {preview && (
                <section className="request-document">
                  <div>
                    <h3>Exact request</h3>
                    <span>{bytes}</span>
                  </div>
                  <pre className="rendered-request" id="exact-request" tabIndex={0}>
                    {preview.text}
                  </pre>
                  {open && (
                    <p>
                      {!known && 'Capacity unknown. '}Size includes labels, guidance and separators. This byte
                      allowance is separate from token use, billing and account limits.
                    </p>
                  )}
                </section>
              )}
            </div>
            <div className="request-actions">
              {preview && (
                <button type="button" className="ws-btn quiet" onClick={() => reveal('exact-request')}>
                  Go to exact text
                </button>
              )}
              <button
                type="button"
                className="ws-btn primary"
                onClick={() => {
                  close()
                  queueMicrotask(back)
                }}
              >
                Back to question
              </button>
            </div>
          </div>
        </Modal>
      </div>
    </>
  )
}
