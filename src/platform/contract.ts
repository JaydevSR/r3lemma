import type { Project, Task } from '../model'

export type Provider = { id: string; name: string; available: boolean }
export type ModelChoice = { provider: string; model: string }
export type Result = {
  itemId: string
  taskId?: string
  summary: string
  model: string
  objective?: string
  title?: string
  guidance?: string
  tasks?: Pick<Task, 'id' | 'title' | 'details'>[]
  addressedCommentIds?: string[]
  reviewNote?: string | null
}
export type Run = {
  id: string
  type: 'batch' | 'rework'
  projectId: string
  versions: Record<string, string>
  state: 'working' | 'failed' | 'cancelled' | 'done'
  created: string
  logs: string[]
  error?: string
  results: Result[]
  calls: number
}
export type RunRequest = {
  projectId: string
  projectUpdatedAt: string
  model: ModelChoice
  instructions: string
  maxCalls: number
} & ({ type: 'rework'; itemId: string } | { type: 'batch'; workers: ModelChoice[] })

export interface WorkspaceClient {
  // Temporary snapshot operations while the browser prototype uses a single JSON file.
  loadWorkspace(reload?: boolean): Promise<Project[]>
  saveWorkspace(projects: Project[]): Promise<void>
  listProviders(): Promise<Provider[]>
  startRun(request: RunRequest): Promise<Run>
  latestRun(): Promise<Run | null>
  cancelRun(id: string): Promise<void>
}
