import { RichText } from '../RichText'
import { useLayoutEffect, useState, type ReactNode } from 'react'
import { AlertCircle, Check, FilePenLine, LoaderCircle, Square } from 'lucide-react'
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
  receipt?: ReactNode
  updateNotice?: ReactNode
  failed: boolean
  open: (target: ResumeTarget) => void
}

export function StatusBar({
  memory, projects, active, activity, locked, saving, failed, open, receipt, updateNotice,
}: Props) {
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
  const name = (id: string) => (id ? projects.find((p) => p.id === id)?.title || 'Project' : 'New conversation')
  function projectName(id: string) {
    const title = name(id)
    return projects.some((p) => p.id !== id && p.title === title)
      ? title + ' · ' + projects.find((p) => p.id === id)?.folder
      : title
  }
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
    ? activity.stopping
      ? 'Retry stop'
      : 'Retry save'
    : activity.stopping
      ? 'Stopping'
      : latest?.state === 'Working'
        ? activity.settling
          ? 'Saving reply'
          : activity.received
            ? 'Reply received'
            : 'Running'
        : latest?.state
  // Project titles may be generated from the first question. Do not copy
  // those, paths, provider errors or partial replies into a background notice.
  const owner = latest?.projectId === active ? 'This project' : 'Other project'
  return (
    <footer className="workspace-status" aria-label="Workspace status">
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
      {receipt}
      {updateNotice}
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
      {active && (
        <div className="project-title" title={projects.find((p) => p.id === active)?.folder}>
          <span>
            <RichText compact>{name(active)}</RichText>
          </span>
        </div>
      )}
      {latest && (
        <span className="work-status">
          <button
            type="button"
            disabled={locked}
            onClick={() => open({ project: latest.projectId, run: latest.id })}
            title={owner + ' · ' + work + ' · Open run history'}
          >
            {latest.state === 'Working' && !error && <LoaderCircle className="spin" />}
            <strong>{work}</strong>
            <span>
              {owner} · {latest.id.slice(0, 6)}
            </span>
          </button>
          {latest.state === 'Working' && !activity.settling && (!error || activity.stopping) && (
            <button
              type="button"
              className="work-stop"
              aria-label={error ? 'Retry stop on active run' : 'Stop active run'}
              title={'Stop run · ' + owner}
              disabled={activity.stopping && !error}
              onKeyDown={(e) => {
                if (e.repeat) e.preventDefault()
              }}
              onClick={(e) => {
                if (e.detail <= 1) void activity.stop(latest)
              }}
            >
              <Square aria-hidden fill="currentColor" />
              {error ? 'Retry stop' : 'Stop'}
            </button>
          )}
        </span>
      )}
      {list && (
        <Modal title="Drafts in this window" close={() => setList(false)}>
          <div className="dialog-stack window-drafts">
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
                      <strong>{projectName(project)}</strong>
                      <small>Unsent · {memory.discussionLabels.get(key) ?? 'New question'}</small>
                      <span>
                        <RichText compact>
                          {draft.question.slice(0, 140) || draft.excerpts[0]?.title || 'Selected sources'}
                        </RichText>
                      </span>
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
                        Parked · {projectName(project)} · {entry.discussion}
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
