import { useState } from 'react'
import { Check } from 'lucide-react'
import { Modal } from '../Dialogs'
import { Match, SearchField, useResults } from '../Find'
import type { Location } from '../platform/desktop'
import type { Visit } from './history'

export function Recents({
  entries,
  projects,
  current,
  go,
  close,
}: {
  entries: Visit[]
  projects: Location[]
  current?: Visit
  go: (v: Visit) => void
  close: () => void
}) {
  const [query, filter] = useState('')
  const term = query.trim().toLowerCase()
  const rows = entries
    .flatMap((visit) => {
      const project = projects.find((p) => p.id === visit.project)
      if (!project) return []
      const duplicate = projects.some((p) => p.title === project.title && p.id !== project.id)
      const location = project.title + (duplicate ? ' · ' + project.folder : '')
      if (!(visit.label + ' ' + location).toLowerCase().includes(term)) return []
      const here =
        current?.project === visit.project && current.thread === visit.thread && current.view === 3 && !current.item
      return [{ visit, location, here, byTitle: visit.label.toLowerCase().includes(term) }]
    })
    .sort((a, b) => Number(b.byTitle) - Number(a.byTitle))
  const results = useResults(rows.length, (i) => go(rows[i].visit), query)
  return (
    <Modal title="Recent discussions" close={close}>
      <div className="dialog-stack search-layout">
        <SearchField
          results={results}
          label="Filter recent discussions"
          query={query}
          change={filter}
          hint="Discussion or project"
        />
        <small role="status">
          {rows.length} {rows.length === 1 ? 'discussion' : 'discussions'}
        </small>
        <div
          className="ws-find-list project-hits"
          {...results.list}
          aria-label={rows.length ? 'Discussions' : undefined}
        >
          {rows.map(({ visit, location, here }, i) => (
            <button
              {...results.option(i)}
              aria-current={here ? 'location' : undefined}
              key={visit.project + '/' + visit.thread}
            >
              <span className="ws-row">
                {here && <Check size={16} aria-label="Current" />}
                <strong>
                  <Match text={visit.label} query={query} />
                </strong>
              </span>
              <span className="hit-excerpt">
                <Match text={location} query={query} /> · {visit.thread?.slice(0, 8)}
              </span>
            </button>
          ))}
          {!rows.length && <p>No recent discussions match.</p>}
        </div>
      </div>
    </Modal>
  )
}
