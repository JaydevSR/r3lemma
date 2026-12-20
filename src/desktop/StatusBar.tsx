import { useLayoutEffect, useState } from 'react'
import { AlertCircle, Check, FilePenLine, LoaderCircle } from 'lucide-react'
import { Modal } from '../Dialogs'
import type { Location } from '../platform/desktop'
import type { Activity } from '../Simulation'
import type { ConversationMemory, ResumeTarget } from '../conversation/types'

type Props = {
  memory: ConversationMemory
  projects: Location[]
  active?: string
  activity: Activity
  locked: boolean
  saving: boolean
  failed: boolean
  open: (target: ResumeTarget) => void
}

export function StatusBar({ memory, projects, active, activity, locked, saving, failed, open }: Props) {
  const [list, setList] = useState(false)
  const [editing, setEditing] = useState(false)
  useLayoutEffect(() => {
    const update = () => setEditing(!!document.querySelector('[data-unsaved="true"]'))
    const observer = new MutationObserver(update)
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['data-unsaved'],
    })
    update()
    return () => observer.disconnect()
  }, [])
  const { latest, error } = activity
  const drafts = memory.pending()
  const parked = Array.from(memory.parked.values())
  const count = drafts.length + parked.length
  const name = (id: string) =>
    id ? projects.find((p) => p.id === id)?.title || 'Project' : 'New conversation'
  const state = failed
    ? 'Save failed'
    : saving
      ? 'Saving'
      : editing
        ? 'Unsaved changes'
        : active
          ? 'Saved locally'
          : ''
  const work = error
    ? 'Retry save'
    : activity.stopping
      ? 'Stopping'
      : latest?.state === 'Working'
        ? 'Running'
        : latest?.state
  return (
    <footer className="workspace-status">
      <span className="saved" role="status" title={state}>
        {!state && !count && !work && 'Ready'}
        {failed ? (
          <AlertCircle />
        ) : saving ? (
          <LoaderCircle className="spin" />
        ) : editing ? (
          <FilePenLine />
        ) : active ? (
          <Check />
        ) : null}
        {state && (count && state === 'Saved locally' ? 'Project saved locally' : state)}
      </span>
      <span role="status">
        {count > 0 && (
          <button
            type="button"
            className="draft-status"
            disabled={locked}
            onClick={() => setList(true)}
            title="Return to an unsaved conversation draft"
          >
            <FilePenLine /> {count === 1 ? 'Draft in this window' : count + ' drafts in this window'}
          </button>
        )}
      </span>
      {latest && (
        <span className="work-status">
          <button
            type="button"
            disabled={locked}
            onClick={() => open({ project: latest.projectId, run: latest.id })}
            title={name(latest.projectId) + ' · ' + (error || work) + ' · Open run history'}
          >
            {latest.state === 'Working' && !error && <LoaderCircle className="spin" />}
            <strong>{work}</strong>
            <span>{name(latest.projectId)}</span>
          </button>
        </span>
      )}
      {list && (
        <Modal title="Drafts in this window" close={() => setList(false)}>
          <div className="dialog-stack">
            <p>These drafts will be lost if you close the window. Open one to edit or save it.</p>
            <div className="ws-find-list">
              {drafts.map(([key, draft]) => {
                const [project, thread] = key.split('/')
                return (
                  <button
                    key={key}
                    className="ws-row"
                    disabled={locked}
                    onClick={() => {
                      setList(false)
                      open({ project, thread })
                    }}
                  >
                    <span>
                      <strong>{name(project)}</strong>
                      <small>{draft.question || draft.excerpts[0]?.title || 'Selected sources'}</small>
                    </span>
                  </button>
                )
              })}
              {parked.map((entry) => {
                const [project, thread] = entry.key.split('/')
                return (
                  <button
                    key={entry.id}
                    className="ws-row"
                    disabled={locked}
                    onClick={() => {
                      setList(false)
                      open({ project, thread, parked: entry.id })
                    }}
                  >
                    <span>
                      <strong>{entry.name}</strong>
                      <small>
                        Parked · {name(project)} · {entry.discussion} · {entry.id.slice(0, 8)}
                      </small>
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        </Modal>
      )}
    </footer>
  )
}
