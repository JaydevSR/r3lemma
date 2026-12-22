import { RichText } from '../RichText'
import { useState } from 'react'
import { GitBranch, MessagesSquare, MoreHorizontal } from 'lucide-react'
import { Modal } from '../Dialogs'
import { entry, newItem } from '../model'
import type { Project } from '../platform/desktop'
import { amend, root } from '../workspace'
import type { Fork, Journal, Organization, Session, Turn } from './types'
import { useLocalEdit } from './useLocalEdit'

export function discussionPath(journal: Journal, thread: string, draft?: Fork) {
  let turns: Turn[] = draft ? [] : journal.turns.filter((t) => t.threadId === thread)
  let fork = draft ?? journal.threads.find((t) => t.id === thread)?.fork
  const visited = new Set<string>()
  while (fork && !visited.has(fork.turnId)) {
    visited.add(fork.turnId)
    const id = fork.turnId
    const index = journal.turns.findIndex((t) => t.id === id)
    const parent = journal.turns[index]
    if (!parent) break
    turns = [...journal.turns.slice(0, index + 1).filter((t) => t.threadId === parent.threadId), ...turns]
    fork = journal.threads.find((t) => t.id === parent.threadId)?.fork
  }
  return turns
}

type Group = { id: string; title: string; branch: boolean; section: string; turns: string[] }
type Undo = { label: string; revision: number; previous: Organization }
type Props = {
  project: Project
  session: Session
  go: (id: string) => void
  open: (id: string) => void
  blocked: boolean
}
export function Topics(props: Props) {
  const { project, go, blocked, session } = props
  const { threads, organization: org, turns } = project.journal
  const [selected, select] = useState<Group>()
  const [undo, setUndo] = useState<Undo>()
  const groups: Group[] = [
    ...org.topics.map((t) => ({ ...t, branch: false })),
    ...threads
      .filter((t) => t.fork)
      .map((t) => ({
        id: t.id,
        title: t.title,
        branch: true,
        section: root(project.document).id,
        turns: turns.filter((m) => m.threadId === t.id).map((m) => m.id),
      })),
  ].map((g) => ({ ...g, title: org.names[g.id] ?? g.title }))
  if (!groups.length) return null
  return (
    <section className="conversation-topics" aria-label="Private discussions">
      <strong>Private discussions</strong>
      {undo && undo.revision === project.journal.revision && (
        <UndoOrganization key={undo.revision} {...props} undo={undo} done={() => setUndo(undefined)} />
      )}
      {groups.map((g) => {
        const section = project.document.items.find((i) => i.id === g.section)
        const hidden = org.hidden.includes(g.id)
        const source = threads.find((t) => t.id === g.id)?.fork
        const context = source && turns.find((t) => t.id === source.turnId)
        const parent =
          context && (org.names[context.threadId] ?? threads.find((d) => d.id === context.threadId)?.title)
        return (
          <div key={g.id} className={'topic' + (hidden ? ' hidden-topic' : '')}>
            {!hidden && (
              <button
                className="ws-btn"
                disabled={blocked}
                aria-current={g.branch && session.memory.selected.get(project.id) === g.id ? 'location' : undefined}
                title={parent ? 'From ' + parent : 'Under ' + (section?.title ?? project.title)}
                onClick={() => go(g.turns[0])}
              >
                {g.branch ? <GitBranch /> : <MessagesSquare />}
                {section?.parentId ? section.title + ' / ' : ''}
                <RichText compact>{g.title}</RichText>
                <small>{g.turns.length}</small>
                {parent && <small>From {parent}</small>}
              </button>
            )}
            <button
              className="ws-icon"
              disabled={blocked}
              aria-label={hidden ? undefined : 'Manage ' + g.title}
              title={'Manage ' + g.title}
              onClick={() => select(g)}
            >
              {hidden ? 'Undo hide · ' + g.title : <MoreHorizontal aria-hidden />}
            </button>
          </div>
        )
      })}
      {selected && (
        <Manage {...props} group={selected} groups={groups} close={() => select(undefined)} remember={setUndo} />
      )}
    </section>
  )
}

function UndoOrganization({ project, session, blocked, undo, done }: Props & { undo: Undo; done: () => void }) {
  const { busy, save, error } = useLocalEdit({ project, session }, done)
  return (
    <>
      <button
        className="ws-btn"
        disabled={blocked || busy}
        onClick={() => void save(undefined, undefined, undo.previous)}
      >
        Undo {undo.label}
      </button>
      {error && <span role="alert">{error}</span>}
    </>
  )
}

function Manage({
  project,
  session,
  group,
  groups,
  go,
  open,
  close,
  remember,
}: Props & { group: Group; groups: Group[]; close: () => void; remember: (u: Undo) => void }) {
  const { save, busy, error, snapshot } = useLocalEdit({ project, session }, close)
  const { journal, document: doc } = snapshot
  const org = journal.organization
  const [name, rename] = useState(group.title)
  const [combine, merge] = useState('')
  const [keeping, keep] = useState(false)
  const hidden = org.hidden.includes(group.id)
  const kept = doc.items.find((i) => i.id === org.kept[group.id])
  const turns = journal.turns.filter((t) => group.turns.includes(t.id))
  const [text, edit] = useState(turns.map((t) => t.question).join('\n\n'))
  async function change(apply: (o: Organization) => void, label?: string) {
    const o = structuredClone(org)
    apply(o)
    const updated = await save(undefined, undefined, o)
    if (updated && label) remember({ label, previous: org, revision: updated.journal.revision })
  }
  function keepSection() {
    const section = newItem(
      name.trim(),
      'Section',
      doc.items.find((i) => i.kind === 'Section' && i.id === group.section)?.id ?? root(doc).id,
    )
    section.summary = text.trim()
    section.history.unshift(entry('Kept from a private discussion.'))
    void save(() => amend(doc, (p) => p.items.push(section)), undefined, {
      ...org,
      kept: { ...org.kept, [group.id]: section.id },
    })
  }
  return (
    <Modal title={group.branch ? 'Side discussion' : 'Conversation topic'} close={busy ? undefined : close}>
      <div className="dialog-stack">
        <label className="ws-field">
          Name
          <input data-focus value={name} onChange={(e) => rename(e.target.value)} />
        </label>
        {keeping ? (
          <>
            <label className="ws-field">
              Text to keep in the project
              <textarea value={text} rows={7} onChange={(e) => edit(e.target.value)} />
            </label>
            <p>
              Only this title and wording will enter the new Section and project exports. Private answers and
              message links remain in the discussion.
            </p>
            <button
              className="ws-btn primary"
              disabled={!!kept || busy || !name.trim() || !text.trim()}
              onClick={keepSection}
            >
              Create section
            </button>
          </>
        ) : (
          <>
            <div className="ws-actions">
              <button
                className="ws-btn"
                disabled={busy || !name.trim() || name.trim() === group.title}
                onClick={() =>
                  change((o) => {
                    o.names[group.id] = name.trim()
                    const topic = o.topics.find((t) => t.id === group.id)
                    if (topic) topic.aliases.push(name.trim())
                  }, 'rename')
                }
              >
                Rename
              </button>
              <button
                className="ws-btn"
                disabled={busy}
                onClick={() =>
                  change((o) => {
                    o.hidden = hidden ? o.hidden.filter((id) => id !== group.id) : [...o.hidden, group.id]
                  })
                }
              >
                {hidden ? 'Undo hide' : 'Hide'}
              </button>
              {kept ? (
                <button
                  className="ws-btn"
                  onClick={() => {
                    close()
                    open(kept.id)
                  }}
                >
                  Open kept section
                </button>
              ) : (
                <button className="ws-btn" onClick={() => keep(true)}>
                  Keep as Section
                </button>
              )}
            </div>
            {!group.branch && !kept && groups.some((g) => !g.branch && g.id !== group.id) && (
              <>
                <label className="ws-field">
                  Combine with
                  <select value={combine} onChange={(e) => merge(e.target.value)}>
                    <option value="">Choose a topic</option>
                    {groups
                      .filter((g) => !g.branch && g.id !== group.id)
                      .map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.title}
                        </option>
                      ))}
                  </select>
                </label>
                <button
                  className="ws-btn"
                  disabled={busy || !combine}
                  onClick={() =>
                    change((o) => {
                      const target = o.topics.find((t) => t.id === combine)!
                      const source = o.topics.find((t) => t.id === group.id)!
                      target.aliases.push(...source.aliases, source.title)
                      target.turns = journal.turns
                        .filter((t) => target.turns.includes(t.id) || source.turns.includes(t.id))
                        .map((t) => t.id)
                      o.topics = o.topics.filter((t) => t.id !== group.id)
                      o.hidden = o.hidden.filter((id) => id !== group.id)
                      delete o.names[group.id]
                      delete o.kept[group.id]
                    }, 'combine')
                  }
                >
                  Combine topics
                </button>
              </>
            )}
            {turns.map((t) => (
              <button
                className="ws-btn topic-jump"
                key={t.id}
                onClick={() => {
                  close()
                  go(t.id)
                }}
              >
                <RichText compact>{t.question}</RichText>
              </button>
            ))}
          </>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
    </Modal>
  )
}
