import { example } from '../example'
import type { Project } from '../model'
import { buildContext, root } from '../workspace'
import type { Provider, Run, RunRequest, WorkspaceClient } from './contract'

export class WorkspaceConflict extends Error {}

async function api<T>(url: string, payload?: unknown, method = 'POST'): Promise<T> {
  let res: Response
  try {
    res = await fetch('/api/' + url, {
      method: payload === undefined ? 'GET' : method,
      headers: { 'X-Research-Workspace': '1', 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
  } catch {
    throw Error('Cannot reach the local server. Check that the workspace is running on this computer.')
  }
  const data = await res.json().catch(() => {
    throw Error('The local server returned an unreadable response.')
  })
  if (!res.ok) {
    const message = data?.error || 'Workspace unavailable.'
    if (url === 'projects' && res.status === 409) throw new WorkspaceConflict(message)
    throw Error(message)
  }
  return data
}

// Only the existing Node server expects context and task text in the request.
// Keep that wire format here so native commands can work from saved identifiers.
function buildRequest(project: Project, request: RunRequest) {
  const rework = request.type === 'rework'
  const items = project.items
    .filter((n) => (rework ? n.id === request.itemId : n.tasks.some((t) => t.selected && !t.done)))
    .map((n) => ({
      id: n.id,
      title: n.title,
      context: buildContext(project, n),
      tasks: n.tasks
        .filter((t) => rework || (t.selected && !t.done))
        .map(({ id, title, details, depth }) => ({ id, title, details, depth })),
      comments: rework ? n.comments.filter((c) => c.kind === 'instruction' && !c.resolved) : [],
    }))
  const { type, model, instructions, maxCalls } = request
  return { type, model, instructions, maxCalls, workers: rework ? [] : request.workers, items }
}

export function createHttpClient(): WorkspaceClient {
  let saved: { rev: number; projects: Project[] } = { rev: 0, projects: [] }
  let pending = Promise.resolve()

  function saveWorkspace(projects: Project[]) {
    // Each write replaces the full snapshot. A failed save can be retried with the next snapshot.
    pending = pending
      .catch(() => {})
      .then(async () => {
        const { rev } = await api<{ rev: number }>('projects', { rev: saved.rev, projects }, 'PUT')
        saved = { rev, projects }
      })
    return pending
  }

  return {
    async loadWorkspace(reload = false) {
      const fresh = await api<typeof saved>('projects')
      if (
        !Number.isSafeInteger(fresh?.rev) ||
        !Array.isArray(fresh?.projects) ||
        (reload && !fresh.projects.length) ||
        fresh.projects.some((p) => !p?.id || !Array.isArray(p.items) || !Array.isArray(p.links) || !root(p))
      )
        throw Error('The saved project list is incomplete.')
      // A failed read must leave both the old edits and the write revision
      // intact. Only an explicit reload can adopt a competing tab's revision.
      saved = fresh
      pending = Promise.resolve()
      if (!saved.projects.length) await saveWorkspace([example()])
      return saved.projects
    },
    saveWorkspace,
    listProviders: () => api<Provider[]>('models'),
    latestRun: () => api<Run | null>('job'),
    async startRun(request) {
      // The preview may include edits that are still being saved when Start is clicked.
      await pending
      const project = saved.projects.find((p) => p.id === request.projectId)
      if (!project || project.updated !== request.projectUpdatedAt)
        throw Error('The project changed. Review the latest version before starting.')
      return api<Run>('job', {
        projectId: project.id,
        rev: saved.rev,
        request: buildRequest(project, request),
      })
    },
    async cancelRun(id) {
      await api('cancel', { id })
    },
  }
}
