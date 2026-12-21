import { useState } from 'react'
import {
  bindings,
  commandIds,
  composingText,
  defaults,
  labelOf,
  mac,
  saveBindings,
  effectiveKeys,
  shortcut,
  type Id,
} from './menus'
import { captureKey, bindingIssue, commandArea, showKey, type Keys } from './shortcuts'
import { sendMode } from './reading'

export function ShortcutSettings() {
  const overrides = bindings.useValue()
  const [query, filter] = useState('')
  const [recording, capture] = useState<Id>()
  const [pending, propose] = useState<{ id: Id; key: string }>()
  const [message, report] = useState('')
  const [busy, saving] = useState(false)
  const mode = sendMode.useValue()
  const results = commandIds.filter((id) =>
    [labelOf(id), shortcut(id), commandArea(id)].join(' ').toLowerCase().includes(query.trim().toLowerCase()),
  )
  function cancel() {
    capture(undefined)
    propose(undefined)
    report('')
  }
  async function save(next: Keys) {
    saving(true)
    const error = await saveBindings(next)
    saving(false)
    if (!error) cancel()
    report(error || 'Shortcuts saved on this computer.')
  }
  return (
    <div className="dialog-stack">
      <input
        data-pref
        type="search"
        aria-label="Filter commands"
        placeholder="Find command or key…"
        value={query}
        onChange={(e) => {
          cancel()
          filter(e.target.value)
        }}
      />
      <small role="status">
        {(!recording && message) ||
          (mac
            ? '⌘ Command · ⌥ Option · ⇧ Shift'
            : 'Ctrl, Alt and Shift modify a shortcut. Esc cancels recording.')}
      </small>
      <button className="ws-btn" disabled={busy} onClick={() => save({})}>
        Reset all shortcuts
      </button>
      {!results.length && <p>No matching commands.</p>}
      {results.map((id) => {
        const label = labelOf(id)
        const active = recording === id
        const change = pending?.id === id ? pending : undefined
        const reset = () => {
          const next = { ...overrides }
          delete next[id]
          void save(next)
        }
        return (
          <div key={id} className="key-choice">
            <strong>
              {label} · {shortcut(id) || 'Unassigned'}
            </strong>
            <small>
              {commandArea(id)} · {overrides[id] === undefined ? 'Default' : 'This computer'} · Default{' '}
              {showKey(defaults[id], mac) || 'none'}
            </small>
            <div className="ws-actions">
              <button
                type="button"
                className="ws-btn"
                aria-label={'Record ' + label}
                disabled={busy}
                data-capturing={active ? true : undefined}
                onClick={() => {
                  cancel()
                  if (!active) capture(id)
                }}
                onKeyDown={(e) => {
                  if (!active) return
                  if (e.key === 'Tab') {
                    cancel()
                    return
                  }
                  e.preventDefault()
                  e.stopPropagation()
                  if (composingText(e.nativeEvent) || e.repeat) return
                  if (e.key === 'Escape') {
                    cancel()
                    return
                  }
                  const key = captureKey(e.nativeEvent, mac)
                  if (key === undefined) return
                  const problem = key
                    ? bindingIssue(id, key, effectiveKeys(), mode, labelOf)
                    : 'This key is reserved. Use a modified letter or F6–F9.'
                  if (problem) {
                    report(problem)
                    return
                  }
                  report('')
                  capture(undefined)
                  propose({ id, key })
                }}
              >
                {active ? 'Press keys · Esc cancels' : 'Record'}
              </button>
              <button
                className="ws-btn"
                disabled={busy || !shortcut(id)}
                aria-label={'Clear ' + label}
                onClick={() => save({ ...overrides, [id]: '' })}
              >
                Clear
              </button>
              <button
                className="ws-btn"
                disabled={busy || overrides[id] === undefined}
                aria-label={'Reset ' + label}
                onClick={reset}
              >
                Reset
              </button>
            </div>
            {active && message && <small role="alert">{message}</small>}
            {change && (
              <div className="ws-actions">
                <button
                  className="ws-btn primary"
                  disabled={busy}
                  onClick={() => save({ ...overrides, [id]: change.key })}
                >
                  Apply {showKey(change.key, mac)}
                </button>
                <button className="ws-btn" disabled={busy} onClick={cancel}>
                  Cancel
                </button>
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
