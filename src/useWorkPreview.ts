import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  desktop,
  type Project,
  type RunSettings,
  type Simulation,
  type WorkPreview,
  type WorkScope,
} from './platform/desktop'
import { simulatedRun } from './Simulation'

type Request = {
  id: string
  revision: number
  scope: WorkScope
  options?: RunSettings
}
type Result = { request: Request; preview?: WorkPreview; previous?: RunSettings; error?: string }

// Bind text, capacity, saved state and approval to one preparation. The render
// that changes a setting or begins a write must already exclude old approval.
// A fresh object also disambiguates A → B → A during a slow provider check.
export function useWorkPreview(
  id: string,
  revision: number,
  scope: WorkScope,
  paused: boolean,
  started: (run: Simulation) => void,
  display: (snapshot: Project) => void,
) {
  const [settings, configure] = useState<RunSettings>()
  const [refresh, tick] = useState(0)
  const [ready, show] = useState<Result>()
  const [operation, setOperation] = useState<'save' | 'start' | 'reload'>()
  const lock = useRef(false)
  const request = useMemo<Request>(
    () => ({ id, revision, scope, options: settings }),
    [id, revision, scope, settings, paused, refresh],
  )
  const active = useRef<Request | null>(null)
  useLayoutEffect(() => {
    active.current = paused ? null : request
    return () => {
      active.current = null
    }
  }, [request, paused])
  const result = !paused && ready?.request === request ? ready : undefined
  const preview = result?.preview
  // Keep the editor mounted while the exact text is being regenerated.
  const options =
    preview?.settings ??
    settings ??
    (ready?.request.id === id && ready.request.scope === scope
      ? (ready.preview?.settings ?? ready.previous)
      : undefined)
  useEffect(() => {
    if (paused) return
    const timer = window.setTimeout(
      async () => {
        try {
          const next = await desktop.workPreview(id, revision, scope, settings)
          if (active.current === request) show({ request, preview: next })
        } catch (error) {
          if (active.current === request) show({ request, error: String(error), previous: options })
        }
      },
      settings && !simulatedRun(settings) ? 180 : 0,
    )
    return () => window.clearTimeout(timer)
  }, [request, paused])
  async function submit(action: 'save' | 'start') {
    if (
      lock.current ||
      active.current !== request ||
      !preview ||
      preview.blocked ||
      (action === 'start') !== preview.current
    )
      return
    lock.current = true
    setOperation(action)
    show({ request, preview })
    try {
      if (action === 'start') {
        // The native transaction validates the digest, account and inputs
        // again and consumes this approval before launching its first call.
        const run = await desktop.startSimulation(id, scope, preview.digest)
        started(run)
      } else {
        const next = await desktop.workPreview(id, revision, scope, preview.settings, preview.digest)
        if (active.current === request) show({ request, preview: next })
      }
    } catch (reason) {
      // A stale saved plan or account must go back through preparation. An
      // I/O failure during save may keep its inspected text available for retry.
      if (active.current === request)
        show({
          request,
          error: String(reason),
          preview: action === 'save' ? preview : undefined,
          previous: preview.settings,
        })
    } finally {
      lock.current = false
      setOperation(undefined)
    }
  }
  return {
    preview,
    options,
    operation,
    error: result?.error,
    preparing: !paused && !result,
    change: (next: RunSettings) => {
      if (!lock.current) configure(next)
    },
    retry: async () => {
      if (lock.current || active.current !== request) return
      lock.current = true
      setOperation('reload')
      try {
        const latest = await desktop.open(id)
        if (active.current !== request) return
        if (latest.revision !== revision) {
          if (document.querySelector('[data-unsaved=true]'))
            throw new Error('Save or cancel the open edit before reloading the changed project.')
          display(latest)
        }
        tick((v) => v + 1)
      } catch (reason) {
        if (active.current === request) show({ request, error: String(reason), previous: options })
      } finally {
        lock.current = false
        setOperation(undefined)
      }
    },
    submit,
  }
}
