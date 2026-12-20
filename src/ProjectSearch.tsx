import { useEffect, useState, useRef } from 'react'
import { Search } from 'lucide-react'
import { desktop, type Hit } from './platform/desktop'
import { composingText, runChoice, type ActionChoice } from './desktop/menus'

export type DiscussionHit = Hit & { turnId: string; quote: string }
export function ProjectSearch({
  id,
  open,
  discussions,
  go,
  actions = [],
  close,
}: {
  id: string
  open: (id: string) => void
  discussions?: (query: string) => DiscussionHit[]
  go?: (turnId: string, quote: string) => void
  actions?: ActionChoice[]
  close?: () => void
}) {
  const [text, setText] = useState('')
  const [mode, setMode] = useState<'project' | 'actions' | 'literal'>(id ? 'project' : 'actions')
  const actionMode = mode === 'actions' || (mode !== 'literal' && text.startsWith('>'))
  const input = useRef<HTMLInputElement>(null)
  const used = useRef(false)
  const query = text.replace(/^>/, '').trim().toLowerCase()
  const choices = actions
    .filter((a) =>
      query
        .split(/\s+/)
        .every((word) => [a.label, a.aliases, a.title, a.keys].join(' ').toLowerCase().includes(word)),
    )
    .sort(
      (a, b) =>
        Number(b.label.toLowerCase().startsWith(query)) - Number(a.label.toLowerCase().startsWith(query)),
    )
  function act(choice: ActionChoice) {
    if (used.current || choice.reason) return
    used.current = true
    close?.()
    runChoice(choice, id)
  }
  const [hits, setHits] = useState<(Hit | DiscussionHit)[]>([])
  function choose(hit: Hit | DiscussionHit) {
    if ('turnId' in hit) go?.(hit.turnId, hit.quote)
    else open(hit.id)
  }
  const [index, setIndex] = useState(0)
  const [pending, setPending] = useState(false)
  const [rebuild, setRebuild] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!text.trim() || rebuild || actionMode || !id) return
    let active = true
    const timer = setTimeout(async () => {
      try {
        const rows = await desktop.search(id, text)
        if (active) setHits([...(discussions?.(text) ?? []), ...rows])
      } catch (e) {
        if (active) setError(String(e))
      } finally {
        if (active) setPending(false)
      }
    }, 100)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [text, id, rebuild, actionMode])
  function changeMode(next: typeof mode) {
    setMode(next)
    if (actionMode === (next === 'actions')) setIndex(0)
    else reset(text)
    input.current?.focus()
  }
  function reset(value: string) {
    setIndex(0)
    setHits([])
    setPending(!!value.trim())
    setError('')
    setText(value)
  }
  async function rebuildIndex() {
    setRebuild(true)
    reset(text)
    try {
      await desktop.rebuild(id)
    } catch (e) {
      setError(String(e))
    } finally {
      setRebuild(false)
    }
  }
  return (
    <div className="dialog-stack">
      {id && (
        <div className="ws-actions" role="group" aria-label="Find in">
          <button
            className="ws-btn"
            aria-pressed={!actionMode}
            onClick={() => changeMode(text.startsWith('>') ? 'literal' : 'project')}
          >
            {text.startsWith('>') ? 'Search literally' : 'Project'}
          </button>
          <button className="ws-btn" aria-pressed={actionMode} onClick={() => changeMode('actions')}>
            Actions
          </button>
        </div>
      )}
      <label className="quicksearch">
        <Search size={16} />
        <input
          data-focus
          ref={input}
          autoComplete="off"
          aria-label={id ? 'Find in project' : 'Find actions'}
          placeholder={
            actionMode ? 'What do you want to do?' : 'Find a phrase, task or author · > for actions'
          }
          value={text}
          onChange={(event) => {
            if (mode === 'literal' && !event.target.value.startsWith('>')) setMode('project')
            reset(event.target.value)
          }}
          onKeyDown={(event) => {
            if (composingText(event.nativeEvent)) return
            const count = actionMode ? choices.length : hits.length
            if (!count) return
            if (event.key === 'Enter') {
              event.preventDefault()
              if (!event.repeat) {
                if (actionMode) act(choices[index])
                else choose(hits[index])
              }
            }
            if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
              event.preventDefault()
              const next = (index + (event.key === 'ArrowDown' ? 1 : -1) + count) % count
              setIndex(next)
              document.querySelectorAll('.project-hits button')[next]?.scrollIntoView({ block: 'nearest' })
            }
          }}
        />
      </label>
      <small role="status">
        {actionMode ? choices.length + ' actions' : !pending && text.trim() ? hits.length + ' matches' : ''}
      </small>
      {actionMode ? (
        <div className="ws-find-list project-hits">
          {choices.length === 0 && <p>No matching actions.</p>}
          {choices.map((choice, i) => (
            <button
              type="button"
              className={index === i ? 'is-active' : ''}
              aria-disabled={!!choice.reason}
              key={choice.entry ?? choice.id}
              onClick={() => act(choice)}
            >
              <span className="ws-row">
                <strong>{choice.label}</strong>
                <kbd>{choice.keys}</kbd>
              </span>
              {choice.title && <span className="hit-excerpt">{choice.title}</span>}
              {choice.reason && <small>{choice.reason}</small>}
            </button>
          ))}
        </div>
      ) : (
        <>
          <div className="ws-find-list project-hits" aria-live="polite">
            {error ? (
              <p role="alert">{error}</p>
            ) : rebuild ? (
              'Rebuilding index…'
            ) : pending ? (
              'Searching…'
            ) : hits.length ? (
              hits.map((hit, i) => (
                <button
                  type="button"
                  className={index === i ? 'is-active' : ''}
                  key={hit.kind + '/' + hit.id}
                  onClick={() => choose(hit)}
                >
                  <span className="ws-row">
                    <strong>{hit.title}</strong>
                    <small>{hit.kind}</small>
                  </span>
                  <span className="hit-excerpt">{hit.excerpt}</span>
                </button>
              ))
            ) : text.trim() ? (
              'No matching items.'
            ) : (
              'Search this project with ↑ ↓ and press Enter to open a match.'
            )}
          </div>
          <div className="ws-actions">
            <button className="ws-btn" disabled={rebuild} onClick={rebuildIndex}>
              Rebuild index
            </button>
          </div>
        </>
      )}
    </div>
  )
}
