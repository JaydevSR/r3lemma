import { useState } from 'react'
import { Modal } from '../Dialogs'
import type { Project, Simulation } from '../platform/desktop'
import type { Turn, Navigation } from './types'
import { kept } from './passages'
import { progress } from '../decisions'

export function Outline({
  turns,
  heading,
  project,
  history,
  navigation,
  close,
  choose,
}: {
  turns: Turn[]
  heading: string
  project: Project
  history: Simulation[]
  navigation: Navigation
  close: () => void
  choose: (id: string) => void
}) {
  const [query, filter] = useState('')
  const [active, select] = useState(0)
  const done = new Set(history.filter((r) => r.state === 'Completed').map((r) => r.id))
  const entries = turns
    .map((t, i) => {
      const passages = kept(project.document, t.id)
      const unresolved = navigation.concerns.filter(
        (c) =>
          c.paths.some((path) => passages.some((p) => path.ids.includes(p.item.id))) &&
          !progress(project.document, c).resolved,
      )
      const status = [
        !t.externalAnswer && !t.runs.some((id) => done.has(id)) ? 'Unanswered' : '',
        passages.length ? passages.length + ' kept' : '',
        unresolved.length ? 'Open concern' : '',
      ]
        .filter(Boolean)
        .join(' · ')
      return { t, i, status, unresolved }
    })
    .filter(({ t, status }) => (t.question + ' ' + status).toLowerCase().includes(query.toLowerCase()))
  return (
    <Modal title="Question outline" close={close}>
      <div className="dialog-stack">
        <strong>
          {heading} · {turns.length} questions
        </strong>
        <input
          data-focus
          aria-label="Filter questions"
          value={query}
          placeholder="Find a question, kept passage or unanswered turn"
          onChange={(e) => {
            filter(e.target.value)
            select(0)
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || !entries.length) return
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              const next = (active + (e.key === 'ArrowDown' ? 1 : -1) + entries.length) % entries.length
              select(next)
              e.currentTarget.parentElement
                ?.querySelectorAll('[data-outline]')
                [next]?.scrollIntoView({ block: 'nearest' })
            }
            if (e.key === 'Enter' && !e.repeat && entries[active]) {
              e.preventDefault()
              choose(entries[active].t.id)
            }
          }}
        />
        <div className="ws-find-list">
          {!entries.length && <p>No matching questions in this discussion.</p>}
          {entries.map(({ t, i, status, unresolved }, index) => (
            <div key={t.id}>
              <button
                data-outline
                type="button"
                className={index === active ? 'is-active' : ''}
                onClick={() => choose(t.id)}
              >
                <strong>
                  {i + 1} · {t.question.slice(0, 160)}
                </strong>
                {status && <small>{status}</small>}
              </button>
              {unresolved.map((c) => (
                <button
                  key={c.key}
                  className="ins-text"
                  onClick={() => {
                    close()
                    navigation.inbox(c.key)
                  }}
                >
                  Review · {c.name}
                </button>
              ))}
            </div>
          ))}
        </div>
      </div>
    </Modal>
  )
}
