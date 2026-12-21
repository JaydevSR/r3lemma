import { useEffect, useState, useRef } from 'react'
import { Check, LockKeyhole } from 'lucide-react'
import { Match, SearchField, useResults } from './Find'
import { desktop, type Hit } from './platform/desktop'
import { runChoice, type ActionChoice } from './desktop/menus'

export type DiscussionHit = Hit & { turnId: string; quote: string }
export function ProjectSearch({
  id,
  open,
  discussions,
  go,
  actions = [],
  close,
  unavailable,
  current,
  available,
}: {
  id: string
  open: (id: string) => void
  discussions?: (query: string) => DiscussionHit[]
  go?: (turnId: string, quote: string) => void
  actions?: ActionChoice[]
  close?: () => void
  unavailable: (message: string) => void
  current?: string
  available?: (id: string, turn: boolean) => boolean
}) {
  const [text, setText] = useState('')
  const [mode, setMode] = useState<'project' | 'actions' | 'literal'>(id ? 'project' : 'actions')
  const actionMode = mode === 'actions' || (mode !== 'literal' && text.startsWith('>'))
  const used = useRef(false)
  const query = text.replace(/^>/, '').trim().toLowerCase()
  const choices = actions
    .filter((a) =>
      query
        .split(/\s+/)
        .every((word) => [a.label, a.aliases, a.title, a.keys].join(' ').toLowerCase().includes(word)),
    )
    .sort(
      (a, b) => Number(b.label.toLowerCase().startsWith(query)) - Number(a.label.toLowerCase().startsWith(query)),
    )
  function act(choice: ActionChoice) {
    if (used.current || choice.reason) return
    used.current = true
    close?.()
    runChoice(choice, id, unavailable)
  }
  const [hits, setHits] = useState<(Hit | DiscussionHit)[]>([])
  function choose(hit: Hit | DiscussionHit) {
    if (available && !available(hit.id, 'turnId' in hit)) {
      setError('This result is no longer available. Search again to refresh the list.')
      setHits([])
      return
    }
    if ('turnId' in hit) go?.(hit.turnId, hit.quote)
    else open(hit.id)
  }
  const total = actionMode ? choices.length : hits.length
  const results = useResults(
    total,
    (i) => {
      if (actionMode) act(choices[i])
      else choose(hits[i])
    },
    mode + '/' + text,
  )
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
    if (actionMode !== (next === 'actions')) reset(text)
    results.input.current?.focus()
  }
  function reset(value: string) {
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
    <div className="dialog-stack search-layout">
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
      <SearchField
        results={results}
        label={id ? 'Find in project' : 'Find actions'}
        query={text}
        hint={actionMode ? 'What do you want to do?' : 'Find a phrase, task or author · > for actions'}
        change={(value) => {
          if (mode === 'literal' && !value.startsWith('>')) setMode('project')
          reset(value)
        }}
      />
      <small role="status" aria-atomic="true">
        {actionMode
          ? total + (total === 1 ? ' action' : ' actions')
          : rebuild
            ? 'Rebuilding index…'
            : pending
              ? 'Searching…'
              : error
                ? 'Search unavailable'
                : text.trim()
                  ? total + (total === 1 ? ' match' : ' matches')
                  : 'Type > to search actions.'}
      </small>
      {actionMode ? (
        <div className="ws-find-list project-hits" {...results.list} aria-label={total ? 'Actions' : undefined}>
          {choices.length === 0 && <p>No matching actions.</p>}
          {choices.map((choice, i) => (
            <button
              {...results.option(i)}
              aria-current={choice.current ? 'page' : undefined}
              aria-disabled={!!choice.reason}
              aria-describedby={choice.reason ? 'disabled-action-' + i : undefined}
              key={choice.entry ?? choice.id}
            >
              <span className="ws-row">
                {choice.current && <Check size={16} aria-label="Current" />}
                <strong>
                  <Match text={choice.label} query={query} />
                </strong>
                {choice.keys && <kbd>{choice.keys}</kbd>}
              </span>
              {choice.title && (
                <span className="hit-excerpt">
                  <Match text={choice.title} query={query} />
                </span>
              )}
              {choice.reason && (
                <small className="unavailable-action" id={'disabled-action-' + i}>
                  <LockKeyhole size={14} aria-hidden />
                  {choice.reason}
                </small>
              )}
            </button>
          ))}
        </div>
      ) : (
        <>
          <div
            className="ws-find-list project-hits"
            {...results.list}
            aria-label={total ? 'Project results' : undefined}
          >
            {error ? (
              <p role="alert">{error}</p>
            ) : rebuild || pending ? null : hits.length ? (
              hits.map((hit, i) => (
                <button
                  {...results.option(i)}
                  aria-current={hit.id === current ? 'location' : undefined}
                  key={hit.kind + '/' + hit.id}
                >
                  <span className="ws-row">
                    {current === hit.id && <Check size={16} aria-label="Current" />}
                    <strong>
                      <Match text={hit.title} query={text} />
                    </strong>
                    <small>{hit.kind}</small>
                  </span>
                  {hit.excerpt && hit.excerpt !== hit.title && (
                    <span className="hit-excerpt">
                      <Match text={hit.excerpt} query={text} />
                    </span>
                  )}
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
