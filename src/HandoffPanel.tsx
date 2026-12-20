import { useState } from 'react'
import type { Item, Project } from './model'
import type { Concern } from './impact'
import { desktop } from './platform/desktop'
import { selection, selectedSections, type Handoff } from './handoff'
import { usePresentation } from './desktop/Presentation'
export function HandoffPanel({
  item,
  project,
  list,
  revision,
  pending,
}: {
  item: Item
  project: Project
  list: Concern[]
  revision: number
  pending: boolean
}) {
  const [version, select] = useState('')
  const present = usePresentation()
  const [chosen, set] = useState(new Map<number, string>())
  const [message, tell] = useState('')
  const [preview, show] = useState<{ key: string; html: string }>()
  const [busy, wait] = useState(false)
  const data = selection(item, project, list, version)
  const record: Handoff = {
    id: project.id,
    revision,
    finding: item.id,
    title: item.title,
    sections: selectedSections(data, chosen),
  }
  const key = JSON.stringify(record)
  const current = preview?.key === key ? preview.html : undefined
  async function render(save: boolean) {
    wait(true)
    tell('')
    try {
      if (save && current) {
        const path = await desktop.chooseHandoff()
        if (!path) return
        await desktop.handoff(record, path, current)
        tell('Saved offline review.')
      } else show({ key, html: await desktop.handoff(record) })
    } catch (error) {
      tell(String(error))
    } finally {
      wait(false)
    }
  }
  return (
    <details className="review-box">
      <summary>Export offline review</summary>
      <fieldset disabled={busy || pending}>
        <select
          aria-label="Finding revision"
          value={version}
          onChange={(e) => {
            select(e.target.value)
            set(new Map())
            show(undefined)
          }}
        >
          <option value="">Current revision</option>
          {item.history
            .filter((e) => e.assessment)
            .map((e) => (
              <option key={e.id} value={e.id}>
                Before {new Date(e.created).toLocaleString()}
              </option>
            ))}
        </select>
        <small>
          Check the wording for private details. Choose and trim optional excerpts below. File contents stay
          on this computer.
        </small>
        {data.optional.map(([heading, text], i) => (
          <div key={i}>
            <label className="ws-choice" style={{ display: 'flex' }}>
              <input
                type="checkbox"
                checked={chosen.has(i)}
                onChange={(e) => {
                  const next = new Map(chosen)
                  if (e.target.checked) next.set(i, text)
                  else next.delete(i)
                  show(undefined)
                  set(next)
                }}
              />
              {heading} · {text.slice(0, 55)}
            </label>
            {chosen.has(i) && (
              <textarea
                aria-label={'Excerpt ' + (i + 1)}
                value={chosen.get(i)}
                onChange={(e) => {
                  show(undefined)
                  set(new Map(chosen).set(i, e.target.value))
                }}
              />
            )}
          </div>
        ))}
        <button className="ins-button" onClick={() => render(false)}>
          Preview HTML
        </button>
        {current ? (
          <>
            <iframe
              style={{ width: '100%', height: 385, background: 'white' }}
              title="Offline review preview"
              sandbox=""
              srcDoc={current}
            />
            <p>
              Inspect every word before presenting. Included text can disclose private details. This covers
              the app view only. Other windows, native menus and system notifications can still appear on a
              shared screen.
            </p>
            <button
              type="button"
              className="ins-button"
              onClick={(e) => present({ html: current, trigger: e.currentTarget })}
            >
              Present
            </button>
            <button className="ins-button ins-primary" onClick={() => render(true)}>
              Save HTML…
            </button>
          </>
        ) : (
          preview && <small>Selection changed. Prepare another preview.</small>
        )}
        {message && <p role="status">{message}</p>}
      </fieldset>
    </details>
  )
}
