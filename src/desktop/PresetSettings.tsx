import { useLayoutEffect, useRef, useState } from 'react'
import { display, previewDisplay, standard, type Display } from './layout'
import { labelOf } from './menus'
import {
  personal,
  builtins,
  validName,
  sameName,
  portableName,
  readPortable,
  type NamedDisplay,
  type PersonalDisplay,
} from './presets'
import { desktop } from '../platform/desktop'

const describe = (v: Display) => ({
  'Reading size': v.size + ' px',
  'Column width': v.width + ' px',
  Contrast: v.contrast ? 'Strong' : 'Standard',
  Appearance: v.theme,
  'Preferred pane': v.pane + ' px',
  Rows: v.compact ? 'Compact' : 'Comfortable',
  Folders: v.folders ? 'Visible' : 'Matching names only',
  'In More': v.more.map(labelOf).join(', ') || 'None',
})

export function DisplayChanges({ before, after }: { before: Display; after: Display }) {
  const was = describe(before),
    now = describe(after)
  return (
    <dl className="display-diff">
      {(Object.keys(was) as (keyof typeof was)[]).map((key) => (
        <div key={key} data-changed={was[key] !== now[key] || undefined}>
          <dt>{key}</dt>
          <dd>
            {was[key] !== now[key] && <>{was[key]} → </>}
            {now[key]}
          </dd>
        </div>
      ))}
    </dl>
  )
}
export function PresetSettings() {
  const current = display.useValue()
  const copies = personal.useValue()
  const all = [...builtins, ...copies]
  const [picked, choose] = useState('Reading')
  const [name, edit] = useState('')
  const [message, report] = useState('')
  const [preview, show] = useState(false)
  const [transfer, open] = useState<'export' | 'import'>()
  const selected = all.find((p) => p.name === picked) ?? all[0]
  const custom = copies.find((p) => p.name === picked)
  const trigger = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => () => previewDisplay(), [])
  function cancel() {
    previewDisplay()
    show(false)
    trigger.current?.focus({ preventScroll: true })
  }
  function select(key: string) {
    cancel()
    choose(key)
    edit('')
    report('')
  }
  function save(list: PersonalDisplay[], next: string) {
    const error = personal.save(list)
    if (error) {
      report(error)
      return
    }
    select(next)
    report('Personal presets saved on this computer.')
  }
  function store(action: 'new' | 'duplicate' | 'rename') {
    const title = name.trim()
    if (!validName(title)) {
      report('Enter a name of 1–48 characters without angle brackets.')
      return
    }
    if (all.some((p) => sameName(p.name, title) && !(action === 'rename' && p === custom))) {
      report('A preset already uses this name. Choose a different name.')
      return
    }
    const values = action === 'new' ? current : selected.values
    save(
      action === 'rename'
        ? copies.map((p) => (p === custom ? { ...p, name: title } : p))
        : [...copies, { name: title, values, original: values }],
      title,
    )
  }
  function apply(values: Display) {
    const error = display.save(values)
    if (!error) cancel()
    report(error || 'Layout applied on this computer.')
  }
  if (transfer)
    return (
      <Transfer
        mode={transfer}
        preset={selected}
        close={(message, next) => {
          select(next ?? picked)
          open(undefined)
          report(message)
        }}
      />
    )
  return (
    <div className="dialog-stack">
      <label className="ws-field">
        Display preset
        <select data-pref aria-label="Display preset" value={picked} onChange={(e) => select(e.target.value)}>
          {all.map((p) => (
            <option key={p.name} value={p.name}>
              {p.name}
              {builtins.includes(p) ? ' · Built-in' : ''}
            </option>
          ))}
        </select>
      </label>
      <small>
        {custom
          ? 'Your saved display settings.'
          : picked === 'Reading'
            ? 'Larger type with fewer sidebar controls.'
            : picked === 'Writing'
              ? 'A wider column with compact project rows.'
              : 'High contrast and extra room for tables and project folders.'}{' '}
        Drafts, model settings and shortcuts stay as they are.
      </small>
      <DisplayChanges before={current} after={selected.values} />
      <div className="ws-actions">
        <button
          ref={trigger}
          className="ws-btn"
          onClick={() => {
            report('')
            previewDisplay(selected.values)
            show(true)
          }}
        >
          Preview layout
        </button>
        {preview && (
          <button className="ws-btn" onClick={cancel}>
            Cancel layout preview
          </button>
        )}
        <button className="ws-btn primary" onClick={() => apply(selected.values)}>
          Apply preset
        </button>
      </div>
      {preview && <strong role="status">Previewing {picked} in this window</strong>}
      <button className="ws-btn" onClick={() => apply(standard)}>
        Reset display to defaults
      </button>
      <p role="status">{message}</p>
      {!preview && (
        <>
          <div className="ws-actions">
            <button className="ws-btn" onClick={() => open('export')}>
              Export preset
            </button>
            <button className="ws-btn" onClick={() => open('import')}>
              Import preset
            </button>
          </div>
          <label className="ws-field">
            Preset name
            <input
              value={name}
              maxLength={48}
              onChange={(e) => edit(e.target.value)}
              placeholder="My arrangement"
            />
          </label>
          <div className="ws-actions">
            <button className="ws-btn" onClick={() => store('new')}>
              Save current view
            </button>
            <button className="ws-btn" onClick={() => store('duplicate')}>
              Duplicate preset
            </button>
            {custom && (
              <>
                <button className="ws-btn" onClick={() => store('rename')}>
                  Rename preset
                </button>
                <button
                  className="ws-btn"
                  onClick={() =>
                    save(
                      copies.map((p) => (p === custom ? { ...p, values: current } : p)),
                      picked,
                    )
                  }
                >
                  Update from current view
                </button>
                <button
                  className="ws-btn"
                  onClick={() =>
                    save(
                      copies.map((p) => (p === custom ? { ...p, values: p.original } : p)),
                      picked,
                    )
                  }
                >
                  Reset copy
                </button>
                <button
                  className="ws-btn"
                  onClick={() =>
                    save(
                      copies.filter((p) => p !== custom),
                      'Reading',
                    )
                  }
                >
                  Delete preset
                </button>
              </>
            )}
          </div>
        </>
      )}
    </div>
  )
}

function Transfer({
  mode,
  preset,
  close,
}: {
  mode: 'export' | 'import'
  preset: NamedDisplay
  close: (message: string, next?: string) => void
}) {
  const writing = mode === 'export'
  const copies = personal.useValue()
  const current = display.useValue()
  const [file, path] = useState('')
  const [loaded, show] = useState<NamedDisplay>()
  const [name, edit] = useState(preset.name)
  const [problem, warn] = useState('')
  const [busy, wait] = useState(false)
  const [preview, sample] = useState(false)
  const alive = useRef(false)
  const input = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => {
    alive.current = true
    input.current?.focus()
    return () => {
      alive.current = false
      previewDisplay()
    }
  }, [])
  const title = name.trim()
  const conflict = copies.find((p) => sameName(p.name, title))
  const builtin = builtins.some((p) => sameName(p.name, title))
  const valid = portableName(title)
  function view(values?: Display) {
    previewDisplay(values)
    sample(!!values)
  }
  async function act(task: () => Promise<void>) {
    wait(true)
    warn('')
    try {
      await task()
    } catch (e) {
      if (alive.current) warn(String(e))
    } finally {
      if (alive.current) wait(false)
    }
  }
  function store() {
    if (!loaded || !valid || builtin) return
    const copy = { name: title, values: loaded.values, original: loaded.values }
    const error = personal.save(conflict ? copies.map((c) => (c === conflict ? copy : c)) : [...copies, copy])
    view()
    if (error) warn(error)
    else close('Preset saved. Apply it separately to change this window.', title)
  }
  function update(next: string) {
    path(next)
    show(undefined)
    view()
    warn('')
  }
  return (
    <div className="dialog-stack">
      <strong>{writing ? 'Export one display preset' : 'Import one display preset'}</strong>
      <small>
        Version 1 · Local JSON up to 4 KiB. Only the name and display choices travel. Check that the name is safe to
        share.
      </small>
      <fieldset className="dialog-stack" disabled={busy}>
        <label className="ws-field">
          {writing ? 'Output JSON file' : 'Preset JSON file'}
          <input ref={input} value={file} onChange={(e) => update(e.target.value)} />
        </label>
        <div className="ws-actions">
          <button
            className="ws-btn"
            onClick={() =>
              act(async () => {
                const next = await desktop.choosePreset(writing)
                if (next && alive.current) update(next)
              })
            }
          >
            Browse
          </button>
          {!writing && (
            <button
              className="ws-btn"
              disabled={!file.trim()}
              onClick={() =>
                act(async () => {
                  view()
                  show(undefined)
                  const incoming = readPortable(await desktop.readPreset(file.trim()))
                  if (!alive.current) return
                  show(incoming)
                  edit(incoming.name)
                })
              }
            >
              Inspect preset
            </button>
          )}
        </div>
        {(loaded || writing) && (
          <>
            <label className="ws-field">
              {writing ? 'Name in file' : 'Name for this computer'}
              <input value={name} onChange={(e) => edit(e.target.value)} maxLength={48} />
            </label>
            {!valid && (
              <p role="alert">
                Use a simple name of 1–48 characters without path separators, colons or angle brackets.
              </p>
            )}
          </>
        )}
        {writing ? (
          <>
            <DisplayChanges before={current} after={preset.values} />
            <pre className="ws-quote" tabIndex={0}>
              {JSON.stringify({ version: 1, name: title, values: preset.values }, null, 2)}
            </pre>
            <button
              className="ws-btn primary"
              disabled={!file.trim() || !valid}
              onClick={() =>
                act(async () => {
                  await desktop.writePreset(file.trim(), { name: title, values: preset.values })
                  if (alive.current) close('Preset exported.')
                })
              }
            >
              Save preset file
            </button>
          </>
        ) : (
          loaded && (
            <>
              <DisplayChanges before={current} after={loaded.values} />
              {builtin && <small>Built-in names are reserved. Choose another name to save a copy.</small>}
              {conflict && (
                <>
                  <small>This name already exists. Replace the personal preset or choose another name.</small>
                  <strong>Changes to the saved copy</strong>
                  <DisplayChanges before={conflict.values} after={loaded.values} />
                </>
              )}
              <div className="ws-actions">
                <button className="ws-btn" onClick={() => view(preview ? undefined : loaded.values)}>
                  {preview ? 'Cancel imported preview' : 'Preview imported layout'}
                </button>
                <button className="ws-btn" disabled={builtin || !valid} onClick={store}>
                  {conflict ? 'Replace personal preset' : 'Store preset'}
                </button>
                <button
                  className="ws-btn primary"
                  onClick={() => {
                    const error = display.save(loaded.values)
                    view()
                    if (error) warn(error)
                    else close('Display applied. Saved presets are unchanged.')
                  }}
                >
                  Apply display only
                </button>
              </div>
            </>
          )
        )}
        {problem && <p role="alert">{problem}</p>}
        <button className="ws-btn" onClick={() => close('')}>
          {writing ? 'Cancel export' : 'Cancel import'}
        </button>
      </fieldset>
    </div>
  )
}
