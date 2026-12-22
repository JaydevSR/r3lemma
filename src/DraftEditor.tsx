import { RichText } from './RichText'
import { usePaneFocus } from './usePaneFocus'
import { useLayoutEffect, useRef } from 'react'
import { ArrowDown, ArrowUp, ArrowLeft, CornerDownRight, ListChecks, Trash2, Undo2 } from 'lucide-react'
import type { DraftSection, Excerpt, Outline } from './platform/desktop'
import './draft-editor.css'

export type DraftPosition = {
  selected?: string
  detail?: boolean
  undo?: { outline: Outline; selected: string; label: string }
}

type Props = {
  outline: Outline
  sources: Excerpt[]
  position: DraftPosition
  change: (outline: Outline, position: DraftPosition) => void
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

export function DraftEditor({ outline, sources, position, change }: Props) {
  const { sections } = outline
  const root = sections.find((s) => s.parentId === null)!
  const section = sections.find((s) => s.id === position.selected) ?? root
  const rows = outlineRows(sections, section.id)
  const count = sections.reduce((total, s) => total + s.tasks.length, 0)
  const siblings = sections.filter((s) => s.parentId === section.parentId)
  const rank = siblings.indexOf(section)
  const menu = useRef<HTMLElement>(null)
  const focusPane = usePaneFocus()
  const fields = useRef<HTMLDivElement>(null)
  const before = useRef<Outline>(undefined)
  const compact = () => matchMedia('(max-width: 760px)').matches

  function reveal(id: string) {
    before.current = undefined
    change(outline, { ...position, selected: id, detail: true })
    focusPane(() => {
      if (compact()) fields.current?.querySelector<HTMLButtonElement>('.draft-back')?.focus()
    })
  }
  function focusRow() {
    focusPane(() => menu.current?.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus())
  }
  function back() {
    change(outline, { ...position, detail: false })
    focusRow()
  }
  useLayoutEffect(() => {
    // When the split view collapses, preserve whichever pane owns focus.
    const narrow = matchMedia('(max-width: 760px)')
    const size = () => {
      if (narrow.matches && position.detail && menu.current?.contains(document.activeElement))
        fields.current?.querySelector<HTMLButtonElement>('.draft-back')?.focus()
      else if (narrow.matches && !position.detail && fields.current?.contains(document.activeElement))
        change(outline, { ...position, detail: true })
      else if (!narrow.matches && document.activeElement?.matches('.draft-back'))
        fields.current?.querySelector<HTMLInputElement>('input')?.focus()
    }
    narrow.addEventListener('change', size)
    return () => narrow.removeEventListener('change', size)
  }, [position, outline, change])

  function record(next: DraftSection[], label: string, selected = section.id) {
    change(
      { sections: next },
      { selected, detail: true, undo: { outline: before.current ?? outline, selected: section.id, label } },
    )
  }
  function edit(patch: Partial<DraftSection>, label = 'edit') {
    record(
      sections.map((s) => (s === section ? { ...s, ...patch } : s)),
      label,
    )
  }

  function removeSection() {
    if (section.parentId === null) return
    before.current = undefined
    record(
      sections
        .filter((s) => s !== section)
        .map((s) => (s.parentId === section.id ? { ...s, parentId: section.parentId } : s)),
      'section removal',
      section.parentId,
    )
  }
  function reorder(direction: number) {
    const other = siblings[rank + direction]
    if (!other) return
    before.current = undefined
    record(
      sections.map((s) => (s === section ? other : s === other ? section : s)),
      'move',
    )
  }
  const undo = position.undo
  function link(id: string, checked: boolean) {
    edit({ sourceIds: checked ? [...section.sourceIds, id] : section.sourceIds.filter((key) => key !== id) })
  }

  return (
    <div
      className={'draft-editor' + (position.detail ? ' show-detail' : '')}
      onKeyDown={(e) => {
        if (
          e.key === 'Escape' &&
          compact() &&
          position.detail &&
          !e.repeat &&
          !e.nativeEvent.isComposing &&
          e.keyCode !== 229 &&
          !e.altKey &&
          !e.ctrlKey &&
          !e.shiftKey &&
          !e.metaKey
        ) {
          e.preventDefault()
          back()
        }
      }}
    >
      <nav
        ref={menu}
        aria-label="Draft outline"
        onKeyDown={(e) => {
          if (e.altKey || e.ctrlKey || e.shiftKey || e.metaKey || e.nativeEvent.isComposing) return
          const index = rows.findIndex((r) => r.item === section)
          const next =
            e.key === 'Home'
              ? 0
              : e.key === 'End'
                ? rows.length - 1
                : e.key === 'ArrowDown'
                  ? Math.min(rows.length - 1, index + 1)
                  : e.key === 'ArrowUp'
                    ? Math.max(0, index - 1)
                    : undefined
          if (next === undefined) return
          e.preventDefault()
          change(outline, { ...position, selected: rows[next].item.id, detail: false })
          focusRow()
        }}
      >
        <strong>Outline · {sections.length}</strong>
        <small>{count === 1 ? '1 unmarked task' : count + ' unmarked tasks'}</small>
        {rows.map(({ item, depth }) => (
          <button
            type="button"
            key={item.id}
            className="ws-option"
            tabIndex={section === item ? 0 : -1}
            style={{ paddingInlineStart: 8 + Math.min(depth, 5) * 12 }}
            aria-pressed={section === item}
            onClick={() => reveal(item.id)}
          >
            {depth > 0 && <CornerDownRight aria-hidden="true" size={14} />}
            <span>{item.title || 'Untitled section'}</span>
            {!!item.tasks.length && (
              <small title="Proposed tasks">
                <ListChecks size={14} aria-hidden /> {item.tasks.length}
                <span className="workspace-sr"> proposed {item.tasks.length === 1 ? 'task' : 'tasks'}</span>
              </small>
            )}
          </button>
        ))}
        <small>Tasks start at Quick assessment. Comments become open instructions on approval.</small>
      </nav>
      <div
        className="draft-fields dialog-stack"
        key={section.id}
        ref={fields}
        onFocusCapture={(e) => {
          const field = e.target
          before.current = field.matches('textarea,input:not([type=checkbox])') ? outline : undefined
        }}
        onBlurCapture={() => {
          before.current = undefined
        }}
      >
        <div className="draft-tool">
          <button type="button" className="ws-btn quiet compact draft-back" onClick={back}>
            <ArrowLeft aria-hidden /> Back to outline
          </button>
          <strong>{section === root ? 'Root question' : 'Section ' + (rank + 1) + ' of ' + siblings.length}</strong>
          {section !== root && (
            <>
              <button
                type="button"
                className="ws-icon compact"
                title="Move section up"
                aria-label="Move section up"
                disabled={!rank}
                onClick={() => reorder(-1)}
              >
                <ArrowUp aria-hidden />
              </button>
              <button
                type="button"
                className="ws-icon compact"
                title="Move section down"
                aria-label="Move section down"
                disabled={rank === siblings.length - 1}
                onClick={() => reorder(1)}
              >
                <ArrowDown aria-hidden />
              </button>
            </>
          )}
          <button
            type="button"
            className="ws-btn compact quiet draft-undo"
            aria-label="Undo"
            disabled={!undo}
            title={undo ? 'Undo ' + undo.label : 'No edits to undo'}
            onClick={() => {
              if (undo) {
                before.current = undefined
                change(undo.outline, { selected: undo.selected, detail: true })
              }
            }}
          >
            <Undo2 aria-hidden /> Undo
          </button>
        </div>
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
          <textarea required rows={2} value={section.purpose} onChange={(e) => edit({ purpose: e.target.value })} />
        </label>
        <div className="draft-pair">
          <label className="ws-field">
            Hypothesis
            <textarea rows={3} value={section.hypothesis} onChange={(e) => edit({ hypothesis: e.target.value })} />
          </label>
          <label className="ws-field">
            Open question
            <textarea rows={3} value={section.question} onChange={(e) => edit({ question: e.target.value })} />
          </label>
        </div>
        <label className="ws-field">
          Section comment
          <textarea rows={2} value={section.comment ?? ''} onChange={(e) => edit({ comment: e.target.value })} />
        </label>
        {!!sources.length && (
          <div className="draft-sources">
            <strong>
              Linked material · {section.sourceIds.length} of {sources.length}
            </strong>
            <p>Link kept sources to this section. Any kept source left unlinked will go to the root question.</p>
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
                  <summary>{source.kind === 'Reference' ? 'Reference candidate' : 'Note'} · View excerpt</summary>
                  {source.locator && <small>{source.locator}</small>}
                  <div>
                    <RichText>{source.text}</RichText>
                  </div>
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
                    edit({ tasks: section.tasks.filter((t) => t !== task) }, 'task removal')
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
                <textarea rows={2} value={task.comment ?? ''} onChange={(e) => amend('comment', e.target.value)} />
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
