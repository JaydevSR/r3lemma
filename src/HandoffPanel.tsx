import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { FileDown, FileText, Monitor, ShieldAlert } from 'lucide-react'
import type { Item, Project } from './model'
import type { Concern } from './impact'
import { desktop } from './platform/desktop'
import { selection, selectedSections, type Handoff } from './handoff'
import { usePresentation } from './desktop/Presentation'
import { displayTime } from './displayTime'
import './handoff.css'

type Selection = { source: string; excerpts: Map<number, string> }
type Task = 'preview' | 'save'

export function HandoffPanel({
  item,
  project,
  list,
  revision,
  pending,
}: {
  item: Item
  project: Project
  list: Concern[]
  revision: number
  pending: boolean
}) {
  const [version, select] = useState('')
  const present = usePresentation()
  const [draft, set] = useState<Selection>()
  const [message, tell] = useState('')
  const [error, fail] = useState('')
  const [preview, show] = useState<{ key: string; source: string; html: string }>()
  const [busy, wait] = useState<Task>()
  const operation = useRef<object | undefined>(undefined)
  const previewButton = useRef<HTMLButtonElement>(null)
  const saveButton = useRef<HTMLButtonElement>(null)
  const sheet = useRef<HTMLDivElement>(null)
  const data = useMemo(() => selection(item, project, list, version), [item, project, list, version])
  // A file recheck can change the set or order of excerpts without a new
  // document revision. Never transfer an ordinal to a different source.
  const source = useMemo(
    () => JSON.stringify([project.id, item.id, revision, version, data]),
    [project.id, item.id, revision, version, data],
  )
  const chosen = draft?.source === source ? draft.excerpts : new Map<number, string>()
  const record: Handoff = {
    id: project.id,
    revision,
    finding: item.id,
    title: item.title,
    sections: selectedSections(data, chosen),
  }
  const key = JSON.stringify(record)
  const current = !pending && preview?.key === key && preview.source === source ? preview.html : undefined
  const included = [...chosen.values()].filter((text) => text.trim()).length
  const omitted = data.optional.length - included
  const concerns = data.parts.find(([name]) => name === 'Current concerns')?.[1]
  function invalidate() {
    if (preview || operation.current) tell('Selection changed. Prepare another preview.')
    else tell('')
    fail('')
    operation.current = undefined
    show(undefined)
    wait(undefined)
  }
  useLayoutEffect(() => {
    if ((preview && !current) || busy) invalidate()
    if (draft && draft.source !== source) set(undefined)
    return () => {
      operation.current = undefined
    }
  }, [source, pending])
  useLayoutEffect(() => {
    if (current && sheet.current) {
      sheet.current.focus({ preventScroll: true })
      sheet.current.scrollIntoView({ block: 'start' })
    }
  }, [current])
  async function render(task: Task) {
    if (operation.current || pending || (task === 'save' && !current)) return
    const token = {}
    operation.current = token
    const active = () => operation.current === token
    wait(task)
    tell('')
    fail('')
    let restore = false
    try {
      if (task === 'save') {
        const path = await desktop.chooseHandoff()
        if (!active()) return
        restore = true
        if (!path) return
        await desktop.handoff(record, path, current)
        if (active()) tell('Saved offline review.')
      } else {
        show(undefined)
        const html = await desktop.handoff(record)
        if (active()) show({ key, source, html })
      }
    } catch (reason) {
      if (!active()) return
      show(undefined)
      fail(String(reason))
      restore = true
    } finally {
      if (active()) {
        operation.current = undefined
        wait(undefined)
        if (restore)
          requestAnimationFrame(() => {
            if (document.activeElement === document.body) (saveButton.current ?? previewButton.current)?.focus()
          })
      }
    }
  }
  function change(index: number, value?: string) {
    invalidate()
    const excerpts = new Map(chosen)
    if (value === undefined) excerpts.delete(index)
    else excerpts.set(index, value)
    set({ source, excerpts })
  }
  return (
    <details className="review-box handoff-panel" data-busy={busy === 'save'}>
      <summary>Export offline review</summary>
      <fieldset className="review-stack" disabled={busy === 'save' || pending}>
        <label className="ws-field">
          Finding revision
          <select
            className="ws-input"
            aria-label="Finding revision"
            value={version}
            onChange={(e) => {
              invalidate()
              select(e.target.value)
              set(undefined)
            }}
          >
            <option value="">Current · {displayTime(item.updated)}</option>
            {item.history
              .filter((e) => e.assessment)
              .map((e) => (
                <option key={e.id} value={e.id}>
                  Before {displayTime(e.created)}
                </option>
              ))}
          </select>
          <small>Changing revision clears your excerpt choices.</small>
        </label>
        <div className="review-note">
          <strong>Always included</strong>
          <p>Title · {data.parts.map(([name]) => name).join(' · ')}</p>
          <small className={concerns?.includes('unresolved') ? 'review-caution' : undefined}>{concerns}</small>
          {version && <small>Concerns describe today’s review of this finding.</small>}
        </div>
        {!!data.optional.length && (
          <div className="handoff-choices">
            <strong>Optional excerpts</strong>
            <small>Choose what the reader may see. Edits here affect this document only.</small>
            {data.optional.map(([heading, text], i) => (
              <div key={i}>
                <label className="handoff-choice ws-choice">
                  <input
                    type="checkbox"
                    checked={chosen.has(i)}
                    onChange={(e) => change(i, e.target.checked ? text : undefined)}
                  />
                  <span>
                    {heading} · {i + 1}
                    {!chosen.has(i) && (
                      <small>
                        {text.length > 140 ? text.slice(0, 140).replace(/[\uD800-\uDBFF]$/, '') + '…' : text}
                      </small>
                    )}
                  </span>
                </label>
                {chosen.has(i) && (
                  <>
                    <textarea
                      rows={3}
                      className="ws-input"
                      aria-label={'Excerpt ' + (i + 1)}
                      value={chosen.get(i)}
                      onChange={(e) => change(i, e.target.value)}
                    />
                    {!chosen.get(i)?.trim() && <small className="review-caution">Empty excerpt · withheld</small>}
                  </>
                )}
              </div>
            ))}
          </div>
        )}
        <div className="handoff-tally" role="status">
          <strong>
            {included} included · {omitted} withheld
          </strong>
          <small>Optional excerpts only. Files and workspace history stay out of the document.</small>
        </div>
        <button
          ref={previewButton}
          data-preview
          className="ws-btn"
          type="button"
          disabled={!!busy}
          onClick={(event) => {
            if (event.detail <= 1) void render('preview')
          }}
        >
          <FileText /> {busy === 'preview' ? 'Preparing preview…' : 'Preview HTML'}
        </button>
        {current && (
          <div
            className="handoff-preview review-stack"
            ref={sheet}
            tabIndex={-1}
            role="region"
            aria-label="Review before sharing"
          >
            <div className="handoff-warning">
              <ShieldAlert aria-hidden size={16} />
              <div>
                <strong>Check for private details</strong>
                <small>
                  Only this document will appear in the app. Other windows and system notifications can still appear
                  on a shared screen.
                </small>
              </div>
            </div>
            <iframe title="Offline review preview" sandbox="" referrerPolicy="no-referrer" srcDoc={current} />
            <div className="review-actions">
              <button
                type="button"
                className="ws-btn"
                onClick={(event) => {
                  if (!operation.current && event.detail <= 1)
                    present({
                      html: current,
                      record,
                      trigger: event.currentTarget,
                      invalidate: () => {
                        show(undefined)
                        tell('')
                        fail('Could not verify this revision. Reopen the project and prepare a fresh preview.')
                      },
                    })
                }}
              >
                <Monitor /> Present
              </button>
              <button
                type="button"
                ref={saveButton}
                className="ws-btn primary"
                onClick={(event) => {
                  if (event.detail <= 1) void render('save')
                }}
              >
                <FileDown /> {busy === 'save' ? 'Saving…' : 'Save HTML…'}
              </button>
            </div>
          </div>
        )}
        {message && (
          <p className={current ? 'review-receipt' : undefined} role="status">
            {message}
          </p>
        )}
        {error && <p role="alert">{error}</p>}
      </fieldset>
    </details>
  )
}
