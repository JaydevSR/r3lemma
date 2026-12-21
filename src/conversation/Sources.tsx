import { useState } from 'react'
import { Match, SearchField, useResults } from '../Find'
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
  const rows = sourceOptions(project, query)
  const results = useResults(rows.length, (i) => choose(rows[i].id), query)
  const enabled = mentions.useValue()
  const [error, warn] = useState('')
  return (
    <Modal title="Add source" close={close}>
      <div className="dialog-stack material-box source-library">
        <div className="source-query">
          <SearchField
            results={results}
            label="Find source"
            query={query}
            change={filter}
            hint="Title, author, type, DOI or locator…"
          />
          <small role="status">
            {rows.length
              ? rows.length + (rows.length === 1 ? ' project source' : ' project sources')
              : 'No project sources match.'}
          </small>
        </div>
        <div {...results.list} aria-label={rows.length ? 'Project sources' : undefined} className="ws-find-list">
          {rows.map(({ id, label, detail }, i) => (
            <button
              key={id}
              {...results.option(i)}
              data-source={id}
              aria-current={draft.projectSources?.includes(id) ? 'true' : undefined}
            >
              <strong>
                <Match text={label} query={query} />
                {draft.projectSources?.includes(id) && ' · Selected'}
              </strong>
              <small>
                <Match text={detail} query={query} />
              </small>
            </button>
          ))}
        </div>
        <div className="material-footer">
          <p>
            {draft.onlyQuestion
              ? 'Question alone is on. The source stays local.'
              : 'Add context for this question. A selected record is separate from a citation or confirmed evidence.'}
          </p>
          <label className="ws-choice">
            <input type="checkbox" checked={enabled} onChange={(e) => warn(mentions.save(e.target.checked))} />
            Suggest project sources as I type @ after a word
          </label>
          <small>Try “Read @table”. Use an arrow and Enter to choose, or Escape to keep the text.</small>
          {error && <p role="alert">{error}</p>}
        </div>
      </div>
    </Modal>
  )
}
