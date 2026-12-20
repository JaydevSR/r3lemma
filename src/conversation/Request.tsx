import { useEffect, useMemo, useRef, useState } from 'react'
import { desktop, type Project } from '../platform/desktop'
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
  const details = useRef<HTMLDetailsElement>(null)
  const list = useRef<HTMLDetailsElement>(null)
  const [expanded, expand] = useState(false)
  const used = useMemo(() => (preview ? new TextEncoder().encode(preview.text).length : 0), [preview])
  const count = preview?.omitted.length ?? 0
  const reasons = useMemo(
    () => new Map(preview?.record.omissions?.map((row) => [row.kind + '/' + row.id, row])),
    [preview],
  )
  function focus(id: string) {
    if (details.current) details.current.open = true
    const control = document.getElementById(id) ?? document.getElementById('question-alone')
    if (control) {
      for (let el = control.parentElement; el; el = el.parentElement)
        if (el instanceof HTMLDetailsElement) el.open = true
      control.focus()
      control.scrollIntoView({ block: 'nearest' })
    }
  }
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
      {preview ? (
        <div className="request-size">
          <meter aria-label="Request bytes" max={preview.limit} value={used} />
          <span data-used={used} data-limit={preview.limit}>
            {used.toLocaleString()} of {preview.limit.toLocaleString()} UTF-8 bytes ·{' '}
            {(preview.limit - used).toLocaleString()} remaining
          </span>
          {count > 0 && (
            <button
              className="ins-text"
              onClick={() => {
                if (details.current) details.current.open = true
                if (list.current) {
                  list.current.open = true
                  list.current.querySelector('button')?.focus()
                }
              }}
            >
              {count} omitted
            </button>
          )}
        </div>
      ) : draft.question.trim() ? (
        <div className="request-size" role="status">
          {pending
            ? 'Calculating request size…'
            : problem?.includes('This destination allows')
              ? 'Over the request limit'
              : 'Request size unavailable'}
          {!pending && (
            <>
              <button
                className="ins-text"
                onClick={() => document.querySelector<HTMLTextAreaElement>('.question-input')?.focus()}
              >
                Edit question
              </button>
              <button className="ins-text" onClick={() => focus('question-alone')}>
                Review context
              </button>
            </>
          )}
        </div>
      ) : null}
      <details ref={details} className="request-details" open={previous ? true : undefined}>
        <summary>
          {pending
            ? 'Preparing request…'
            : preview
              ? 'Review request · ' + requestSummary(preview.record)
              : 'Choose context'}
        </summary>
        <div className="request-controls">
          {preview && (
            <small>
              Request size includes labels, guidance and separators. This byte allowance is separate from
              token use, billing and account limits.
            </small>
          )}
          {preview && count > 0 && (
            <details
              ref={list}
              className="omission-list"
              open={expanded}
              onToggle={(e) => expand(e.currentTarget.open)}
            >
              <summary>Omitted material · {count}</summary>
              <p>Earlier messages may still quote a source you removed. Review the exact text below.</p>
              {preview.omitted.map((id, i) => {
                const row = preview.record.omissions?.[i]
                const excerpt = row?.kind !== 'exchange' && draft.excerpts.find((e) => e.id === id)
                const turn = row?.kind !== 'excerpt' && available.find((t) => t.id === id)
                return (
                  <div
                    key={(row?.kind ?? '') + id}
                    className="omission-entry"
                    data-reason={row?.reason}
                    data-id={id}
                  >
                    <button type="button" className="ins-text" onClick={() => focus('context-' + id)}>
                      {excerpt
                        ? 'Excerpt · ' + excerpt.title
                        : turn
                          ? 'Earlier exchange · ' + turn.question.slice(0, 100)
                          : 'Review context'}
                      {draft.onlyQuestion ? ' · Question alone' : ''}
                    </button>
                    <OmissionNote row={row} />
                    {inspect && row?.attempt && row.reason === 'unfinishedReply' && (
                      <button type="button" className="ins-text" onClick={() => inspect(row.attempt!)}>
                        Inspect attempt
                      </button>
                    )}
                    {(row?.reason === 'doesNotFit' || row?.reason === 'afterLimit') && (
                      <button type="button" className="ins-text" onClick={() => focus('question-alone')}>
                        Review included context
                      </button>
                    )}
                  </div>
                )
              })}
            </details>
          )}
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
                    n.scope === 'project' || (n.scope === 'branch' && turns.some((t) => t.id === n.turnId)),
                )
                .map((n) =>
                  include(n.id, (n.scope === 'project' ? 'Project' : 'Discussion') + ' guidance · ' + n.text),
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
                        onChange={(e) => patch(withSource(draft, i.id, e.target.checked ? i : undefined))}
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
                    Only complete exchanges that fit are sent, newest first. Prior messages may still quote a
                    removed source.
                  </p>
                  {available.map((t) => include(t.id, t.question.slice(0, 120), 'exchange'))}
                </>
              )}
            </>
          )}
          {previous && (
            <details open>
              <summary>Previously displayed request</summary>
              <pre>{previous}</pre>
            </details>
          )}
          {preview && (
            <>
              <strong>
                Exact request · {used.toLocaleString()} of {preview.limit.toLocaleString()} bytes
              </strong>
              <pre className="rendered-request" tabIndex={0}>
                {preview.text}
              </pre>
            </>
          )}
        </div>
      </details>
    </>
  )
}
