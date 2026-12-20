import { useState } from 'react'
import { Modal } from '../Dialogs'
import type { Location } from '../platform/desktop'
import type { Visit } from './history'

export function Recents({
  entries,
  projects,
  go,
  close,
}: {
  entries: Visit[]
  projects: Location[]
  go: (v: Visit) => void
  close: () => void
}) {
  const [query, filter] = useState('')
  const [position, set] = useState(0)
  const rows = entries
    .flatMap((visit) => {
      const project = projects.find((p) => p.id === visit.project)
      if (!project || !(visit.label + ' ' + project.title).toLowerCase().includes(query.toLowerCase()))
        return []
      const duplicate = projects.some((p) => p.title === project.title && p.id !== project.id)
      return [{ visit, project, duplicate, byTitle: visit.label.toLowerCase().includes(query.toLowerCase()) }]
    })
    .sort((a, b) => Number(b.byTitle) - Number(a.byTitle))
  return (
    <Modal title="Recent discussions" close={close}>
      <div className="dialog-stack">
        <input
          data-focus
          aria-label="Filter recent discussions"
          placeholder="Discussion or project"
          value={query}
          onChange={(e) => {
            filter(e.target.value)
            set(0)
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || !rows.length) return
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              const next = (position + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length
              set(next)
              e.currentTarget.parentElement
                ?.querySelectorAll('button')
                [next]?.scrollIntoView({ block: 'nearest' })
            }
            if (e.key === 'Enter' && !e.repeat && rows[position]) {
              e.preventDefault()
              go(rows[position].visit)
            }
          }}
        />
        <div className="ws-find-list">
          {rows.map(({ visit, project, duplicate }, i) => (
            <button
              className={i === position ? 'is-active' : ''}
              key={visit.project + '/' + visit.thread}
              onClick={() => go(visit)}
            >
              <strong>{visit.label}</strong>
              <small>
                {project.title} · {visit.thread?.slice(0, 8)}
                {duplicate && ' · ' + project.folder}
              </small>
            </button>
          ))}
          {!rows.length && <p>No recent discussions match.</p>}
        </div>
      </div>
    </Modal>
  )
}
