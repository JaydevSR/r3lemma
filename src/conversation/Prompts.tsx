import { usePaneFocus } from '../usePaneFocus'
import { useRef, useState } from 'react'
import { Plus } from 'lucide-react'
import { Match, SearchField, useResults } from '../Find'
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
  const [query, filter] = useState('')
  const [discard, askDiscard] = useState(false)
  const focusPane = usePaneFocus()
  const visible = list.filter((t) => (t.name + ' /' + t.slug).toLowerCase().includes(query.trim().toLowerCase()))
  const current = list.find((t) => t.id === picked) ?? list[0]
  const own = personal.some((p) => p.id === current.id)
  const [problem, warn] = useState('')
  const [editing, edit] = useState<Template>()
  const results = useResults(
    editing ? 0 : visible.length,
    (i) => change(visible[i].id),
    query,
    editing
      ? 0
      : Math.max(
          0,
          visible.findIndex((t) => t.id === current.id),
        ),
  )
  const [remove, confirm] = useState(false)
  const promptText = useRef<HTMLTextAreaElement>(null)
  const deleteButton = useRef<HTMLButtonElement>(null)
  const previous = useRef<HTMLElement>(undefined)
  const [fields, fill] = useState(new Map<string, string>())
  const { rendered, unresolved, malformed, fields: labels } = renderPrompt(current.text, fields)
  function change(id: string) {
    select(id)
    filter('')
    askDiscard(false)
    warn('')
    edit(undefined)
    confirm(false)
    fill(new Map())
    if (editing || remove) focusPane(() => results.input.current?.focus())
  }
  function update(key: string, value: string, omit = false) {
    const next = new Map(fields)
    if (!omit && !value.trim()) next.delete(key)
    else next.set(key, value)
    fill(next)
  }
  function save(t: Template) {
    const name = t.name.trim()
    askDiscard(false)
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
  const selected =
    source.id && source.question.startsWith('/') ? '' : source.question.slice(source.start, source.end)
  return (
    <Modal
      title="Research prompts"
      close={() => {
        if (editing) {
          if (!discard && document.activeElement instanceof HTMLElement) previous.current = document.activeElement
          askDiscard(true)
        } else close()
      }}
    >
      <div className="prompt-space" data-unsubmitted={!!editing}>
        {editing ? (
          <form
            className="dialog-stack prompt-editor"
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
                ref={promptText}
                rows={7}
                maxLength={16000}
                value={editing.text}
                onChange={(e) => edit({ ...editing, text: e.target.value })}
              />
            </label>
            <small>
              Plain text on this computer. Use a field such as {'{{units}}'} or {'{{quote}}'} to ask for a value
              when inserting.
            </small>
            {problem && <p role="alert">{problem}</p>}
            {discard && (
              <div role="alert" className="dialog-stack">
                <strong>Discard unsaved prompt edits?</strong>
                <div className="ws-actions">
                  <button
                    autoFocus
                    type="button"
                    className="ws-btn"
                    onClick={() => {
                      askDiscard(false)
                      focusPane(() => {
                        const target = previous.current
                        previous.current = undefined
                        if (target?.isConnected) target.focus()
                        else promptText.current?.focus()
                      })
                    }}
                  >
                    Keep editing
                  </button>
                  <button type="button" className="ws-btn danger" onClick={close}>
                    Discard edits
                  </button>
                </div>
              </div>
            )}
            <div className="ws-actions">
              <button type="button" className="ws-btn" onClick={() => change(picked)}>
                Cancel edit
              </button>
              <button className="ws-btn primary">Save prompt</button>
            </div>
          </form>
        ) : (
          <div className="prompt-library">
            <aside className="prompt-index">
              <SearchField
                results={results}
                label="Filter prompts"
                query={query}
                change={filter}
                hint="Find a prompt"
              />
              <small role="status">
                {visible.length
                  ? visible.length + (visible.length === 1 ? ' prompt' : ' prompts')
                  : 'No matching prompts.'}
              </small>
              <div {...results.list} aria-label={visible.length ? 'Prompts' : undefined} className="ws-find-list">
                {visible.map((row, i) => (
                  <button
                    key={row.id}
                    {...results.option(i)}
                    aria-current={row.id === current.id ? 'true' : undefined}
                  >
                    <strong>
                      <Match text={row.name} query={query} />
                    </strong>
                    <small>
                      /{row.slug} · {examples.some((t) => t.id === row.id) ? 'Built-in' : 'Personal'}
                    </small>
                  </button>
                ))}
              </div>
              <button className="ws-btn" onClick={() => edit({ id: uid(), name: '', text: '' })}>
                <Plus size={16} aria-hidden />
                Create prompt
              </button>
            </aside>
            <div className="prompt-detail">
              <div className="prompt-scroll dialog-stack" key={current.id}>
                <div>
                  <small>
                    {own ? 'Saved on this computer' : 'Built-in prompt'} · /{current.slug}
                  </small>
                  <h3>{current.name}</h3>
                </div>
                <div className="ws-actions">
                  <button
                    className="ws-btn compact"
                    onClick={() => edit({ ...current, id: uid(), name: current.name.slice(0, 53) + ' copy' })}
                  >
                    Duplicate prompt
                  </button>
                  {own && (
                    <>
                      <button className="ws-btn compact" onClick={() => edit(current)}>
                        Edit prompt
                      </button>
                      <button
                        ref={deleteButton}
                        className="ws-btn compact danger"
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
                {remove && (
                  <p role="alert">
                    Delete “{current.name}” on this computer? This cannot be undone.{' '}
                    <button
                      className="ws-btn compact quiet"
                      onClick={() => {
                        confirm(false)
                        focusPane(() => deleteButton.current?.focus())
                      }}
                    >
                      Keep prompt
                    </button>
                  </p>
                )}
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
                      <button className="ws-btn compact quiet" onClick={() => update(label, selected)}>
                        Use selected question text
                      </button>
                    )}
                    {source.quote && (
                      <button className="ws-btn compact quiet" onClick={() => update(label, source.quote!)}>
                        Use selected passage
                      </button>
                    )}
                    <button className="ws-btn compact quiet" onClick={() => update(label, '', true)}>
                      {fields.get(label) === '' ? 'Field removed' : 'Remove field'}
                    </button>
                  </div>
                ))}
                <strong>Question after insertion</strong>
                {selected && <small>The inserted text replaces the selected question text. Nothing is sent.</small>}
                <pre className="ws-quote" tabIndex={0}>
                  {source.question.slice(0, source.start)}
                  <mark>{rendered}</mark>
                  {source.question.slice(source.end)}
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
              </div>
              <div className="prompt-submit">
                {problem && <p role="alert">{problem}</p>}
                <div className="ws-actions">
                  <button className="ws-btn" onClick={close}>
                    Cancel
                  </button>
                  <button
                    className="ws-btn primary"
                    disabled={unresolved || !rendered.trim() || remove || !visible.some((t) => t.id === current.id)}
                    onClick={() => insert(rendered)}
                  >
                    Insert prompt
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </Modal>
  )
}
