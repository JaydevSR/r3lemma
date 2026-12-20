import { useState } from 'react'
import { display, updateDisplay, reopen, secondary, standard, type Display } from './layout'
import { labelOf } from './menus'

export function LayoutSettings({ project }: { project?: { id: string; title: string } }) {
  const v = display.useValue()
  const positions = reopen.useValue()
  const [message, report] = useState('')
  function update(patch: Partial<Display>) {
    report(updateDisplay(patch))
  }
  return (
    <div className="dialog-stack">
      <strong>Projects pane</strong>
      <label className="ws-field">
        Row density
        <select
          data-pref
          value={v.compact ? 'compact' : 'comfortable'}
          onChange={(e) => update({ compact: e.target.value === 'compact' })}
        >
          <option value="comfortable">Comfortable</option>
          <option value="compact">Compact</option>
        </select>
      </label>
      <label className="ws-choice">
        <input type="checkbox" checked={v.folders} onChange={(e) => update({ folders: e.target.checked })} />
        Show folders
      </label>
      <small>Projects with matching names always show their folders.</small>
      <strong>Move to More</strong>
      {secondary.map((id) => (
        <label key={id} className="ws-choice">
          <input
            type="checkbox"
            checked={v.more.includes(id)}
            onChange={(e) =>
              update({ more: e.target.checked ? [...v.more, id] : v.more.filter((other) => other !== id) })
            }
          />
          {labelOf(id)}
        </label>
      ))}
      <button
        className="ws-btn"
        onClick={() => update({ compact: false, folders: true, more: [], pane: standard.pane })}
      >
        Reset sidebar
      </button>
      {project && (
        <>
          <strong>{project.title} · This computer</strong>
          <label className="ws-choice">
            <input
              type="checkbox"
              checked={!!positions[project.id]}
              onChange={(e) => {
                const next = { ...positions }
                if (e.target.checked) next[project.id] = { tab: 0 }
                else delete next[project.id]
                report(reopen.save(next))
              }}
            />
            Remember last view
          </label>
          <small>Reopen this project at its last view. Dialogs stay closed.</small>
        </>
      )}
      {message && <p role="alert">{message}</p>}
    </div>
  )
}
