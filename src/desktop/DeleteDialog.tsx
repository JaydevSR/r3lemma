import { useEffect, useState } from 'react'
import { Modal } from '../Dialogs'
import type { ConversationMemory } from '../conversation/types'
import { desktop, type DeleteTarget, type Location, type Project } from '../platform/desktop'
import type { VisitLog } from './history'

export type Removal = { location: Location; snapshot?: Project; target: DeleteTarget }

// Purge navigation, unsent drafts and quoted text only after a successful commit.
export function forgetDeleted(memory: ConversationMemory, visits: VisitLog, project: Project, target: DeleteTarget) {
  const pid = project.id
  const discussion = target.kind === 'discussion' ? target.id : undefined
  const turns = new Set(project.journal.turns.filter((t) => t.threadId === discussion).map((t) => t.id))
  visits.prune((v) => {
    if (v.project !== pid) return true
    if (target.kind === 'project') return false
    if (target.kind === 'item') return v.item !== target.id
    return v.thread !== discussion && !turns.has(v.jump?.turnId ?? '')
  })
  for (const item of project.document.items) {
    for (const passage of item.passages ?? []) {
      if (target.kind === 'project' || (target.kind === 'item' && target.id === item.id) || turns.has(passage.turnId))
        memory.keptOrigins.delete(pid + '/' + passage.id)
    }
  }
  if (target.kind === 'item') return
  const discard = (key: string) => discussion ? key === pid + '/' + discussion : key.startsWith(pid + '/')
  if (!discussion || memory.selected.get(pid) === discussion) memory.selected.delete(pid)
  for (const map of [
    memory.drafts, memory.discussionLabels, memory.models, memory.copied, memory.scroll, memory.lines, memory.carets,
  ]) {
    for (const key of map.keys()) if (discard(key)) map.delete(key)
  }
  for (const [id, draft] of memory.parked) if (discard(draft.key)) memory.parked.delete(id)
}

function describe({ document: doc, journal, title, id }: Project, target: DeleteTarget, memory: ConversationMemory) {
  if (target.kind === 'project') {
    return {
      title,
      detail: (
        <>
          <p>
            This permanently deletes <strong>project.sqlite3</strong> with all project items ({doc.items.length}),
            discussions ({journal.threads.length}) and run history. You will also lose this project’s drafts and
            review checklists on this device.
          </p>
          <p>The folder, other files and separate backups stay in place. Back up the project first if you may need it.</p>
        </>
      ),
    }
  }
  if (target.kind === 'discussion') {
    const thread = journal.threads.find((t) => t.id === target.id)
    const questions = journal.turns.filter((t) => t.threadId === target.id)
    const turns = new Set(questions.map((t) => t.id))
    const runs = new Set(questions.flatMap((t) => t.runs))
    const finding = doc.items.find((i) => i.origin && runs.has(i.origin.runId))
    const branch = journal.threads.find((t) => t.fork && turns.has(t.fork.turnId))
    const draft = [...memory.drafts].some(([key, d]) => key.startsWith(id + '/') && d.fork && turns.has(d.fork.turnId))
    const child = branch ? 'the branch “' + (journal.organization.names[branch.id] || branch.title) + '”' : 'a draft branch'
    return {
      title: journal.organization.names[target.id] || thread?.title,
      blocked: branch || draft
        ? 'This discussion is needed by ' + child + '. Remove that branch first.'
        : finding
          ? 'The finding “' + finding.title + '” needs an answer in this discussion. Remove that finding first.'
          : '',
      detail: (
        <>
          <p>
            This deletes the discussion, including its questions ({turns.size}), replies, excerpts, notes,
            run history, delegated reviews and drafts on this device.
          </p>
          <p>Text and evidence kept in the project stay there, but you will lose the links back to these answers.</p>
        </>
      ),
    }
  }
  const item = doc.items.find((i) => i.id === target.id)
  const child = doc.items.find((i) => i.parentId === target.id)
  const dependents = doc.items.filter((i) =>
    i.assessment?.inputs.some((input) => input.source === target.id) ||
    i.inputVersions?.some((input) => input.itemId === target.id) ||
    i.origin?.itemId === target.id,
  )
  const linked = doc.links.filter((l) => l.from === target.id || l.to === target.id)
  const context = doc.items.filter((i) => i.contextIds?.includes(target.id))
  return {
    title: item?.title,
    blocked: child
      ? 'Move or remove the subsection “' + child.title + '” first.'
      : dependents.length
        ? 'Review these items first. They still depend on this source — ' + dependents.map((i) => i.title).join(', ')
        : '',
    detail: (
      <>
        <p>This deletes the item, its tasks, comments, history and review decisions.</p>
        {!!(linked.length || context.length) && (
          <p>It will also remove connected links ({linked.length}) and remove the item from other contexts ({context.length}).</p>
        )}
        <p>Files on disk and copies in conversations, run records and other items will remain.</p>
      </>
    ),
  }
}

export function DeleteDialog({
  request: { location, snapshot, target }, memory, blocked, close, done,
}: {
  request: Removal
  memory: ConversationMemory
  blocked: string
  close: () => void
  done: (project: Project, target: DeleteTarget, result: Project | null) => void
}) {
  const [project, load] = useState(snapshot)
  const [typed, type] = useState('')
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  useEffect(() => {
    if (snapshot) return
    let active = true
    desktop.open(location.id).then((opened) => {
      if (!active) return
      if (opened.folder !== location.folder) fail('The project moved. Reopen it before deleting.')
      else load(opened)
    }, (e) => active && fail(String(e)))
    return () => { active = false }
  }, [location, snapshot])
  const action = 'Delete ' + target.kind
  const info = project && describe(project, target, memory)
  const reason = blocked || info?.blocked
  const whole = target.kind === 'project'
  const enabled = !busy && !reason && info?.title && (!whole || typed === 'DELETE')
  async function commit() {
    if (!enabled || !project) return
    wait(true)
    try {
      done(project, target, await desktop.deleteRecord(project, target))
    } catch (e) {
      fail(String(e))
      wait(false)
    }
  }
  return (
    <Modal title={action + '?'} close={busy ? undefined : close}>
      <div className="dialog-stack" data-busy={busy}>
        {info && <strong className="file-report">{info.title}</strong>}
        <small className="file-report">{location.folder}</small>
        {!info && !error && <p role="status">Checking the project…</p>}
        {reason ? <p role="alert">{reason}</p> : info && (
          <>
            {info.detail}
            <p>This cannot be undone. Copies in backups and at providers are unaffected.</p>
            {whole && (
              <label className="ws-field">
                Type DELETE to confirm
                <input value={typed} onChange={(e) => type(e.target.value)} disabled={busy} autoComplete="off" />
              </label>
            )}
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="ws-actions">
          <button className="ws-btn" data-focus disabled={busy} onClick={close}>Cancel</button>
          <button className="ws-btn danger" disabled={!enabled} onClick={commit}>
            {busy ? 'Deleting…' : action}
          </button>
        </div>
      </div>
    </Modal>
  )
}
