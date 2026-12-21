import { useEffect, useState } from 'react'
import { desktop, type Project } from '../platform/desktop'
import { uid } from '../model'
import type { DeviceDraft, Draft, Parked, DraftOwner, DraftIndex } from './types'

export function useDeviceDrafts(projectId: string, threadId: string) {
  const [stamp, refresh] = useState(0)
  const key = JSON.stringify([projectId, threadId, stamp])
  const [response, set] = useState<{ key: string; index?: DraftIndex; error?: string }>()
  useEffect(() => {
    let live = true
    desktop.listDrafts({ projectId, threadId }).then(
      (index) => {
        if (live) set({ key, index })
      },
      (message) => {
        if (live) set({ key, error: String(message) })
      },
    )
    return () => {
      live = false
    }
  }, [key])
  return {
    owner: { projectId, threadId },
    index: response?.key === key ? response.index : undefined,
    error: response?.key === key ? response.error : undefined,
    reload: () => refresh((n) => n + 1),
  }
}

export function toDevice({ draft, name, id }: Parked, owner: DraftOwner, project?: Project): DeviceDraft {
  const projectSources = draft.projectSources ?? []
  const revisions: Record<string, string> = {}
  for (const source of projectSources) {
    const revision =
      draft.sourceRevisions?.[source] ?? project?.document.items.find((i) => i.id === source)?.updated
    if (revision) revisions[source] = revision
  }
  // Build a transfer object explicitly. In particular a file's binding, any
  // retry, and context around a Quote excerpt all stay in the window.
  return {
    ...owner,
    id,
    name,
    question: draft.question,
    excerpts: draft.excerpts.map(({ id, title, locator, text }) => ({ id, title, locator, text })),
    needsFiles: draft.excerpts
      .filter(
        (e) =>
          draft.files?.some((b) => b.id === e.id) ||
          draft.pdfs?.some((b) => b.id === e.id) ||
          draft.needsFiles?.includes(e.id),
      )
      .map((e) => e.id),
    excluded: draft.excluded ?? [],
    onlyQuestion: draft.onlyQuestion ?? false,
    projectSources,
    sourceRevisions: revisions,
    fork: draft.fork,
  }
}
export function fromDevice(d: DeviceDraft): Draft {
  return {
    id: uid(),
    question: d.question,
    excerpts: d.excerpts,
    needsFiles: d.needsFiles,
    excluded: d.excluded,
    onlyQuestion: d.onlyQuestion,
    projectSources: d.projectSources,
    sourceRevisions: d.sourceRevisions,
    fork: d.fork ?? undefined,
  }
}
