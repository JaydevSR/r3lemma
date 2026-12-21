// Adapted from T3 Code's ProviderSettingsPanel, ProviderInstanceCard,
// ProviderModelsSection and ModelCatalogToolbar. See THIRD_PARTY_NOTICES.md.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { LoaderCircle, Plus, RefreshCw, Search, Star, X } from 'lucide-react'
import { DescribedOption, Modal } from './Dialogs'
import { names, useProviders, publishProviders } from './model-picker/choices'
import { ProviderIcon } from './ProviderIcon'
import { ProviderAccount, type AccountProvider, type AccountState } from './ProviderAccount'
import { RoleDefaults } from './RoleDefaults'
import { desktop, type ProviderEdit, type ProviderStatus } from './platform/desktop'
import './provider-settings.css'
import notices from '../THIRD_PARTY_NOTICES.md?raw'

const providers = ['codex', 'claude', 'local'] as const
const FILTER_THRESHOLD = 8

type Provider = ProviderStatus['provider']
type Save = (change: ProviderEdit) => Promise<boolean>

function statusLabel(status?: ProviderStatus) {
  if (!status) return 'Checking…'
  if (status.provider === 'local') return status.port ? '127.0.0.1:' + status.port : 'Not configured'
  if (!status.installed) return 'Not installed'
  return status.capable ? 'Installed' : 'Installed · Incompatible'
}

function LocalServer({
  port,
  input,
  onInput,
  save,
  refreshing,
}: {
  port: number | null
  input: string
  onInput: (value: string) => void
  save: Save
  refreshing: boolean
}) {
  const valid = /^[1-9]\d{0,4}$/.test(input) && Number(input) <= 65535
  const address = '127.0.0.1:' + (valid ? input : '…')
  return (
    <section>
      <h3>Local server</h3>
      <div className="catalog-inline">
        <label className="catalog-address">
          127.0.0.1:
          <input
            aria-label="Server port"
            aria-invalid={!valid}
            aria-describedby="port-outcome"
            inputMode="numeric"
            maxLength={5}
            value={input}
            onChange={(event) => onInput(event.target.value)}
          />
        </label>
        <button
          className="ws-btn catalog-button"
          disabled={!valid || Number(input) === port}
          onClick={() => save({ kind: 'server', port: Number(input) })}
        >
          Save port
        </button>
        <button
          className="ws-btn catalog-button"
          disabled={!valid}
          onClick={() => save({ kind: 'refresh', port: Number(input) })}
        >
          {refreshing ? <LoaderCircle size={13} className="spin" /> : <RefreshCw size={13} />}
          Refresh models
        </button>
      </div>
      {valid ? (
        <p id="port-outcome">
          Refresh reads <code>{address}/v1/models</code> and saves the port on success.
        </p>
      ) : (
        <p id="port-outcome" role="alert">
          Enter a port from 1 to 65535.
        </p>
      )}
    </section>
  )
}

function ProviderModelsSection({
  current,
  save,
  clearError,
}: {
  current: ProviderStatus
  save: Save
  clearError: () => void
}) {
  const { models, provider, port } = current
  const [input, setInput] = useState('')
  const [isAdding, setIsAdding] = useState(false)
  const [filter, setFilter] = useState('')
  const listRef = useRef<HTMLDivElement>(null)
  const addButton = useRef<HTMLButtonElement>(null)
  const scrollToSlugRef = useRef<string | null>(null)
  const prefix = provider === 'local' ? 'local:' + port + ':' : provider + ':'
  const favoriteCount = models.filter((model) => model.favorite).length
  const showFilter = models.length > FILTER_THRESHOLD || !!filter
  const normalizedFilter = filter.trim().normalize('NFC').toLowerCase()
  const isFiltering = showFilter && normalizedFilter.length > 0
  const visibleModels = isFiltering
    ? models.filter(
        (model) =>
          model.name.normalize('NFC').toLowerCase().includes(normalizedFilter) ||
          model.id.normalize('NFC').toLowerCase().includes(normalizedFilter) ||
          model.aliases?.some((alias) => alias.normalize('NFC').toLowerCase().includes(normalizedFilter)),
      )
    : models

  // Model additions and favorite changes may reorder the next committed list.
  useEffect(() => {
    const slug = scrollToSlugRef.current
    if (slug === null) return
    const row = listRef.current?.querySelector<HTMLElement>(`[data-model-slug="${CSS.escape(slug)}"]`)
    if (!row) return
    scrollToSlugRef.current = null
    row.scrollIntoView({ block: 'nearest' })
    row.querySelector('button')?.focus({ preventScroll: true })
  })

  async function handleAdd() {
    const normalized = input.trim()
    if (!normalized) return
    if (!(await save({ kind: 'custom', choice: prefix + normalized, add: true }))) return
    scrollToSlugRef.current = normalized
    setFilter('')
    setInput('')
    setIsAdding(false)
  }

  function cancelAdd() {
    setInput('')
    setIsAdding(false)
    clearError()
    requestAnimationFrame(() => addButton.current?.focus())
  }

  return (
    <section className="catalog-models">
      <div className="catalog-toolbar">
        <h3>Models</h3>
        <span>
          {models.length}
          {favoriteCount > 0 && ' · ' + favoriteCount + (favoriteCount === 1 ? ' favorite' : ' favorites')}
        </span>
        {!isAdding && (
          <button className="ws-btn quiet compact catalog-ghost" ref={addButton} onClick={() => setIsAdding(true)}>
            <Plus size={14} /> Add custom model
          </button>
        )}
      </div>
      <p className="catalog-note">
        {current.catalogNote ||
          (models.length
            ? 'Listed models may require separate access. A favorite only changes the order.'
            : 'No models listed. Add a model ID manually or refresh this provider.')}
      </p>
      {showFilter && (
        <label className="catalog-filter">
          <Search size={14} />
          <input
            type="text"
            role="searchbox"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Escape' || event.defaultPrevented) return
              if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
              const composing = event.nativeEvent.isComposing || event.keyCode === 229
              if (!composing && !filter && !event.repeat) return
              event.stopPropagation()
              if (composing) return
              event.preventDefault()
              setFilter('')
            }}
            placeholder="Filter models"
            spellCheck={false}
            aria-label="Filter models"
          />
        </label>
      )}
      <div className="catalog-rows" ref={listRef}>
        {isFiltering && visibleModels.length === 0 && <p role="status">No models match.</p>}
        {visibleModels.map((model, index) => {
          const previous = visibleModels[index - 1]
          const startsGroup = !previous || previous.favorite !== model.favorite
          const custom = model.source === 'custom'
          const choice = prefix + model.id
          return (
            <div key={model.id}>
              {startsGroup && favoriteCount > 0 && (
                <div className="catalog-group">{model.favorite ? 'Favorites' : 'All'}</div>
              )}
              <div data-model-slug={model.id} className="catalog-model">
                <button
                  className="ws-icon compact catalog-icon"
                  type="button"
                  aria-pressed={model.favorite}
                  aria-label={(model.favorite ? 'Unfavorite ' : 'Favorite ') + model.id}
                  title={model.favorite ? 'Remove from favorites' : 'Add to favorites'}
                  onClick={async () => {
                    if (await save({ kind: 'favorite', choice, favorite: !model.favorite }))
                      scrollToSlugRef.current = model.id
                  }}
                >
                  <Star size={14} fill={model.favorite ? 'currentColor' : 'none'} />
                </button>
                <span
                  className="catalog-model-name"
                  title={model.name === model.id ? model.id : model.name + ' · ' + model.id}
                >
                  <span>{model.name}</span>
                  {model.name !== model.id && <code>{model.id}</code>}
                </span>
                <span className="catalog-meta">
                  {model.legacy
                    ? 'Legacy'
                    : model.source === 'reported'
                      ? 'Reported'
                      : custom
                        ? 'Custom'
                        : model.priority
                          ? 'Priority'
                          : ''}
                </span>
                {custom && (
                  <button
                    className="ws-icon compact catalog-icon"
                    aria-label={'Remove ' + model.id}
                    title="Remove custom model"
                    onClick={() => save({ kind: 'custom', choice, add: false })}
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
            </div>
          )
        })}
      </div>
      {isAdding && (
        <form
          className="catalog-inline catalog-add"
          onSubmit={(event) => {
            event.preventDefault()
            void handleAdd()
          }}
        >
          <input
            autoFocus
            aria-label="Custom model ID"
            maxLength={128}
            value={input}
            onChange={(event) => {
              setInput(event.target.value)
              clearError()
            }}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing || event.keyCode === 229) return
              if (event.key === 'Escape') {
                event.preventDefault()
                event.stopPropagation()
                cancelAdd()
              }
            }}
            placeholder="Custom model ID"
            autoComplete="off"
            spellCheck={false}
          />
          <button type="submit" className="ws-btn catalog-button" disabled={!input.trim()}>
            Add model
          </button>
          <button type="button" className="ws-btn quiet compact catalog-ghost" onClick={cancelAdd}>
            Cancel
          </button>
        </form>
      )}
    </section>
  )
}

export function ProviderSettings({
  initial = 'codex',
  project,
  close,
  running = false,
}: {
  initial?: Provider
  project?: { id: string; title: string }
  close: () => void
  running?: boolean
}) {
  const statuses = useProviders()
  const [selected, select] = useState<Provider>(initial)
  const [draftPort, setDraftPort] = useState<string>()
  const [busy, setBusy] = useState<ProviderEdit['kind'] | 'providers'>()
  const [accounts, setAccounts] = useState<Partial<Record<AccountProvider, AccountState>>>({})
  const [accountBusy, setAccountBusy] = useState(false)
  const [error, fail] = useState('')
  const [saved, report] = useState('')
  const current = statuses?.find((status) => status.provider === selected)
  const port = draftPort ?? String(current?.port ?? 11434)
  const origin = useRef<HTMLElement | null>(null)
  const refresh = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    if (busy || !origin.current) return
    const target = origin.current
    origin.current = null
    if (document.activeElement === document.body || document.activeElement?.matches('dialog')) {
      if (target.isConnected && !target.matches(':disabled')) target.focus({ preventScroll: true })
      else refresh.current?.focus({ preventScroll: true })
    }
  }, [busy])
  function catalogUnavailable() {
    // The account may have changed even if fetching the new catalog failed.
    publishProviders(
      (statuses ?? []).map((status) =>
        status.provider === selected
          ? { ...status, models: [], catalogNote: 'Refresh providers to reload models for this account.' }
          : status,
      ),
    )
  }

  function clearStatus() {
    fail('')
    report('')
  }

  async function save(change: ProviderEdit | { kind: 'providers' }) {
    if (busy || accountBusy) return false
    clearStatus()
    origin.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setBusy(change.kind)
    try {
      if (change.kind === 'providers') {
        publishProviders(await desktop.refreshProviders())
        setAccounts({})
        report('Providers refreshed.')
        return true
      }
      publishProviders(await desktop.editProvider(change))
      if (change.kind === 'server' || change.kind === 'refresh') setDraftPort(undefined)
      if (change.kind === 'server') report(change.port ? 'Port saved locally.' : 'Server settings removed.')
      if (change.kind === 'refresh') report('Model list refreshed.')
      return true
    } catch (reason) {
      fail(String(reason))
      return false
    } finally {
      setBusy(undefined)
    }
  }

  return (
    <Modal title="Provider settings" close={busy || accountBusy ? undefined : close}>
      <div className="provider-settings">
        <fieldset className="catalog-providers" aria-label="Provider" disabled={!!busy || accountBusy}>
          {providers.map((provider) => {
            const status = statuses?.find((entry) => entry.provider === provider)
            return (
              <DescribedOption
                key={provider}
                data-focus={initial === provider || undefined}
                aria-pressed={provider === selected}
                icon={<ProviderIcon provider={provider} size={18} />}
                description={
                  <span
                    className="catalog-status"
                    data-ready={!status || provider === 'local' ? undefined : status.capable}
                  >
                    {statusLabel(status)}
                  </span>
                }
                title={
                  status?.capable && provider !== 'local' ? 'Text and structured replies supported' : undefined
                }
                onClick={() => {
                  select(provider)
                  clearStatus()
                }}
              >
                {names[provider]}
              </DescribedOption>
            )
          })}
          {!running && (
            <button
              type="button"
              ref={refresh}
              className="catalog-refresh ws-btn quiet"
              aria-label="Refresh providers"
              onClick={() => save({ kind: 'providers' })}
            >
              <RefreshCw className={busy === 'providers' ? 'spin' : ''} size={16} aria-hidden /> Refresh providers
            </button>
          )}
        </fieldset>
        <div className="catalog-body">
          {(busy || error || saved) && (
            <p className="catalog-message" role={error ? 'alert' : 'status'}>
              {error ||
                saved ||
                (busy === 'providers'
                  ? 'Scanning installed providers…'
                  : busy === 'refresh'
                    ? 'Reading local models…'
                    : 'Saving changes…')}
            </p>
          )}
          <fieldset className="catalog-detail" aria-label={names[selected]} disabled={!!busy}>
            {!statuses ? (
              <p role="status">Checking installed command-line tools…</p>
            ) : !current ? (
              <p role="alert">Could not load provider settings. Check the local registry and reopen this dialog.</p>
            ) : (
              <>
                {selected === 'local' ? (
                  <LocalServer
                    port={current.port}
                    input={port}
                    onInput={(value) => {
                      setDraftPort(value)
                      clearStatus()
                    }}
                    save={save}
                    refreshing={busy === 'refresh'}
                  />
                ) : current.capable && !running ? (
                  <ProviderAccount
                    key={selected}
                    provider={selected}
                    catalogUnavailable={catalogUnavailable}
                    status={accounts[selected]}
                    onPending={(pending) => {
                      setAccountBusy(pending)
                      clearStatus()
                    }}
                    onChange={(state) => setAccounts((current) => ({ ...current, [selected]: state }))}
                  />
                ) : (
                  <section>
                    <h3>{current.capable ? 'Account' : 'Setup'}</h3>
                    <p>
                      {current.capable
                        ? 'Account controls are available when the current run finishes.'
                        : current.note}
                    </p>
                  </section>
                )}
                <RoleDefaults project={project} providers={statuses} disabled={accountBusy || !!busy} />
                {selected !== 'local' || port === String(current.port) ? (
                  <fieldset disabled={accountBusy} className="catalog-model-section">
                    <ProviderModelsSection
                      key={selected + '-' + current.port}
                      current={current}
                      save={save}
                      clearError={clearStatus}
                    />
                  </fieldset>
                ) : (
                  <section>
                    <p>Save a port to add model IDs manually, or refresh to discover models.</p>
                  </section>
                )}
                {selected === 'local' && current.port && (
                  <section className="catalog-reset">
                    <span>Removes saved local ports, model IDs and favorites.</span>
                    <button
                      className="ws-btn quiet compact catalog-ghost"
                      onClick={() => save({ kind: 'server', port: null })}
                    >
                      Forget server
                    </button>
                  </section>
                )}
              </>
            )}
          </fieldset>
        </div>
        <details className="catalog-notices">
          <summary>Open-source notices</summary>
          <pre tabIndex={0}>{notices}</pre>
        </details>
      </div>
    </Modal>
  )
}
