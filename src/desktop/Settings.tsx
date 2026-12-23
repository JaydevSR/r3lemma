import { usePaneFocus } from '../usePaneFocus'
import { RecoverySetting } from '../conversation/Recovery'
import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import {
  Search,
  ChevronLeft,
  X,
  Settings,
  TextCursorInput,
  BookOpen,
  Bell,
  PanelsTopLeft,
  Keyboard,
  SlidersHorizontal,
  Cable,
  Boxes,
} from 'lucide-react'
import { Modal } from '../Dialogs'
import { RoleDefaults } from '../RoleDefaults'
import { useProviders } from '../model-picker/choices'
import {
  commands,
  settingsIndex,
  modifier,
  composingText,
  bindingError,
  effectiveKeys,
  type SettingsPage,
} from './menus'
import { ShortcutSettings } from './ShortcutSettings'
import { LayoutSettings } from './LayoutSettings'
import { PresetSettings } from './PresetSettings'
import { AlertSettings } from './Alerts'
import { display, updateDisplay } from './layout'
import { reading, sendMode, sizes, widths, type Reading } from './reading'
import type { SendMode } from '../conversation/sendKeys'
import './settings.css'

const sectionIcons = {
  preferences: Settings,
  reading: BookOpen,
  sending: TextCursorInput,
  settings: Cable,
  models: Boxes,
  shortcuts: Keyboard,
  layout: PanelsTopLeft,
  presets: SlidersHorizontal,
  alerts: Bell,
}

function ReadingOptions({ theme }: { theme: string }) {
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
    <div className="reading-options">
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
        <label className="ws-choice">
          <input
            type="checkbox"
            checked={values.contrast}
            onChange={(e) => update({ contrast: e.target.checked })}
          />
          Stronger contrast
        </label>
      </div>
      <div className="preview-measure">
        <span>Preview · {values.width} px maximum</span>
        <span aria-hidden>
          <i style={{ width: (100 * values.width) / widths[widths.length - 1] + '%' }} />
        </span>
      </div>
      <div
        className="reading-preview"
        role="region"
        aria-label="Reading preview"
        tabIndex={0}
        data-lapis=""
        data-theme={theme}
        data-contrast={values.contrast}
        style={readingStyle(values)}
      >
        <div>
          At the same system size, <mark>the time step</mark> still changes the result.
          <p tabIndex={0} role="region" aria-label="Equation">
            ΔQ = 1.06000 − 1.01250 = 0.04750
          </p>
          <pre tabIndex={0} role="region" aria-label="Sample table">
            {'L    h         Q\n10   0.0125    1.05625\n80   0.1000    1.06000'}
          </pre>
        </div>
      </div>
      <small role="status">
        {message || 'Answers and evidence fit the available space. Controls keep their size.'}
      </small>
      <div className="ws-actions">
        <button className="ws-btn quiet" onClick={() => apply(reading.fallback)}>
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
      <RecoverySetting />
      {error && <p role="alert">{error}</p>}
    </div>
  )
}

export function readingStyle(value: Reading) {
  return { '--reading-size': value.size + 'px', '--reading-width': value.width + 'px' } as CSSProperties
}

export function WorkspaceSettings({
  initial,
  theme,
  project,
  close,
  providers,
}: {
  theme: string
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
  const searchField = useRef<HTMLInputElement>(null)
  const [detail, openDetail] = useState(initial !== 'preferences')
  const focusPane = usePaneFocus()
  const label = (page: SettingsPage) => commands[page][0].replace('…', '')
  function visit(key: SettingsPage) {
    if (key === 'settings') {
      providers()
      return
    }
    search('')
    openDetail(true)
    show(key)
    focusPane(() => content.current?.querySelector<HTMLElement>('[data-pref],summary')?.focus())
  }
  function back() {
    openDetail(false)
    focusPane(() => searchField.current?.focus())
  }
  useLayoutEffect(() => {
    if (initial !== 'preferences') content.current?.querySelector<HTMLElement>('[data-pref],summary')?.focus()
    const narrow = matchMedia('(max-width: 820px)')
    const update = () => {
      if (narrow.matches) openDetail(!!content.current?.contains(document.activeElement))
    }
    narrow.addEventListener('change', update)
    return () => narrow.removeEventListener('change', update)
  }, [initial])
  const Icon = sectionIcons[section]
  return (
    <Modal title="Settings" close={close}>
      <div className="settings-layout" data-detail={detail}>
        <div className="setting-index dialog-stack">
          <div className="quicksearch">
            <Search size={16} aria-hidden />
            <input
              ref={searchField}
              data-focus={initial === 'preferences' || undefined}
              type="search"
              aria-label="Search settings"
              value={query}
              placeholder="Search settings…"
              onChange={(e) => search(e.target.value)}
              onKeyDown={(e) => {
                if (composingText(e.nativeEvent) || e.repeat || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey)
                  return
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
            {query && (
              <button
                className="ws-icon compact"
                aria-label="Clear settings search"
                onClick={() => {
                  search('')
                  searchField.current?.focus()
                }}
              >
                <X aria-hidden />
              </button>
            )}
          </div>
          <small role="status">
            {results.length
              ? results.length + (results.length === 1 ? ' section' : ' sections')
              : 'No matching settings.'}
          </small>
          <nav aria-label="Settings sections">
            {results.map((key) => {
              const Item = sectionIcons[key]
              return (
                <button
                  className="ws-option"
                  key={key}
                  aria-current={section === key ? 'page' : undefined}
                  onClick={() => visit(key)}
                >
                  <Item size={16} aria-hidden />
                  {label(key)}
                </button>
              )
            })}
          </nav>
        </div>
        <div className="setting-section" ref={content}>
          <div className="setting-heading">
            <button type="button" className="ws-btn quiet compact" onClick={back}>
              <ChevronLeft size={16} aria-hidden /> Back to settings
            </button>
            <h3>
              <Icon size={18} aria-hidden />
              {label(section)}
            </h3>
          </div>
          <div className="setting-content dialog-stack" key={section}>
            {section === 'preferences' && (
              <div className="settings-intro" tabIndex={-1} data-pref>
                <strong>On this computer</strong>
                <p>
                  Choose how to read answers, arrange projects and send questions. Display presets can travel
                  between computers.
                </p>
                <p>
                  Model defaults can also apply to {project ? <strong>{project.title}</strong> : 'a single project'}
                  .
                </p>
                <small>The system may keep its own window colors.</small>
              </div>
            )}
            {section === 'reading' && <ReadingOptions theme={theme} />}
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
