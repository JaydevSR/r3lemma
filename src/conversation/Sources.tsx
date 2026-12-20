import { useState } from 'react'
import { Modal } from '../Dialogs'
import type { Item } from '../model'
import type { Project } from '../platform/desktop'
import type { ChatPreview, Draft } from './types'
import { deviceSetting } from '../desktop/device'
import { matchesWords } from './completion'

export const mentions = deviceSetting('mentions', false, (raw) => raw === true)
export function sourceOptions(project: Project, query: string) {
  return project.document.items.flatMap((item) => {
    const label = item.kind + ' · ' + item.title
    const detail = [
      item.citation,
      item.year,
      item.url,
      item.locator,
      'Revision ' + item.updated,
      item.id.slice(0, 8),
    ]
      .filter(Boolean)
      .join(' · ')
    return matchesWords(query, label + ' ' + detail) ? [{ id: item.id, label, detail }] : []
  })
}
export function withSource(draft: Draft, id: string, item?: Item): Partial<Draft> {
  const revisions = { ...draft.sourceRevisions }
  const sources = draft.projectSources ?? []
  if (item) revisions[id] = item.updated
  else delete revisions[id]
  return {
    sourceRevisions: revisions,
    projectSources: item ? [...new Set([...sources, id])] : sources.filter((s) => s !== id),
  }
}
export function changedSources(project: Project | undefined, draft: Draft, preview?: ChatPreview) {
  return (draft.projectSources ?? []).filter((id) => {
    const item = project?.document.items.find((i) => i.id === id)
    const actual = preview?.record.materials.find((m) => m.id === id)
    const selected = draft.sourceRevisions?.[id]
    return !item || (selected && item.updated !== selected) || (actual && actual.revision !== item.updated)
  })
}

export function SourcePicker({
  project,
  draft,
  choose,
  close,
}: {
  project: Project
  draft: Draft
  choose: (id: string) => void
  close: () => void
}) {
  const [query, filter] = useState('')
  const [index, select] = useState(0)
  const rows = sourceOptions(project, query)
  const enabled = mentions.useValue()
  const [error, warn] = useState('')
  return (
    <Modal title="Add source" close={close}>
      <div className="dialog-stack">
        <small>
          Choose a project record for question context. Citations and confirmed evidence are separate.
        </small>
        <input
          data-focus
          aria-label="Find source"
          placeholder="Title, author, type, DOI or locator…"
          value={query}
          onChange={(e) => {
            filter(e.target.value)
            select(0)
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || !rows.length) return
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              const next = (index + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length
              select(next)
              e.currentTarget.parentElement
                ?.querySelectorAll('[data-source]')
                [next]?.scrollIntoView({ block: 'nearest' })
            }
            if (e.key === 'Enter' && !e.repeat && rows[index]) {
              e.preventDefault()
              choose(rows[index].id)
            }
          }}
        />
        <div className="ws-find-list">
          {rows.map(({ id, label, detail }, i) => (
            <button
              key={id}
              data-source={id}
              className={index === i ? 'is-active' : ''}
              onClick={() => choose(id)}
            >
              <strong>
                {label}
                {draft.projectSources?.includes(id) && ' · Selected'}
              </strong>
              <small>{detail}</small>
            </button>
          ))}
          {!rows.length && <p>No project sources match.</p>}
        </div>
        <label className="ws-choice">
          <input type="checkbox" checked={enabled} onChange={(e) => warn(mentions.save(e.target.checked))} />
          Suggest project sources as I type @ after a word
        </label>
        <small>Try “Read @table”. Use an arrow and Enter to choose, or Escape to keep the text.</small>
        {error && <p role="alert">{error}</p>}
      </div>
    </Modal>
  )
}
