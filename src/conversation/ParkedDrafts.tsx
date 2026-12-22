import { RichText } from '../RichText'
import { Monitor, PanelsTopLeft } from 'lucide-react'
import { useState } from 'react'
import { Modal } from '../Dialogs'
import { uid } from '../model'
import { blank, hasDraft, type Draft, type Parked, type Session } from './types'
import type { Project } from '../platform/desktop'
import { PrivateDrafts } from './PrivateDrafts'
import type { useDeviceDrafts } from './deviceDrafts'
import { releasePassages } from './pdfPassages'

export function ParkedDrafts({
  session,
  owner,
  discussion,
  project,
  draft,
  focus,
  replace,
  close,
  device,
  record,
  destination,
}: {
  session: Session
  owner: string
  discussion: string
  project: string
  draft: Draft
  focus?: string
  replace: (d: Draft, fromDevice?: boolean) => void
  close: () => void
  device: ReturnType<typeof useDeviceDrafts>
  record?: Project
  destination: string
}) {
  const entries = session.memory.parked
  const rows = [...entries.values()].filter((row) => row.key === owner)
  const [query, filter] = useState('')
  const shown = rows.filter(({ name, draft }) =>
    (name + ' ' + draft.question).toLowerCase().includes(query.trim().toLowerCase()),
  )
  function preview({ name, draft }: Parked) {
    const text = draft.question.trim().slice(0, 120)
    if (text && text !== name) return text
    const count = draft.excerpts.length + (draft.projectSources?.length ?? 0)
    return count ? count + (count === 1 ? ' source' : ' sources') : 'Question only'
  }
  const [picked, select] = useState(rows.find((row) => row.id === focus))
  const [name, edit] = useState('')
  const [rename, change] = useState(picked?.name ?? '')
  const [discard, confirm] = useState(false)
  const [privateView, manage] = useState(!rows.length && !hasDraft(draft))
  const [busy, lock] = useState(false)
  const occupied = hasDraft(draft)
  const proposed = (draft.question.trim() || draft.excerpts[0]?.title || 'Selected sources').slice(0, 48)
  function park() {
    const id = uid()
    entries.set(id, { id, key: owner, name: name.trim() || proposed, discussion, draft })
  }
  function choose(entry?: Parked) {
    select(entry)
    change(entry?.name ?? '')
    confirm(false)
  }
  function restore(entry: Parked) {
    if (occupied) park()
    entries.delete(entry.id)
    // Keep the content and explicit context choices only. A new draft ID forces
    // a fresh preview and prevents replay of a retry or earlier approval.
    replace({ ...entry.draft, id: uid(), retryRun: undefined })
  }
  return (
    <Modal title="Alternate drafts" close={busy ? undefined : close}>
      <div className="dialog-stack draft-space" data-unsubmitted={!!(picked && rename !== picked.name)}>
        <div className="draft-scope">
          <span className="ws-badge" data-state={privateView ? 'active' : undefined}>
            {privateView ? <Monitor size={14} aria-hidden /> : <PanelsTopLeft size={14} aria-hidden />}
            {privateView ? 'Private · This computer' : 'This window'}
          </span>
          <strong>{project}</strong>
          <small>
            {discussion.endsWith(' · ' + project) ? discussion.slice(0, -project.length - 3) : discussion}
          </small>
        </div>
        {privateView ? (
          <>
            <PrivateDrafts
              project={record}
              session={session}
              device={device}
              selection={picked}
              occupied={occupied}
              draft={draft}
              destination={destination}
              busy={lock}
              close={close}
              kept={() => choose()}
              restore={(next) => {
                if (!next.fork && occupied) park()
                replace(next, true)
              }}
            />
            <button className="ws-btn" disabled={busy} onClick={() => manage(false)}>
              Back to window drafts
            </button>
          </>
        ) : (
          <>
            <small>
              Parked drafts stay in this window until you close it or choose to save one on this device. Nothing
              here is queued.
            </small>
            {!picked && (
              <button
                className="ws-btn quiet compact"
                onClick={() => {
                  device.reload()
                  manage(true)
                }}
              >
                Saved on this device ({device.index?.here.length ?? 0})
              </button>
            )}
            {occupied && (
              <>
                <label className="ws-field">
                  Name for current draft
                  <input
                    data-focus={!picked || undefined}
                    maxLength={60}
                    placeholder={proposed}
                    value={name}
                    onChange={(e) => edit(e.target.value)}
                  />
                </label>
                {!picked && (
                  <button
                    className="ws-btn"
                    onClick={() => {
                      park()
                      replace({ ...blank(), fork: draft.fork })
                    }}
                  >
                    Park current draft
                  </button>
                )}
              </>
            )}
            {!picked && rows.length > 3 && (
              <input
                className="ws-input"
                type="search"
                aria-label="Filter parked drafts"
                placeholder="Find a draft by name or question"
                value={query}
                onChange={(e) => filter(e.target.value)}
              />
            )}
            {!picked && (
              <div className="ws-find-list draft-list">
                {shown.map((entry) => (
                  <button key={entry.id} onClick={() => choose(entry)}>
                    <strong>{entry.name}</strong>
                    <small>
                      {preview(entry)}
                      {rows.filter((r) => r.name === entry.name).length > 1 && ' · ' + entry.id.slice(0, 8)}
                    </small>
                  </button>
                ))}
                {!shown.length && (
                  <p role="status">
                    {rows.length ? 'No matching drafts.' : 'No drafts parked in this discussion.'}
                  </p>
                )}
              </div>
            )}
            {picked && (
              <>
                <div className="ws-quote" tabIndex={0}>
                  <RichText>{picked.draft.question || 'No question yet'}</RichText>
                </div>
                <small>
                  Parked · {picked.name} · {picked.draft.onlyQuestion ? 'Question alone' : 'Selected context'}
                </small>
                {picked.draft.excerpts.map((e) => (
                  <small key={e.id}>
                    {e.title} · {e.locator}
                  </small>
                ))}
                <label className="ws-field">
                  Parked draft name
                  <input data-focus maxLength={60} value={rename} onChange={(e) => change(e.target.value)} />
                </label>
                <div className="ws-actions">
                  <button className="ws-btn" onClick={() => choose()}>
                    Back to drafts
                  </button>
                  <button className="ws-btn" disabled={rename.trim() !== picked.name} onClick={() => manage(true)}>
                    Keep on this device
                  </button>
                  <button
                    className="ws-btn"
                    disabled={!rename.trim() || rename.trim() === picked.name}
                    onClick={() => {
                      entries.set(picked.id, { ...picked, name: rename.trim() })
                      session.draftsChanged()
                      choose()
                    }}
                  >
                    Rename parked draft
                  </button>
                  <button
                    className="ws-btn danger"
                    onClick={() => {
                      if (!discard) {
                        confirm(true)
                        return
                      }
                      releasePassages(picked.draft.pdfs)
                      entries.delete(picked.id)
                      session.draftsChanged()
                      choose()
                    }}
                  >
                    {discard ? 'Confirm discard' : 'Discard draft'}
                  </button>
                </div>
                {discard && (
                  <p role="alert">
                    Discard “{picked.name}” from this window? This cannot be undone.{' '}
                    <button className="ws-btn quiet compact" onClick={() => confirm(false)}>
                      Keep draft
                    </button>
                  </p>
                )}
                <small>
                  {occupied ? 'Restoring will park the current draft first. ' : ''}Review the current model,
                  selected sources and file access before sending.
                </small>
                <div className="ws-actions">
                  <button className="ws-btn" onClick={close}>
                    Cancel
                  </button>
                  <button
                    className="ws-btn primary"
                    disabled={discard || rename.trim() !== picked.name}
                    onClick={() => restore(picked)}
                  >
                    {occupied ? 'Park current and restore' : 'Restore draft'}
                  </button>
                </div>
              </>
            )}
          </>
        )}
      </div>
    </Modal>
  )
}
