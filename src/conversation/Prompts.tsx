import { useState } from 'react'
import { Modal } from '../Dialogs'
import { uid } from '../model'
import { templates, examples, promptList, renderPrompt, slashEnabled, type Template } from './templates'

export type PromptSelection = {
  id?: string
  draft: string
  question: string
  start: number
  end: number
  quote?: string
}
export function Prompts({
  source,
  close,
  insert,
}: {
  source: PromptSelection
  close: () => void
  insert: (text: string) => void
}) {
  const personal = templates.useValue()
  const enabled = slashEnabled.useValue()
  const list = promptList(personal)
  const [picked, select] = useState(source.id ?? list[0].id)
  const current = list.find((t) => t.id === picked) ?? list[0]
  const own = personal.some((p) => p.id === current.id)
  const [problem, warn] = useState('')
  const [editing, edit] = useState<Template>()
  const [remove, confirm] = useState(false)
  const [fields, fill] = useState(new Map<string, string>())
  const { rendered, unresolved, malformed, fields: labels } = renderPrompt(current.text, fields)
  function change(id: string) {
    select(id)
    warn('')
    edit(undefined)
    confirm(false)
    fill(new Map())
  }
  function update(key: string, value: string, omit = false) {
    const next = new Map(fields)
    if (!omit && !value.trim()) next.delete(key)
    else next.set(key, value)
    fill(next)
  }
  function save(t: Template) {
    const name = t.name.trim()
    if (!name || !t.text.trim()) {
      warn('Enter a name and prompt text.')
      return
    }
    if (list.some((p) => p.id !== t.id && p.name.toLowerCase() === name.toLowerCase())) {
      warn('That name is in use. Choose another prompt name.')
      return
    }
    if (renderPrompt(t.text, new Map()).malformed) {
      warn('Use matching double braces around each short field name.')
      return
    }
    const error = templates.save([...personal.filter((p) => p.id !== t.id), { id: t.id, name, text: t.text }])
    if (error) {
      warn(error)
      return
    }
    change(t.id)
  }
  const combined = source.question.slice(0, source.start) + rendered + source.question.slice(source.end)
  const selected =
    source.id && source.question.startsWith('/') ? '' : source.question.slice(source.start, source.end)
  return (
    <Modal title="Research prompts" close={close}>
      <div className="dialog-stack" data-unsubmitted={!!editing}>
        {editing ? (
          <form
            className="dialog-stack"
            onSubmit={(e) => {
              e.preventDefault()
              save(editing)
            }}
          >
            <label className="ws-field">
              Prompt name
              <input
                autoFocus
                value={editing.name}
                maxLength={60}
                onChange={(e) => edit({ ...editing, name: e.target.value })}
              />
            </label>
            <label className="ws-field">
              Prompt text
              <textarea
                rows={7}
                maxLength={16000}
                value={editing.text}
                onChange={(e) => edit({ ...editing, text: e.target.value })}
              />
            </label>
            <small>
              Plain text on this computer. Use a field such as {'{{units}}'} or {'{{quote}}'} to ask for a
              value when inserting.
            </small>
            <div className="ws-actions">
              <button type="button" className="ws-btn" onClick={() => change(picked)}>
                Cancel edit
              </button>
              <button className="ws-btn primary">Save prompt</button>
            </div>
          </form>
        ) : (
          <>
            <label className="ws-field">
              Prompt
              <select
                aria-label="Prompt"
                data-focus
                value={current.id}
                onChange={(e) => change(e.target.value)}
              >
                {list.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} · /{t.slug}
                  </option>
                ))}
              </select>
            </label>
            <div className="ws-actions">
              <button className="ws-btn" onClick={() => edit({ id: uid(), name: '', text: '' })}>
                Create prompt
              </button>
              <button
                className="ws-btn"
                onClick={() => edit({ ...current, id: uid(), name: current.name.slice(0, 53) + ' copy' })}
              >
                Duplicate prompt
              </button>
              {own && (
                <>
                  <button className="ws-btn" onClick={() => edit(current)}>
                    Edit prompt
                  </button>
                  <button
                    className="ws-btn"
                    onClick={() => {
                      if (!remove) {
                        confirm(true)
                        return
                      }
                      const error = templates.save(personal.filter((t) => t.id !== current.id))
                      if (error) warn(error)
                      else change(examples[0].id)
                    }}
                  >
                    {remove ? 'Confirm deletion' : 'Delete prompt'}
                  </button>
                </>
              )}
            </div>
            {labels.map((label) => (
              <div key={label}>
                <label className="ws-field">
                  {label || 'Unnamed field'}
                  <textarea
                    rows={2}
                    aria-label={'Value for ' + label}
                    value={fields.get(label) ?? ''}
                    onChange={(e) => update(label, e.target.value)}
                  />
                </label>
                {selected && (
                  <button className="ins-text" onClick={() => update(label, selected)}>
                    Use selected question text
                  </button>
                )}
                {source.quote && (
                  <button className="ins-text" onClick={() => update(label, source.quote!)}>
                    Use selected passage
                  </button>
                )}
                <button className="ins-text" onClick={() => update(label, '', true)}>
                  {fields.get(label) === '' ? 'Field removed' : 'Remove field'}
                </button>
              </div>
            ))}
            <strong>Question after insertion</strong>
            <pre className="ws-quote" tabIndex={0}>
              {combined}
            </pre>
            {unresolved && (
              <small>
                {malformed
                  ? 'Edit the invalid field markers first.'
                  : 'Fill or remove each field shown in double braces.'}
              </small>
            )}
            <label className="ws-choice">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => warn(slashEnabled.save(e.target.checked))}
              />
              Suggest prompts when I type / at the start
            </label>
            <div className="ws-actions">
              <button className="ws-btn" onClick={close}>
                Cancel
              </button>
              <button
                className="ws-btn primary"
                disabled={unresolved || !rendered.trim()}
                onClick={() => insert(rendered)}
              >
                Insert prompt
              </button>
            </div>
          </>
        )}
        {problem && <p role="alert">{problem}</p>}
      </div>
    </Modal>
  )
}
