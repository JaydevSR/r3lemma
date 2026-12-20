import { useState } from 'react'
import { CornerDownRight, ListChecks, Trash2, Undo2 } from 'lucide-react'
import type { DraftSection, Excerpt, Outline } from './platform/desktop'
import './draft-editor.css'

type Props = {
  outline: Outline
  sources: Excerpt[]
  change: (outline: Outline) => void
}

// The backend validates the tree before review. Walk it in sibling order and
// exclude the entire selected branch from the possible destinations of a move.
function outlineRows(sections: DraftSection[], selected: string) {
  const children = new Map<string | null, DraftSection[]>()
  for (const item of sections) {
    const siblings = children.get(item.parentId)
    if (siblings) siblings.push(item)
    else children.set(item.parentId, [item])
  }
  const rows: { item: DraftSection; depth: number; inBranch: boolean }[] = []
  const pending = (children.get(null) ?? []).map((item) => ({
    item,
    depth: 0,
    inBranch: item.id === selected,
  }))
  while (pending.length) {
    const row = pending.pop()!
    rows.push(row)
    const nested = children.get(row.item.id) ?? []
    for (let i = nested.length - 1; i >= 0; i--) {
      const item = nested[i]
      pending.push({ item, depth: row.depth + 1, inBranch: row.inBranch || item.id === selected })
    }
  }
  return rows
}

export function DraftEditor({ outline, sources, change }: Props) {
  const { sections } = outline
  const root = sections.find((s) => s.parentId === null)!
  const [selected, select] = useState(root.id)
  const [removed, setRemoved] = useState<{ outline: Outline; section: string; title: string }>()
  const section = sections.find((s) => s.id === selected) ?? root
  const rows = outlineRows(sections, section.id)
  const count = sections.reduce((total, s) => total + s.tasks.length, 0)

  function edit(patch: Partial<DraftSection>) {
    setRemoved(undefined)
    change({ sections: sections.map((s) => (s === section ? { ...s, ...patch } : s)) })
  }

  function removeSection() {
    if (section.parentId === null) return
    setRemoved({ outline, section: section.id, title: section.title })
    select(section.parentId)
    change({
      sections: sections
        .filter((s) => s !== section)
        .map((s) => (s.parentId === section.id ? { ...s, parentId: section.parentId } : s)),
    })
  }

  function link(id: string, checked: boolean) {
    edit({ sourceIds: checked ? [...section.sourceIds, id] : section.sourceIds.filter((key) => key !== id) })
  }

  return (
    <div className="draft-editor">
      <nav aria-label="Draft outline">
        <strong>Outline · {sections.length}</strong>
        <small>{count === 1 ? '1 unmarked task' : count + ' unmarked tasks'}</small>
        {rows.map(({ item, depth }) => (
          <button
            type="button"
            key={item.id}
            style={{ paddingInlineStart: 9 + Math.min(depth, 5) * 13 }}
            aria-label={item.title || 'Untitled section'}
            aria-pressed={section === item}
            onClick={() => select(item.id)}
          >
            {depth > 0 && <CornerDownRight aria-hidden="true" size={14} />}
            <span>{item.title || 'Untitled section'}</span>
            {!!item.tasks.length && (
              <small title="Proposed tasks">
                <ListChecks size={14} /> {item.tasks.length}
              </small>
            )}
          </button>
        ))}
        <small>Tasks start at Quick assessment. Comments become open instructions on approval.</small>
        {removed && (
          <div className="draft-undo" role="status">
            Removed “{removed.title}”
            <button
              type="button"
              className="ws-btn"
              onClick={() => {
                select(removed.section)
                change(removed.outline)
                setRemoved(undefined)
              }}
            >
              <Undo2 /> Undo
            </button>
          </div>
        )}
      </nav>
      <div className="draft-fields dialog-stack" key={section.id}>
        <div className="draft-pair">
          <label className="ws-field">
            Section title
            <input required value={section.title} onChange={(e) => edit({ title: e.target.value })} />
          </label>
          {section !== root && (
            <label className="ws-field">
              Parent section
              <select value={section.parentId!} onChange={(e) => edit({ parentId: e.target.value })}>
                {rows
                  .filter((row) => !row.inBranch)
                  .map(({ item }) => (
                    <option value={item.id} key={item.id}>
                      {item.title || 'Untitled section'}
                    </option>
                  ))}
              </select>
            </label>
          )}
        </div>
        <label className="ws-field">
          {section === root ? 'Research question' : 'Purpose'}
          <textarea
            required
            rows={2}
            value={section.purpose}
            onChange={(e) => edit({ purpose: e.target.value })}
          />
        </label>
        <div className="draft-pair">
          <label className="ws-field">
            Hypothesis
            <textarea
              rows={3}
              value={section.hypothesis}
              onChange={(e) => edit({ hypothesis: e.target.value })}
            />
          </label>
          <label className="ws-field">
            Open question
            <textarea
              rows={3}
              value={section.question}
              onChange={(e) => edit({ question: e.target.value })}
            />
          </label>
        </div>
        <label className="ws-field">
          Section comment
          <textarea
            rows={2}
            value={section.comment ?? ''}
            onChange={(e) => edit({ comment: e.target.value })}
          />
        </label>
        {!!sources.length && (
          <div className="draft-sources">
            <strong>
              Linked material · {section.sourceIds.length} of {sources.length}
            </strong>
            <p>
              Link excerpts to this section. File notes marked for retention without a section link go to the
              root. Other excerpts need a link to enter the project.
            </p>
            {sources.map((source) => (
              <div key={source.id}>
                <label className="ws-choice">
                  <input
                    type="checkbox"
                    aria-label={'Link ' + source.title}
                    checked={section.sourceIds.includes(source.id)}
                    onChange={(e) => link(source.id, e.target.checked)}
                  />
                  {source.title}
                </label>
                <details>
                  <summary>
                    {source.kind === 'Reference' ? 'Reference candidate' : 'Note'} · View excerpt
                  </summary>
                  {source.locator && <small>{source.locator}</small>}
                  <p>{source.text}</p>
                </details>
              </div>
            ))}
          </div>
        )}
        {section.tasks.map((task, i) => {
          function amend(field: 'title' | 'details' | 'comment', value: string) {
            edit({ tasks: section.tasks.map((t) => (t === task ? { ...t, [field]: value } : t)) })
          }
          return (
            <div className="draft-task dialog-stack" key={task.id}>
              <div className="ws-row">
                <strong>Proposed task {i + 1}</strong>
                <button
                  type="button"
                  className="ws-icon"
                  aria-label={'Remove task ' + task.title}
                  title="Remove task"
                  onClick={() => {
                    edit({ tasks: section.tasks.filter((t) => t !== task) })
                    setRemoved({ outline, section: section.id, title: task.title })
                  }}
                >
                  <Trash2 />
                </button>
              </div>
              <label className="ws-field">
                Task title
                <input required value={task.title} onChange={(e) => amend('title', e.target.value)} />
              </label>
              <label className="ws-field">
                Task details
                <textarea rows={2} value={task.details} onChange={(e) => amend('details', e.target.value)} />
              </label>
              <label className="ws-field">
                Task comment
                <textarea
                  rows={2}
                  value={task.comment ?? ''}
                  onChange={(e) => amend('comment', e.target.value)}
                />
              </label>
            </div>
          )
        })}
        {section !== root && (
          <div className="ws-row draft-remove">
            <small>Removing this section moves its children up one level and removes its tasks.</small>
            <button type="button" className="ws-btn" onClick={removeSection}>
              <Trash2 /> Remove section
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
