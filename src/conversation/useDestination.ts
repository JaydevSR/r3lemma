import { useEffect, useState } from 'react'
import { choiceError, missingDefault, useProviders } from '../model-picker/choices'
import { desktop, type Defaults } from '../platform/desktop'
import type { Session } from './types'

export function useDestination(session: Session, pid: string, key: string) {
  // A sign-in can replace the catalog while settings owns the window. Never
  // authorize the next preview with one frame of the previous account's data.
  const providers = useProviders(!session.settingsOpen, true)
  const [defaults, setDefaults] = useState<Defaults>()
  const [problem, warn] = useState('')
  const [, refresh] = useState(0)
  useEffect(() => {
    let live = true
    if (session.settingsOpen) {
      setDefaults(undefined)
      return
    }
    desktop.defaults(pid).then(
      (d) => {
        if (live) {
          setDefaults(d)
          warn('')
        }
      },
      (e) => {
        if (live) warn(String(e))
      },
    )
    return () => {
      live = false
    }
  }, [pid, session.settingsOpen])
  const explicit = session.memory.models.get(key)
  const inherited = (
    [
      [defaults?.project.investigation, 'Project · Investigation'],
      [defaults?.project.default, 'Project · All roles'],
      [defaults?.personal.investigation, 'This computer · Investigation'],
      [defaults?.personal.default, 'This computer · All roles'],
    ] as const
  ).find(([value]) => value !== undefined)
  // Simulation is only an option after a deliberate choice from the picker.
  const model = explicit ?? (inherited?.[0] === 'Simulation' ? '' : (inherited?.[0] ?? ''))
  const origin = explicit ? 'This discussion' : inherited?.[1]
  const error =
    problem || (model && ((!explicit && missingDefault(model, providers)) || choiceError(model, providers))) || ''
  const choices =
    providers?.flatMap((p) => {
      if (!p.capable || (!p.installed && !p.port)) return []
      const info = p.models.find((m) => m.favorite) ?? p.models.find((m) => !m.legacy)
      if (!info) return []
      return [
        {
          provider: p.provider,
          name: info.name,
          value: (p.provider === 'local' ? 'local:' + p.port : p.provider) + ':' + info.id,
        },
      ]
    }) ?? []
  function select(value: string) {
    session.memory.models.set(key, value)
    refresh((n) => n + 1)
  }
  function reset() {
    session.memory.models.delete(key)
    refresh((n) => n + 1)
  }
  return { model, providers, select, choices, error, inherit: !explicit, origin, reset }
}
