import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { Search } from 'lucide-react'
import { Modal } from '../Dialogs'
import { RoleDefaults } from '../RoleDefaults'
import { useProviders } from '../model-picker/choices'
import { commands, settingsIndex, modifier, bindingError, effectiveKeys, type SettingsPage } from './menus'
import { ShortcutSettings } from './ShortcutSettings'
import { LayoutSettings } from './LayoutSettings'
import { PresetSettings } from './PresetSettings'
import { AlertSettings } from './Alerts'
import { display, updateDisplay } from './layout'
import { reading, sendMode, sizes, widths, type Reading } from './reading'
import type { SendMode } from '../conversation/sendKeys'
import './settings.css'

function ReadingOptions() {
  const { size, width, contrast } = display.useValue()
  const saved: Reading = { size, width, contrast }
  const [values, set] = useState(saved)
  const [message, report] = useState('')
  function update(patch: Partial<Reading>) {
    report('')
    set({ ...values, ...patch })
  }
  function apply(next: Reading) {
    const error = updateDisplay(next)
    if (!error) set(next)
    report(error || 'Reading settings saved on this device.')
  }
  return (
    <div className="dialog-stack">
      <div className="setting-fields">
        <label className="ws-field">
          Reading size
          <select
            data-pref
            value={values.size}
            onChange={(e) => update({ size: Number(e.target.value) as Reading['size'] })}
          >
            {sizes.map((size) => (
              <option key={size} value={size}>
                {size} px{size === 15 ? ' · Default' : ''}
              </option>
            ))}
          </select>
        </label>
        <label className="ws-field">
          Column width
          <select
            value={values.width}
            onChange={(e) => update({ width: Number(e.target.value) as Reading['width'] })}
          >
            {widths.map((width, i) => (
              <option key={width} value={width}>
                {['Narrow', 'Default', 'Wide', 'Widest'][i]} · {width} px
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="ws-choice">
        <input
          type="checkbox"
          checked={values.contrast}
          onChange={(e) => update({ contrast: e.target.checked })}
        />
        Stronger contrast
      </label>
      <div
        className="reading-preview"
        data-contrast={values.contrast}
        style={{ fontSize: values.size, width: Math.min(100, values.width / 9) + '%' }}
      >
        At the same system size, <mark>the time step</mark> still changes the result.
        <p>ΔQ = 1.06000 − 1.01250 = 0.04750</p>
        <pre>{'L    h         Q\n10   0.0125    1.05625\n80   0.1000    1.06000'}</pre>
      </div>
      <small>Preview only. The column fits the available window. Answers and evidence use this size.</small>
      <div className="ws-actions">
        <button className="ws-btn" onClick={() => apply(reading.fallback)}>
          Reset reading
        </button>
        <button
          className="ws-btn"
          onClick={() => {
            set(saved)
            report('')
          }}
        >
          Cancel preview
        </button>
        <button className="ws-btn primary" onClick={() => apply(values)}>
          Apply reading
        </button>
      </div>
      <small role="status">{message}</small>
    </div>
  )
}

function SendingOptions() {
  const current = sendMode.useValue()
  const [error, warn] = useState('')
  const save = (value: SendMode) => warn(bindingError(effectiveKeys(), value) || sendMode.save(value))
  return (
    <div className="dialog-stack">
      <label className="ws-field">
        Send shortcut
        <select data-pref value={current} onChange={(e) => save(e.target.value as SendMode)}>
          <option value="enter">Enter sends</option>
          <option value="multiline">{modifier}Enter for multiline questions</option>
          <option value="modifier">{modifier}Enter for all questions</option>
        </select>
      </label>
      <small>
        Shift+Enter always starts a new line. A line that wraps without a line break counts as one line.
      </small>
      <button className="ws-btn" onClick={() => save(sendMode.fallback)}>
        Reset send shortcut
      </button>
      {error && <p role="alert">{error}</p>}
    </div>
  )
}

export function readingStyle(value: Reading) {
  return { '--reading-size': value.size + 'px', '--reading-width': value.width + 'px' } as CSSProperties
}

export function WorkspaceSettings({
  initial,
  project,
  close,
  providers,
}: {
  initial: SettingsPage
  project?: { id: string; title: string }
  close: () => void
  providers: () => void
}) {
  const [section, show] = useState(initial)
  const [query, search] = useState('')
  const content = useRef<HTMLDivElement>(null)
  const statuses = useProviders()
  const results = (Object.keys(settingsIndex) as SettingsPage[]).filter((key) =>
    query
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .every((word) => (commands[key][0] + ' ' + settingsIndex[key]).toLowerCase().includes(word)),
  )
  function visit(key: SettingsPage) {
    if (key === 'settings') {
      providers()
      return
    }
    search('')
    show(key)
    requestAnimationFrame(() => content.current?.querySelector<HTMLElement>('[data-pref],summary')?.focus())
  }
  useLayoutEffect(() => {
    if (initial !== 'preferences') content.current?.querySelector<HTMLElement>('[data-pref],summary')?.focus()
  }, [initial])
  return (
    <Modal title="Settings" close={close}>
      <div className="dialog-stack">
        <label className="quicksearch">
          <Search size={16} />
          <input
            data-focus={initial === 'preferences' ? true : undefined}
            type="search"
            aria-label="Search settings"
            value={query}
            placeholder="Search settings…"
            onChange={(e) => search(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return
              if (e.key === 'Escape' && query) {
                e.preventDefault()
                search('')
              }
              if (e.key === 'Enter' && results.length) {
                e.preventDefault()
                visit(results[0])
              }
            }}
          />
        </label>
        <div className="settings-layout">
          <nav aria-label="Settings sections">
            {results.map((key) => (
              <button
                className="ws-btn"
                key={key}
                aria-current={section === key ? 'page' : undefined}
                onClick={() => visit(key)}
              >
                {commands[key][0].replace('…', '')}
              </button>
            ))}
            {!results.length && <p role="status">No matching settings.</p>}
          </nav>
          <div ref={content} className="setting-content" key={section}>
            {section === 'preferences' && (
              <>
                <strong>On this computer</strong>
                <p>
                  Choose a section to customize your workspace. Model defaults can also apply to just the open
                  project.
                </p>
              </>
            )}
            {section === 'reading' && <ReadingOptions />}
            {section === 'sending' && <SendingOptions />}
            {section === 'shortcuts' && <ShortcutSettings />}
            {section === 'layout' && <LayoutSettings project={project} />}
            {section === 'presets' && <PresetSettings />}
            {section === 'alerts' && <AlertSettings />}
            {section === 'models' && <RoleDefaults project={project} providers={statuses ?? []} expanded />}
          </div>
        </div>
      </div>
    </Modal>
  )
}
