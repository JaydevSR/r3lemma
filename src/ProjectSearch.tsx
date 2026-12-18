import { useEffect, useState } from 'react'
import { Search } from 'lucide-react'
import { desktop, type Hit } from './platform/desktop'

export function ProjectSearch({ id, open }: { id: string; open: (id: string) => void }) {
  const [text, setText] = useState('')
  const [hits, setHits] = useState<Hit[]>([])
  const [index, setIndex] = useState(0)
  const [pending, setPending] = useState(false)
  const [rebuild, setRebuild] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!text.trim() || rebuild) return
    let active = true
    const timer = setTimeout(async () => {
      try {
        const rows = await desktop.search(id, text)
        if (active) setHits(rows)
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
  }, [text, id, rebuild])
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
      <label className="quicksearch">
        <Search size={16} />
        <input
          data-focus
          autoComplete="off"
          aria-label="Find in project"
          placeholder="Search a phrase, task, author or locator…"
          value={text}
          onChange={(event) => reset(event.target.value)}
          onKeyDown={(event) => {
            if (!hits.length) return
            if (event.key === 'Enter') {
              event.preventDefault()
              open(hits[index].id)
            }
            if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
              event.preventDefault()
              const next = (index + (event.key === 'ArrowDown' ? 1 : -1) + hits.length) % hits.length
              setIndex(next)
              document.querySelectorAll('.project-hits button')[next]?.scrollIntoView({ block: 'nearest' })
            }
          }}
        />
      </label>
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
              key={hit.id}
              onClick={() => open(hit.id)}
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
    </div>
  )
}
