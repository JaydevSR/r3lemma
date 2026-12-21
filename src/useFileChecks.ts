import { useEffect, useState } from 'react'
import { desktop, type FileState } from './platform/desktop'
import type { FileVersion } from './model'

type Checks = {
  identity: string
  check: number
  files: Map<string, FileState>
  restored: Set<string>
  error?: string
}

const noFiles = new Map<string, FileState>()

// Results belong to the exact pins requested, even when two revisions use
// the same path. A check never reads an unapproved path or copies file text.
export function useFileChecks(projectId: string, versions: FileVersion[]) {
  const identity = JSON.stringify([projectId, versions.map((v) => [v.path, v.id, v.sha256])])
  const [check, tick] = useState(0)
  const [last, report] = useState<Checks>()
  const refresh = () => tick((n) => n + 1)
  useEffect(() => {
    window.addEventListener('check-inputs', refresh)
    return () => window.removeEventListener('check-inputs', refresh)
  }, [])
  useEffect(() => {
    const [, pins]: [string, [string, string, string][]] = JSON.parse(identity)
    if (!pins.length) return
    const paths = [...new Set(pins.map(([path]) => path))]
    let active = true
    desktop.checkInputs(projectId, paths).then(
      (states) => {
        if (!active) return
        const files = new Map(states.map((s) => [s.path, s]))
        report((prev) => {
          const restored = new Set<string>()
          if (prev?.identity === identity) {
            for (const [path, id, digest] of pins) {
              const prior = prev.files.get(path)
              if (
                files.get(path)?.sha256 === digest &&
                (prev.restored.has(id) ||
                  prior?.state === 'missing' ||
                  (prior?.state === 'present' && prior.sha256 && prior.sha256 !== digest))
              )
                restored.add(id)
            }
          }
          return { identity, check, files, restored }
        })
      },
      (error) => {
        if (active)
          report({ identity, check, files: noFiles, restored: new Set(), error: String(error?.message ?? error) })
      },
    )
    return () => {
      active = false
    }
  }, [projectId, identity, check])
  const result = last?.identity === identity ? last : undefined
  return {
    files: result?.files ?? noFiles,
    restored: result?.restored,
    error: result?.error,
    checking: versions.length > 0 && result?.check !== check,
    refresh,
  }
}
