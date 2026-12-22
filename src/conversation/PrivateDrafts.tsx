import { RichText } from '../RichText'
import { useState, useRef } from 'react'
import { desktop, type Project } from '../platform/desktop'
import type { DeviceDraft, Draft, Parked, Session } from './types'
import { fromDevice, toDevice, type useDeviceDrafts } from './deviceDrafts'
import { releasePassages } from './pdfPassages'

type Props = {
  device: ReturnType<typeof useDeviceDrafts>
  session: Session
  project?: Project
  selection?: Parked
  draft: Draft
  destination: string
  occupied: boolean
  close: () => void
  kept: () => void
  restore: (draft: Draft) => void
  busy: (value: boolean) => void
}

function Contents({ data, project }: { data: DeviceDraft; project?: Project }) {
  return (
    <>
      <strong>{data.name}</strong>
      <div className="ws-quote" tabIndex={0}>
        <RichText>{data.question || 'No question yet'}</RichText>
      </div>
      {data.fork && (
        <>
          <small>New branch · Parent passage and its position</small>
          <div className="ws-quote">
            {data.fork.anchor?.before}
            <mark>{data.fork.quote}</mark>
            {data.fork.anchor?.after}
          </div>
          {data.fork.alternative && (
            <div className="ws-quote">
              <RichText>{data.fork.alternative}</RichText>
            </div>
          )}
        </>
      )}
      {data.excerpts.map((e) => (
        <section key={e.id}>
          <strong>
            {e.title} · {e.locator}
          </strong>
          <small>
            {(data.onlyQuestion || data.excluded.includes(e.id)) && ' · Local only'}
            {data.needsFiles.includes(e.id) && ' · Reselect file or confirm a manual copy'}
          </small>
          <div className="ws-quote" tabIndex={0}>
            <RichText>{e.text}</RichText>
          </div>
        </section>
      ))}
      {data.projectSources.map((id) => {
        const item = project?.document.items.find((i) => i.id === id)
        return (
          <small key={id}>
            Source link · {item?.title ?? 'Missing source'} · {data.sourceRevisions[id] ?? 'Unknown revision'}
            {(!item || item.updated !== data.sourceRevisions[id]) && ' · Review changes'}
          </small>
        )
      })}
      <small>
        {data.onlyQuestion ? 'Question alone' : 'Selected context'} · {data.excluded.length} exclusions. Source
        links keep identifiers and revisions. Quote excerpts keep the selected text only.
      </small>
    </>
  )
}

export function PrivateDrafts({
  device,
  session,
  project,
  selection,
  draft,
  occupied,
  destination,
  close,
  kept,
  restore,
  busy,
}: Props) {
  const { index, owner, error, reload } = device
  const [review, inspect] = useState<DeviceDraft>()
  const [remove, confirm] = useState<{ ids: string[]; scope: string }>()
  const [status, inform] = useState('')
  const [problem, warn] = useState('')
  const [working, setWorking] = useState(false)
  const running = useRef(false)
  const saving = selection && toDevice(selection, owner, project)
  const active = saving || review
  async function perform(message: string, operation: () => Promise<void>) {
    if (running.current) return
    running.current = true
    setWorking(true)
    busy(true)
    session.lock(true)
    inform(message)
    warn('')
    try {
      await operation()
    } catch (e) {
      inform('')
      warn(
        (saving ? 'Save failed. Your window draft is unchanged. ' : 'Could not complete the action. ') + String(e),
      )
    } finally {
      session.lock(false)
      busy(false)
      setWorking(false)
      running.current = false
    }
  }
  function keep(data: DeviceDraft) {
    void perform('Saving to this device…', async () => {
      await desktop.keepDraft(data)
      releasePassages(session.memory.parked.get(data.id)?.draft.pdfs)
      session.memory.parked.delete(data.id)
      session.draftsChanged()
      reload()
      inform('Saved on this device.')
      kept()
    })
  }
  function read(id: string, opened?: DeviceDraft) {
    void perform('Checking saved draft…', async () => {
      const saved = await desktop.readDraft(owner, id)
      inform('')
      if (!opened) {
        inspect(saved)
        return
      }
      if (JSON.stringify(saved) !== JSON.stringify(opened)) throw Error('The saved copy changed. Open it again.')
      restore(fromDevice(saved))
    })
  }
  return (
    <div className="dialog-stack device-drafts">
      <h3>{saving ? 'Review private copy' : 'Saved on this device'}</h3>
      {!active && !index && !error && <span role="status">Loading saved drafts…</span>}
      {(status || working) && <small role="status">{status}</small>}
      {problem && <p role="alert">{problem}</p>}
      {error && (
        <p role="alert">
          {error}{' '}
          <button className="ws-btn compact" onClick={reload}>
            Refresh saved drafts
          </button>
        </p>
      )}
      {remove ? (
        <div className="dialog-stack">
          <p>
            Delete {remove.scope}? This cannot be undone. Drafts open in this window and saved conversations stay
            available.
          </p>
          <div className="ws-actions">
            <button
              className="ws-btn"
              disabled={working}
              onClick={() => {
                confirm(undefined)
                warn('')
              }}
            >
              Cancel deletion
            </button>
            <button
              className="ws-btn danger"
              disabled={working}
              onClick={() =>
                void perform('Deleting…', async () => {
                  await desktop.deleteDrafts(remove.ids)
                  confirm(undefined)
                  inspect(undefined)
                  reload()
                  inform('Deleted from this device.')
                })
              }
            >
              Confirm deletion
            </button>
          </div>
        </div>
      ) : active ? (
        <>
          <Contents data={active} project={project} />
          {saving ? (
            <p>
              Move this window draft to the private r3lemma registry for this computer account until you delete it
              here. Text is stored unencrypted. System backups may keep copies. Project backups, search, exports and
              model history exclude it. File access, the model and approvals expire with the window.
            </p>
          ) : (
            <>
              <p>
                Restore an unsent copy. The saved version stays here until deleted. Review sources, file access and
                the current destination before sending.
              </p>
              <small>Current destination · {destination || 'Choose a model after restoring'}</small>
              {active.fork ? (
                <small>Opens a new branch. Any current draft stays in its own discussion.</small>
              ) : (
                occupied && <small>The current draft will be parked first.</small>
              )}
            </>
          )}
          <div className="ws-actions">
            <button className="ws-btn" disabled={working} onClick={close}>
              Cancel
            </button>
            {!saving && (
              <button
                className="ws-btn"
                disabled={working}
                onClick={() => {
                  inspect(undefined)
                  warn('')
                }}
              >
                Back to saved drafts
              </button>
            )}
            {saving ? (
              <button className="ws-btn primary" disabled={working} onClick={() => keep(saving)}>
                Save on this device
              </button>
            ) : (
              <button
                className="ws-btn primary"
                disabled={working || (!!draft.fork && !active.fork)}
                onClick={() => read(active.id, active)}
              >
                {active.fork ? 'Restore as new branch' : occupied ? 'Park current and restore' : 'Restore draft'}
              </button>
            )}
          </div>
          {!!draft.fork && !active.fork && <small>Open the parent discussion to restore this draft.</small>}
        </>
      ) : (
        index && (
          <>
            {!index.here.length && <small>No saved drafts for this discussion.</small>}
            {index.here.map((item) => (
              <div key={item.id} className="saved-draft">
                <button className="ws-option" disabled={working} onClick={() => read(item.id)}>
                  {item.name} · {new Date(item.savedAt).toLocaleString()}
                </button>
                <button
                  className="ws-btn compact danger"
                  disabled={working}
                  aria-label={'Delete saved draft ' + item.name}
                  onClick={() =>
                    confirm({ ids: [item.id], scope: 'saved draft “' + item.name + '” in this discussion' })
                  }
                >
                  Delete
                </button>
              </div>
            ))}
            {!!index.ids.length && (
              <button
                className="ws-btn compact danger"
                disabled={working}
                onClick={() =>
                  confirm({
                    ids: index.ids,
                    scope: 'all ' + index.ids.length + ' saved drafts across every project on this device',
                  })
                }
              >
                Clear all saved drafts on this device ({index.ids.length})
              </button>
            )}
          </>
        )
      )}
    </div>
  )
}
