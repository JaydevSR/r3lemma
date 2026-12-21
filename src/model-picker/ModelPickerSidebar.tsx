// Adapted from T3 Code v0.1.16, chat/ModelPickerSidebar.tsx.
// Copyright (c) 2026 T3 Tools Inc. See THIRD_PARTY_NOTICES.md.
import { Toolbar } from '@base-ui/react/toolbar'
import { LayoutGrid, Star } from 'lucide-react'
import { ProviderIcon } from '../ProviderIcon'
import { names, type Provider } from './choices'
import type { ProviderStatus } from '../platform/desktop'

export type Tab = Provider | 'all' | 'favorites'

export function ModelPickerSidebar(props: {
  selected: Tab
  showSimulation: boolean
  providers?: ProviderStatus[]
  onSelect: (provider: Tab) => void
  onFocusSearch: () => void
}) {
  const tabs: Tab[] = ['favorites', 'all', 'codex', 'claude', 'local']
  if (props.showSimulation) tabs.push('sim')
  return (
    <Toolbar.Root
      className="model-rail"
      data-model-picker-sidebar
      aria-label="Providers"
      orientation="vertical"
      onKeyDown={(event) => {
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
        if (event.key === 'ArrowRight') {
          event.preventDefault()
          props.onFocusSearch()
        }
      }}
    >
      {tabs.map((key) => {
        const name = key === 'favorites' ? 'Favorites' : key === 'all' ? 'All models' : names[key]
        const status = props.providers?.find((p) => p.provider === key)
        return (
          <Toolbar.Button
            key={key}
            type="button"
            className="model-tab"
            data-model-picker-provider={key}
            data-unavailable={status && !status.capable}
            aria-label={name}
            aria-description={status && !status.capable ? status.note || 'Unavailable' : undefined}
            title={name}
            aria-pressed={props.selected === key}
            onClick={() => props.onSelect(key)}
          >
            {key === 'favorites' ? (
              <Star size={18} fill="currentColor" aria-hidden />
            ) : key === 'all' ? (
              <LayoutGrid size={18} aria-hidden />
            ) : (
              <ProviderIcon provider={key} size={19} />
            )}
          </Toolbar.Button>
        )
      })}
    </Toolbar.Root>
  )
}
