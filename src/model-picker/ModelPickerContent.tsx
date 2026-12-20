// Adapted from T3 Code v0.1.16, chat/{ProviderModelPicker,ModelPickerContent,ModelListRow}.tsx.
// Copyright (c) 2026 T3 Tools Inc. See THIRD_PARTY_NOTICES.md.
import { Combobox } from '@base-ui/react/combobox'
import { ArrowLeft, Check, Plus, Search, Star, X } from 'lucide-react'
import { useState, useRef, type RefObject } from 'react'
import { desktop, type ModelInfo, type ProviderStatus } from '../platform/desktop'
import { ProviderIcon } from '../ProviderIcon'
import { rankModelPickerSearch } from './modelSearch'
import { ModelPickerSidebar, type Tab } from './ModelPickerSidebar'
import { EffortColumn, PickerFooter } from './ComposerModelEffort'
import { choiceError, modelForId, names, parse, publishProviders, type Provider } from './choices'

type Item = { key: string; id: string; name: string; provider: Provider; info?: ModelInfo }
const LEGACY_TOGGLE = 'legacy-toggle'

function catalog(providers: ProviderStatus[] | undefined, simulated: string[], value: string) {
  const { provider, model, base } = parse(value)
  const simulatedItems = simulated.map((id): Item => ({ key: id, id, name: id, provider: 'sim' }))
  const items: Item[] = value ? simulatedItems : []
  for (const p of providers ?? []) {
    if (!p.capable) continue
    const prefix = p.provider === 'local' ? 'local:' + p.port + ':' : p.provider + ':'
    for (const info of p.models)
      items.push({ key: prefix + info.id, id: info.id, name: info.name, provider: p.provider, info })
    // Retain a selected one-off ID without making it a saved model.
    if (p.provider === provider && model && !items.some((item) => item.key === base)) {
      const info = provider === 'claude' ? modelForId(p, model) : undefined
      items.push({ key: base, id: model, name: info?.name ?? model, provider, info })
    }
  }
  return value ? items : [...items, ...simulatedItems]
}

function ModelListRow({
  item,
  index,
  selected,
  inFavorites,
  toggle,
  pending,
}: {
  item: Item
  index: number
  selected: boolean
  inFavorites: boolean
  toggle: () => void
  pending: boolean
}) {
  const favorite = item.info?.favorite
  return (
    <Combobox.Item
      index={index}
      value={item.key}
      className="model-item"
      data-model-id={item.id}
      data-provider={item.provider}
      title={names[item.provider] + ' · ' + item.id}
    >
      <ProviderIcon provider={item.provider} size={16} />
      <span className="model-item-name">
        {item.name}
        <span className="model-sr">, {names[item.provider]}</span>
      </span>
      {item.info?.legacy && <span className="model-legacy">Legacy</span>}
      {selected && <Check size={14} aria-hidden />}
      {item.info && item.info.source !== 'alias' && (
        <button
          type="button"
          className="model-star"
          aria-pressed={favorite}
          data-show={favorite && !inFavorites}
          aria-disabled={pending}
          title={favorite ? 'Remove from favorites' : 'Add to favorites'}
          aria-label={(favorite ? 'Unfavorite ' : 'Favorite ') + item.id}
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => {
            e.stopPropagation()
            if (!pending) toggle()
          }}
          onKeyDown={(e) => {
            if (e.key !== 'Escape') e.stopPropagation()
          }}
        >
          <Star aria-hidden size={14} fill={favorite ? 'currentColor' : 'none'} />
        </button>
      )}
    </Combobox.Item>
  )
}

function ManualEntry({
  status,
  value,
  providers,
  choose,
  back,
  query,
}: {
  status: ProviderStatus
  value: string
  providers?: ProviderStatus[]
  choose: (key: string) => void
  back: () => void
  query: string
}) {
  const current = parse(value)
  const local = status.provider === 'local'
  const [id, setId] = useState(query || (current.provider === status.provider ? current.model : ''))
  const [port, setPort] = useState(current.port || String(status.port ?? 11434))
  const key = status.provider + ':' + (local ? port + ':' : '') + id.trim()
  const error = id.includes('?') ? 'Enter the model ID without options.' : choiceError(key, providers)
  return (
    <form
      className="model-manual"
      onSubmit={(e) => {
        e.preventDefault()
        if (!error) choose(key)
      }}
    >
      <button className="model-enter" type="button" onClick={back}>
        <ArrowLeft size={14} /> {names[status.provider]}
      </button>
      <label>
        Model ID
        <input
          autoFocus
          maxLength={128}
          value={id}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => setId(e.target.value)}
        />
      </label>
      {local && (
        <label>
          Server port
          <input inputMode="numeric" maxLength={5} value={port} onChange={(e) => setPort(e.target.value)} />
        </label>
      )}
      {error && (id || !Number(port)) && <span role="alert">{error}</span>}
      <button type="submit" className="ws-btn primary" disabled={!!error}>
        Use model
      </button>
    </form>
  )
}

export function ModelPickerContent({
  value,
  providers,
  simulated,
  searchInputRef,
  onChange,
  close,
}: {
  value: string
  providers?: ProviderStatus[]
  simulated: string[]
  searchInputRef: RefObject<HTMLInputElement | null>
  onChange: (value: string) => void
  close: () => void
}) {
  const { base, provider, model } = parse(value)
  const panel = useRef<HTMLDivElement>(null)
  const highlighted = useRef<string | null>(null)
  const items = catalog(providers, simulated, value)
  const selected = items.find((item) => item.key === base)
  const [tab, setTab] = useState<Tab>(() => {
    // Keep an existing selection in view when a different model is starred.
    if (selected?.info?.favorite) return 'favorites'
    if (provider !== 'sim' && model) return provider
    return 'all'
  })
  const [manual, setManual] = useState(false)
  const [expandedLegacy, setExpandedLegacy] = useState(!!selected?.info?.legacy)
  const [query, search] = useState('')
  const [error, fail] = useState('')
  const [pending, save] = useState(false)
  const status = providers?.find((p) => p.provider === tab)
  const searching = !!query.trim()
  const filtered = searching
    ? rankModelPickerSearch(items, query, (item) => ({
        driverKind: item.provider,
        providerDisplayName: names[item.provider],
        name: item.name,
        slug: item.id,
        aliases: item.info?.aliases,
        isFavorite: item.info?.favorite,
      }))
    : items
        .filter(
          (item) => tab === 'all' || (tab === 'favorites' ? item.info?.favorite : item.provider === tab),
        )
        .sort((a, b) => Number(!!b.info?.favorite) - Number(!!a.info?.favorite))

  // T3's legacy section only folds unstarred models while browsing.
  // Search and Favorites always show the complete set of matches.
  const legacy = (item: Item) => item.info?.legacy && !item.info.favorite
  const hasLegacy = !searching && filtered.some(legacy)
  const visible = hasLegacy
    ? [...filtered.filter((item) => !legacy(item)), ...(expandedLegacy ? filtered.filter(legacy) : [])]
    : filtered
  const keys = visible.map((item) => item.key)
  const allKeys = items.map((item) => item.key)
  if (hasLegacy) {
    keys.push(LEGACY_TOGGLE)
    allKeys.push(LEGACY_TOGGLE)
  }

  function focusSearch() {
    if (!matchMedia('(pointer:coarse)').matches) requestAnimationFrame(() => searchInputRef.current?.focus())
  }
  function selectTab(next: Tab) {
    setManual(false)
    setTab(next)
    search('')
    fail('')
    focusSearch()
  }
  function focusEffort() {
    const column = panel.current?.querySelector('[data-model-picker-effort]')
    const row =
      column?.querySelector<HTMLElement>('[data-effort-level][aria-checked="true"]') ??
      column?.querySelector<HTMLElement>('button')
    row?.focus({ preventScroll: true })
    row?.scrollIntoView({ block: 'nearest' })
    return !!row
  }
  function choose(key: string) {
    if (key === LEGACY_TOGGLE) {
      setExpandedLegacy((expanded) => !expanded)
      focusSearch()
      return
    }
    if (items.find((item) => item.key === key)?.info?.legacy) setExpandedLegacy(true)
    if (key !== base) onChange(key)
    setManual(false)
    search('')
    fail('')
    if (searching || manual) setTab(parse(key).provider)
    requestAnimationFrame(() => {
      if (!focusEffort()) focusSearch()
    })
  }
  async function toggle(item: Item) {
    save(true)
    fail('')
    try {
      publishProviders(await desktop.favoriteModel(item.key, !item.info?.favorite))
    } catch (reason) {
      fail(String(reason))
    } finally {
      save(false)
    }
  }
  const empty = searching
    ? 'No matching models'
    : tab === 'favorites'
      ? 'Star a model to keep it here.'
      : !providers
        ? 'Checking providers…'
        : status && !status.capable
          ? status.note
          : tab === 'local'
            ? 'Refresh models in Provider settings or enter an ID.'
            : status?.catalogNote || 'No models available. Check Provider settings.'
  const settings = { value, info: selected?.info, onChange }
  return (
    <div ref={panel} data-model-picker-content>
      <div className="model-columns">
        <ModelPickerSidebar
          selected={tab}
          onSelect={selectTab}
          providers={providers}
          showSimulation={!!simulated.length}
          onFocusSearch={focusSearch}
        />
        <div className="model-browser">
          {manual && status ? (
            <ManualEntry
              status={status}
              providers={providers}
              value={value}
              query={query.trim()}
              back={() => selectTab(tab)}
              choose={choose}
            />
          ) : (
            <Combobox.Root<string>
              inline
              open
              filter={null}
              autoHighlight
              items={allKeys}
              filteredItems={keys}
              value={base}
              inputValue={query}
              onItemHighlighted={(key) => {
                highlighted.current = key ?? null
              }}
              onValueChange={(key) => {
                if (key) choose(key)
              }}
            >
              <div className="model-search">
                <Search size={15} aria-hidden />
                <Combobox.Input
                  ref={searchInputRef}
                  aria-label="Search models"
                  placeholder="Search models..."
                  autoComplete="off"
                  spellCheck={false}
                  value={query}
                  onChange={(event) => search(event.target.value)}
                  onKeyDown={(e) => {
                    e.stopPropagation()
                    if (e.nativeEvent.isComposing || e.keyCode === 229 || e.altKey || e.ctrlKey || e.metaKey)
                      return
                    if ((e.key === 'ArrowLeft' && !query) || (e.key === 'Tab' && e.shiftKey)) {
                      e.preventDefault()
                      panel.current
                        ?.querySelector<HTMLButtonElement>(
                          '[data-model-picker-sidebar] button[aria-pressed=true]',
                        )
                        ?.focus()
                    }
                    if (
                      e.key === 'Enter' ||
                      (e.key === 'ArrowRight' && e.currentTarget.selectionStart === query.length)
                    ) {
                      e.preventDefault()
                      e.preventBaseUIHandler?.()
                      const key = keys.find((key) => key === highlighted.current) ?? keys[0]
                      if (key && (e.key === 'Enter' || searching || highlighted.current)) choose(key)
                      else focusEffort()
                    }
                  }}
                />
                {query && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    title="Clear search"
                    onClick={() => {
                      search('')
                      focusSearch()
                    }}
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
              <Combobox.List className="model-list" aria-label="Models">
                {visible.map((item, index) => (
                  <ModelListRow
                    key={item.key}
                    item={item}
                    index={index}
                    pending={pending}
                    toggle={() => void toggle(item)}
                    selected={item.key === base}
                    inFavorites={tab === 'favorites' && !searching}
                  />
                ))}
                {hasLegacy && (
                  <Combobox.Item
                    className="model-item"
                    data-model-legacy-toggle
                    index={visible.length}
                    value={LEGACY_TOGGLE}
                    aria-expanded={expandedLegacy}
                  >
                    {expandedLegacy ? 'Show less' : 'Show more'}
                  </Combobox.Item>
                )}
              </Combobox.List>
              {!filtered.length && (
                <div className="model-empty" role="status">
                  {empty}
                </div>
              )}
              {status?.capable && (
                <button type="button" className="model-enter" onClick={() => setManual(true)}>
                  <Plus size={14} />
                  Enter model ID
                </button>
              )}
            </Combobox.Root>
          )}
          {error && (
            <div className="model-empty" role="alert">
              {error}
            </div>
          )}
        </div>
        <div
          className="model-effort"
          data-model-picker-effort
          onKeyDown={(event) => {
            if (event.key !== 'ArrowLeft' || event.altKey || event.ctrlKey || event.metaKey) return
            event.preventDefault()
            event.stopPropagation()
            searchInputRef.current?.focus()
          }}
        >
          <EffortColumn {...settings} />
        </div>
      </div>
      <PickerFooter {...settings} close={close} />
    </div>
  )
}
