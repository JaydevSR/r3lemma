// Adapted from T3 Code v0.1.16, chat/{ProviderModelPicker,ModelPickerContent,ModelListRow}.tsx.
// Copyright (c) 2026 T3 Tools Inc. See THIRD_PARTY_NOTICES.md.
import { Combobox } from '@base-ui/react/combobox'
import { ArrowLeft, Check, Plus, Search, SlidersHorizontal, Star, X } from 'lucide-react'
import { useState, useRef, useLayoutEffect, type RefObject } from 'react'
import { desktop, type ModelInfo, type ProviderStatus } from '../platform/desktop'
import { composingText } from '../desktop/menus'
import { ProviderIcon } from '../ProviderIcon'
import { rankModelPickerSearch } from './modelSearch'
import { ModelPickerSidebar, type Tab } from './ModelPickerSidebar'
import { EffortColumn, PickerFooter } from './ComposerModelEffort'
import { choiceError, modelForId, names, parse, publishProviders, unsupported, type Provider } from './choices'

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

function ModelListRow({ item, index, selected }: { item: Item; index: number; selected: boolean }) {
  const hint = [item.name, names[item.provider], item.name !== item.id && item.id, item.info?.legacy && 'Legacy']
    .filter(Boolean)
    .join(' · ')
  return (
    <Combobox.Item
      index={index}
      value={item.key}
      className="model-item"
      data-model-id={item.id}
      data-provider={item.provider}
      aria-label={hint}
      title={hint}
      data-current={selected || undefined}
    >
      <ProviderIcon provider={item.provider} size={16} />
      <span className="model-item-name">{item.name}</span>
      {item.info?.legacy && <span className="model-legacy">Legacy</span>}
      {!item.info && item.provider !== 'sim' && <span className="model-legacy">Manual</span>}
      {selected && <Check size={16} aria-hidden />}
    </Combobox.Item>
  )
}

// Keep interactive favorite buttons out of both the option and its listbox.
// They share the scrolling rows and remain operable from the keyboard.
function Favorites({ items, pending, toggle }: { items: Item[]; pending: boolean; toggle: (item: Item) => void }) {
  if (!items.some((item) => item.info && item.info.source !== 'alias')) return null
  return (
    <div className="model-stars" role="group" aria-label="Model favorites">
      {items.map((item) => {
        const favorite = item.info?.favorite
        return (
          <div key={item.key}>
            {item.info && item.info.source !== 'alias' && (
              <button
                type="button"
                className="model-star"
                aria-pressed={favorite}
                aria-disabled={pending}
                title={favorite ? 'Remove from favorites' : 'Add to favorites'}
                aria-label={(favorite ? 'Unfavorite ' : 'Favorite ') + item.id}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  if (!pending) toggle(item)
                }}
              >
                <Star aria-hidden size={14} fill={favorite ? 'currentColor' : 'none'} />
              </button>
            )}
          </div>
        )
      })}
    </div>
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
      onKeyDown={(e) => {
        if (e.key === 'Enter' && (composingText(e.nativeEvent) || e.repeat)) e.preventDefault()
      }}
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
          aria-invalid={!!id && !!error && !error.includes('port')}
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
          <input
            aria-invalid={!!error?.includes('port')}
            inputMode="numeric"
            maxLength={5}
            value={port}
            onChange={(e) => setPort(e.target.value)}
          />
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
  setup,
}: {
  value: string
  providers?: ProviderStatus[]
  simulated: string[]
  searchInputRef: RefObject<HTMLInputElement | null>
  onChange: (value: string) => void
  setup?: (provider?: ProviderStatus['provider']) => void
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
  const [narrow] = useState(() => matchMedia('(max-width: 760px)'))
  const [compact, compress] = useState(narrow.matches)
  const [options, editOptions] = useState(false)
  const hasOptions = !!(
    selected?.info?.efforts.length ||
    selected?.info?.priority ||
    unsupported(value, selected?.info)
  )
  const detail = compact && options && hasOptions
  useLayoutEffect(() => {
    const update = () => {
      if (narrow.matches) editOptions(!!panel.current?.querySelector('.model-effort:focus-within'))
      compress(narrow.matches)
    }
    narrow.addEventListener('change', update)
    return () => narrow.removeEventListener('change', update)
  }, [narrow])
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
        .filter((item) => tab === 'all' || (tab === 'favorites' ? item.info?.favorite : item.provider === tab))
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

  // Commit focus with the pane. A callback in the next frame could take
  // focus back after a fast Tab to Done, or after a different picker opens.
  const [destination, moveTo] = useState<{ pane: 'search' | 'effort' }>()
  useLayoutEffect(() => {
    if (!destination || !panel.current?.isConnected || panel.current.closest('[inert]')) return
    if (destination.pane === 'effort' && focusEffort()) return
    searchInputRef.current?.focus()
  }, [destination, searchInputRef])
  function focusSearch() {
    if (document.documentElement.dataset.input === 'keyboard' || !matchMedia('(pointer: coarse)').matches)
      moveTo({ pane: 'search' })
  }
  function selectTab(next: Tab) {
    setManual(false)
    editOptions(false)
    setTab(next)
    search('')
    fail('')
    focusSearch()
  }
  function focusEffort() {
    const column = panel.current?.querySelector('[data-model-picker-effort]')
    const row =
      column?.querySelector<HTMLElement>('[data-effort-level][aria-checked="true"]') ??
      column?.querySelector<HTMLElement>('button:not(.model-back)') ??
      column?.querySelector<HTMLElement>('.model-back')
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
    fail('')
    if (!compact) {
      search('')
      if (searching || manual) setTab(parse(key).provider)
    }
    const selected = items.find((item) => item.key === key)
    const adjust = !!(selected?.info?.efforts.length || selected?.info?.priority)
    editOptions(adjust)
    if (adjust) moveTo({ pane: 'effort' })
    else focusSearch()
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
    <div ref={panel} data-model-picker-content data-compact={compact} data-options={detail}>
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
              back={() => {
                setManual(false)
                focusSearch()
              }}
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
                if (key)
                  requestAnimationFrame(() => {
                    if (key === highlighted.current)
                      panel.current
                        ?.querySelector('.model-item[data-highlighted]')
                        ?.scrollIntoView({ block: 'nearest' })
                  })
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
                    if (
                      composingText(e.nativeEvent) ||
                      e.altKey ||
                      e.ctrlKey ||
                      e.metaKey ||
                      (e.repeat && e.key === 'Enter')
                    ) {
                      e.preventBaseUIHandler?.()
                      return
                    }
                    if ((e.key === 'ArrowLeft' && !query) || (e.key === 'Tab' && e.shiftKey)) {
                      e.preventDefault()
                      panel.current
                        ?.querySelector<HTMLButtonElement>('[data-model-picker-sidebar] button[aria-pressed=true]')
                        ?.focus()
                    }
                    if (
                      e.key === 'Enter' ||
                      (e.key === 'ArrowRight' && !e.shiftKey && e.currentTarget.selectionStart === query.length)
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
              <div className="model-scroll">
                <Combobox.List className="model-list" aria-label="Models">
                  {visible.map((item, index) => (
                    <ModelListRow key={item.key} item={item} index={index} selected={item.key === base} />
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
                <Favorites items={visible} pending={pending} toggle={toggle} />
              </div>
              {!filtered.length && (
                <div className="model-empty" role="status">
                  {empty}
                </div>
              )}
              {setup && (!status?.capable || !filtered.length) && !searching && tab !== 'sim' && (
                <button type="button" className="model-enter" onClick={() => setup(status?.provider)}>
                  <SlidersHorizontal size={14} /> Provider settings
                </button>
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
            editOptions(false)
            moveTo({ pane: 'search' })
          }}
        >
          {detail && (
            <button
              className="model-back ws-btn quiet compact"
              type="button"
              onClick={() => {
                editOptions(false)
                moveTo({ pane: 'search' })
              }}
            >
              <ArrowLeft size={16} aria-hidden /> Back to models
            </button>
          )}
          <EffortColumn {...settings} />
        </div>
      </div>
      <PickerFooter
        {...settings}
        adjust={
          compact && !detail && !manual && hasOptions
            ? () => {
                editOptions(true)
                moveTo({ pane: 'effort' })
              }
            : undefined
        }
      />
    </div>
  )
}
