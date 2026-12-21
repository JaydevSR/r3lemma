import { useEffect, useState } from 'react'
import { desktop, type ModelInfo, type ProviderStatus } from '../platform/desktop'

export const names = { codex: 'Codex CLI', claude: 'Claude Code', local: 'Local model', sim: 'Simulation' }
export type Provider = keyof typeof names
const listeners = new Set<(list: ProviderStatus[]) => void>()

export function publishProviders(list: ProviderStatus[]) {
  for (const update of listeners) update(list)
}

export function useProviders(enabled = true, clearOnPause = false) {
  const [results, setResults] = useState<ProviderStatus[]>()
  useEffect(() => {
    if (!enabled) {
      if (clearOnPause) setResults(undefined)
      return
    }
    // A favorite change updates every open picker. A slow initial read must
    // never replace that newer list.
    let loading = true
    function update(list: ProviderStatus[]) {
      loading = false
      setResults(list)
    }
    listeners.add(update)
    desktop
      .providers()
      .catch(() => [])
      .then((list) => {
        if (loading) update(list)
      })
    return () => {
      listeners.delete(update)
      loading = false
    }
  }, [enabled, clearOnPause])
  return results
}

export function isSimulated(value: string) {
  return value.startsWith('Sim ')
}

export function options(effort: string, priority: boolean) {
  const fields = [effort && 'effort=' + effort, priority && 'tier=priority'].filter(Boolean)
  return fields.length ? '?' + fields.join('&') : ''
}

export function parse(value: string) {
  const [base] = value.split('?')
  const [provider, ...parts] = base.split(':')
  const port = provider === 'local' ? (parts.shift() ?? '') : ''
  const params = new URLSearchParams(value.slice(base.length))
  // Model IDs may themselves contain colons, e.g. a local model tag.
  return {
    base,
    provider: isSimulated(value) ? ('sim' as const) : (provider as Provider),
    port,
    model: isSimulated(value) ? value : parts.join(':'),
    effort: params.get('effort') ?? '',
    priority: params.get('tier') === 'priority',
  }
}

export function effortLabel(level: string) {
  if (level === 'xhigh') return 'Extra high'
  return level.charAt(0).toUpperCase() + level.slice(1)
}

export function destination(value: string) {
  const { provider, model, port, effort, priority } = parse(value)
  if (provider === 'sim') return value
  const name = provider === 'local' ? '127.0.0.1:' + port : names[provider as keyof typeof names]
  return [
    name || 'Unknown provider',
    model || 'Model required',
    effort && effortLabel(effort) + ' effort',
    priority && 'Priority',
  ]
    .filter(Boolean)
    .join(' · ')
}

export function unsupported(value: string, info?: ModelInfo) {
  const { base, effort, priority } = parse(value)
  return (
    value !== base + options(effort, priority) ||
    (effort && !info?.efforts.includes(effort)) ||
    (priority && !info?.priority)
  )
}

// A saved alias is still sent verbatim, even when the catalog now offers
// a specific version. Only its supported options come from that version.
export function modelForId(status: ProviderStatus | undefined, id: string): ModelInfo | undefined {
  const exact = status?.models.find((model) => model.id === id)
  if (exact) return exact
  const match = status?.models.find((model) => model.aliases?.includes(id))
  if (match) {
    return {
      id,
      name: id + ' (alias)',
      capacity: match.capacity,
      observed: match.observed,
      efforts: match.efforts,
      priority: match.priority,
      source: 'alias',
      favorite: false,
    }
  }
}

export function choiceError(value: string, statuses: ProviderStatus[] | undefined) {
  const { provider, model, port } = parse(value)
  if (provider === 'sim') return
  if (!statuses) return 'Checking provider capabilities…'
  const status = statuses.find((p) => p.provider === provider)
  if (!status) return 'Could not check this provider. Reopen the preview to check again or use a simulation.'
  if (!status.capable || (provider !== 'local' && !status.installed))
    return status.note || 'Choose a different provider.'
  if (provider === 'local' && (!/^[1-9]\d{0,4}$/.test(port) || Number(port) > 65535))
    return 'Enter a loopback port from 1 to 65535.'
  if (!model) return 'Choose a model or enter its ID.'
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_.:/@-]{0,127}$/.test(model))
    return 'Choose a matching model or enter an ID starting with a letter or number. It may also contain hyphens, underscores, dots, slashes, colons and @.'
  const info = modelForId(status, model)
  if (unsupported(value, info))
    return 'The saved model options are unavailable. Reset the options or choose a different model.'
}

// An inherited default must still be in the local catalog. Explicit
// choices retain the existing manual-ID path and provider checks.
export function missingDefault(value: string, statuses?: ProviderStatus[]) {
  const { provider, port, model } = parse(value)
  if (provider === 'sim' || !statuses) return
  const status = statuses.find((s) => s.provider === provider)
  if (!modelForId(status, model) || (provider === 'local' && String(status?.port) !== port))
    return 'Saved default unavailable · ' + destination(value) + '. Select a model or reset this default.'
}
