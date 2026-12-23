import { RichText } from '../RichText'
import { useEffect, useState } from 'react'
import { FolderClosed, FolderOpen, Pin, Ellipsis } from 'lucide-react'
import type { Location } from '../platform/desktop'
import { Modal } from '../Dialogs'
import { deviceSetting, record } from './device'
import { projectKeys } from './focus'
import { reopen, useDisplay } from './layout'
import { lists as checklists } from './reviewSteps'
import { forgetInbox } from './inboxState'

type LocalProject = { label: string; pinned: boolean; archived: boolean; opened: number }
const empty: LocalProject = { label: '', pinned: false, archived: false, opened: 0 }
const organization = deviceSetting<Record<string, LocalProject>>('projects', {}, (raw) =>
  Object.fromEntries(
    Object.entries(record(raw)).map(([id, input]) => {
      const row = record(input)
      return [
        id,
        {
          label: typeof row.label === 'string' ? row.label.trim().slice(0, 48) : '',
          pinned: row.pinned === true,
          archived: row.archived === true,
          opened: typeof row.opened === 'number' && Number.isSafeInteger(row.opened) ? row.opened : 0,
        },
      ]
    }),
  ),
)
export function forgetProject(id: string) {
  const labels = { ...organization.current() }
  const positions = { ...reopen.current() }
  delete labels[id]
  delete positions[id]
  return [
    organization.save(labels),
    reopen.save(positions),
    checklists.save(checklists.current().filter((list) => list.project !== id)),
    forgetInbox(id),
  ].find(Boolean)
}

const scopes = ['All active', 'Pinned', 'Recent', 'Archived'] as const
type Scope = (typeof scopes)[number]
type Change = { id: string; fields: Partial<LocalProject>; restore?: Scope }
export function ProjectList({
  projects,
  active,
  working,
  open,
  remove,
  locked,
}: {
  projects: Location[]
  active?: string
  working?: { id: string; run: string }
  open: (project: Location) => void
  remove: (project: Location) => void
  locked: boolean
}) {
  const metadata = organization.useValue()
  const display = useDisplay()
  const [scope, filter] = useState<Scope>('All active')
  const [editing, edit] = useState<Location>()
  const [label, rename] = useState('')
  const [undo, remember] = useState<Change>()
  const [failed, retry] = useState<Change>()
  const rows = projects.map((p) => ({ p, info: metadata[p.id] ?? empty }))
  const activeRows = rows.filter(({ info }) => !info.archived)
  const lists = {
    'All active': activeRows,
    Pinned: activeRows.filter(({ info }) => info.pinned),
    Recent: activeRows.filter(({ info }) => info.opened > 0).sort((a, b) => b.info.opened - a.info.opened),
    Archived: rows.filter(({ info }) => info.archived),
  }
  function apply(change: Change) {
    const { id, fields, restore } = change
    const current = organization.current()
    const before = current[id] ?? empty
    if (organization.save({ ...current, [id]: { ...before, ...fields } })) {
      retry(change)
      return
    }
    retry(undefined)
    if (fields.opened !== undefined) return
    if (restore) filter(restore)
    remember(
      restore
        ? undefined
        : {
            id,
            fields: { label: before.label, pinned: before.pinned, archived: before.archived },
            restore: scope,
          },
    )
    edit(undefined)
  }
  useEffect(() => {
    if (active) apply({ id: active, fields: { opened: Date.now() } })
  }, [active])
  const problem = failed && (
    <div role="alert" className="project-feedback">
      Could not save on this device.{' '}
      <button className="ws-inline" onClick={() => apply(failed)}>
        Retry organization
      </button>
    </div>
  )
  const selected = editing && (metadata[editing.id] ?? empty)
  return (
    <>
      <div className="side-label project-filter">
        Projects
        <select aria-label="Project list" value={scope} onChange={(e) => filter(e.target.value as Scope)}>
          {scopes.map((name) => (
            <option key={name} value={name}>
              {name} · {lists[name].length}
            </option>
          ))}
        </select>
      </div>
      {!editing && problem}
      {undo && (
        <div className="project-feedback" role="status">
          List updated.{' '}
          <button className="ws-inline" onClick={() => apply(undo)}>
            Undo organization
          </button>
        </div>
      )}
      <div className="project-list" onKeyDown={projectKeys} data-compact={display.compact}>
        {lists[scope].map(({ p, info }) => {
          const current = active === p.id
          const Icon = info.pinned ? Pin : current ? FolderOpen : FolderClosed
          const title = info.label || p.title
          const duplicate = rows.some(
            (other) =>
              other.p.id !== p.id && (other.p.title === p.title || (other.info.label || other.p.title) === title),
          )
          const showFolder = display.folders || duplicate
          const running = working?.id === p.id ? 'Run ' + working.run : undefined
          const name = [
            running,
            info.pinned && 'Pinned',
            info.archived && 'Archived',
            info.label,
            p.title,
            p.folder,
          ]
            .filter(Boolean)
            .join(' · ')
          return (
            <div key={p.id} className="project-row">
              <button
                className={'project' + (current ? ' is-active' : '')}
                aria-current={current || undefined}
                disabled={locked}
                title={name}
                aria-label={showFolder ? undefined : name}
                aria-description={
                  showFolder
                    ? [info.pinned && 'Pinned', info.archived && 'Archived', info.label && p.title]
                        .filter(Boolean)
                        .join(' · ') || undefined
                    : undefined
                }
                onClick={() => open(p)}
              >
                <Icon size={16} />
                <span>
                  <RichText compact>{title}</RichText>
                  {running && <small className="project-run">{running}</small>}
                  {showFolder && (
                    <small>
                      <bdi dir="ltr">{p.folder}</bdi>
                    </small>
                  )}
                </span>
              </button>
              <button
                className="ws-icon"
                aria-label={'Organize ' + name}
                title="Label, pin, archive or delete"
                onClick={() => {
                  rename(info.label)
                  edit(p)
                }}
              >
                <Ellipsis />
              </button>
            </div>
          )
        })}
        {!lists[scope].length && rows.length > 0 && (
          <button className="ws-btn" onClick={() => filter(scope === 'All active' ? 'Archived' : 'All active')}>
            {scope === 'All active' ? 'See archived projects' : 'Show active projects'}
          </button>
        )}
      </div>
      {editing && selected && (
        <Modal
          title="Organize project"
          close={() => {
            edit(undefined)
            retry(undefined)
          }}
        >
          <div className="dialog-stack">
            <strong>
              <RichText compact>{editing.title}</RichText>
            </strong>
            <small className="file-report">{editing.folder}</small>
            <p>
              Only on this computer. Archiving leaves the project open and keeps its folder and contents intact.
            </p>
            <label className="ws-field">
              Display label
              <input
                data-focus
                maxLength={48}
                value={label}
                placeholder={editing.title}
                onChange={(e) => rename(e.target.value)}
              />
            </label>
            {problem}
            <div className="ws-actions">
              <button className="ws-btn" onClick={() => apply({ id: editing.id, fields: { label: '' } })}>
                Clear label
              </button>
              <button
                className="ws-btn"
                onClick={() => apply({ id: editing.id, fields: { archived: !selected.archived } })}
              >
                {selected.archived ? 'Restore project' : 'Archive project'}
              </button>
              <button
                className="ws-btn"
                onClick={() => apply({ id: editing.id, fields: { pinned: !selected.pinned } })}
              >
                {selected.pinned ? 'Unpin project' : 'Pin project'}
              </button>
              <button
                className="ws-btn primary"
                onClick={() => apply({ id: editing.id, fields: { label: label.trim() } })}
              >
                Save label
              </button>
            </div>
            <div className="ws-actions">
              <button
                className="ws-btn danger"
                disabled={locked}
                onClick={() => {
                  if (undo?.id === editing.id) remember(undefined)
                  retry(undefined)
                  edit(undefined)
                  remove(editing)
                }}
              >
                Delete project…
              </button>
            </div>
          </div>
        </Modal>
      )}
    </>
  )
}
