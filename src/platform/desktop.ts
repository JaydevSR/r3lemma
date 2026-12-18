import { invoke } from '@tauri-apps/api/core'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { confirm, open, save } from '@tauri-apps/plugin-dialog'
import type { Project as Document, FileVersion } from '../model'

export type Location = { id: string; title: string; folder: string }
export type Project = Location & { question: string; revision: number; document: Document }
export type Preview = {
  title: string
  root: string
  sections: number
  evidence: number
  tasks: number
  links: number
  digest: string
}
export type BackupReport = { files: number; external: string[]; missing: string[] }
// `unchecked` paths were never chosen on this computer and were not opened.
export type FileState = { path: string; sha256?: string; state: 'present' | 'missing' | 'unchecked' }
export type Hit = { id: string; title: string; kind: string; excerpt: string }
export type WorkScope =
  | { kind: 'batch' }
  | { kind: 'retry'; runId: string; taskIds: string[] }
  | { kind: 'delegate'; runId: string; taskId: string }
  | { kind: 'context'; itemId: string; taskId?: string }
  | { kind: 'rework'; itemId: string }
export type Defaults = { personal: Record<string, string>; project: Record<string, string> }
export type WorkPreview = {
  origins: string[]
  blocked: string | null
  settings: RunSettings
  digest: string
  savedAt: string | null
  current: boolean
  messages: {
    role: 'orchestrator' | 'worker' | 'rework' | 'context'
    itemId: string | null
    taskId: string | null
    text: string
    evidenceIds: string[]
    sources: { id: string; revision: string }[]
  }[]
}
export type WindowUsage = { used: number; minutes: number | null; reset: number | null }
export type ModelInfo = {
  capacity?: number
  observed?: number
  id: string
  name: string
  efforts: string[]
  priority: boolean
  aliases?: string[]
  legacy?: boolean
  source: 'bundled' | 'alias' | 'reported' | 'local' | 'custom'
  favorite: boolean
}
export type ProviderEdit =
  | { kind: 'server'; port: number | null }
  | { kind: 'refresh'; port: number }
  | { kind: 'custom'; choice: string; add: boolean }
  | { kind: 'favorite'; choice: string; favorite: boolean }
export type ProviderStatus = {
  provider: 'codex' | 'claude' | 'local'
  installed: boolean
  capable: boolean
  note: string
  models: ModelInfo[]
  port: number | null
  catalogNote: string
}
export type Excerpt = { id: string; title: string; text: string; kind: 'Note' | 'Reference' }
export type DraftSection = {
  id: string
  parentId: string | null
  title: string
  purpose: string
  hypothesis: string
  question: string
  sourceIds: string[]
  tasks: { id: string; title: string; details: string; comment?: string }[]
  comment?: string
}
export type Outline = { sections: DraftSection[] }
export type Brief = {
  title: string
  question: string
  contribution: string
  constraints: string
  sources: Excerpt[]
}
export type DraftPreview = { id: string; text: string; model: string }
export type RunSettings = {
  mode: 'Supervised' | 'Automatic' | 'Manual'
  localOnly: string[]
  pins: Record<string, string>
  inheritModel: boolean
  inheritWorkers: boolean
  model: string
  workers: string[]
  limit: number
  preferences: string
  instructions: string
  scenario: string
}
export type Simulation = {
  id: string
  delegatedFrom?: { runId: string; taskId: string } | null
  projectId: string
  started: string
  state: string
  skill: string
  digest: string
  settings: RunSettings
  calls: number
  attempts: {
    request: WorkPreview['messages'][number]
    title: string
    depth: string | null
    model: string
    state: string
    response: unknown
    note: string
    usage?: {
      input: number | null
      output: number | null
      cache_read: number | null
      cache_write: number | null
      at: number
    }
    findingId: string | null
  }[]
}
export type Progress = { run: Simulation; project: Project }
export type EvidenceReview = {
  blocked: string | null
  digest: string | null
  originalRequest: string | null
  changes: {
    name: string
    itemId: string | null
    recorded: string | null
    current: string | null
  }[]
}
const filters = [{ name: 'JSON project or workspace', extensions: ['json'] }]

async function command<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(name, args)
  } catch (reason) {
    throw reason instanceof Error ? reason : new Error(String(reason))
  }
}

export const desktop = {
  quota: () => command<WindowUsage[]>('codex_quota'),
  defaults: (id = '') => command<Defaults>('role_defaults', { id }),
  setRole: (id: string, role: string, choice: string | null) =>
    command<void>('set_role', { id, role, choice }),
  previewDraft: (brief: Brief, model: string, scenario: string) =>
    command<DraftPreview>('preview_draft', { brief, model, scenario }),
  generateDraft: (id: string) => command<Outline>('generate_draft', { id }),
  discardDraft: (id: string) => command<void>('discard_draft', { id }),
  approveDraft: (id: string, folder: string, outline: Outline) =>
    command<Project>('approve_draft', { id, folder, outline }),
  providers: () => command<ProviderStatus[]>('list_providers'),
  refreshProviders: () => command<ProviderStatus[]>('refresh_providers'),
  providerAccount: (provider: 'codex' | 'claude', action: 'status' | 'login' | 'logout' | 'cancel') =>
    command<'signedIn' | 'signedOut' | 'unknown'>('provider_account', { provider, action }),
  editProvider: (change: ProviderEdit) => command<ProviderStatus[]>('edit_provider', { change }),
  favoriteModel: (choice: string, favorite: boolean) =>
    command<ProviderStatus[]>('edit_provider', { change: { kind: 'favorite', choice, favorite } }),
  list: () => command<Location[]>('list_projects'),
  create: (folder: string, title: string, question: string) =>
    command<Project>('create_project', { folder, title, question }),
  open: (id: string) => command<Project>('open_project', { id }),
  locate: (id: string, folder: string) => command<Project>('locate_project', { id, folder }),
  save: (id: string, revision: number, question: string) =>
    command<Project>('save_question', { id, revision, question }),
  saveDocument: (id: string, revision: number, document: Document) =>
    command<Project>('save_document', { id, revision, document }),
  search: (id: string, text: string) => command<Hit[]>('search_project', { id, text }),
  workPreview: (
    id: string,
    revision: number,
    scope: WorkScope,
    settings?: RunSettings,
    saveDigest?: string,
  ) => command<WorkPreview>('work_preview', { id, revision, scope, settings, saveDigest }),
  startSimulation: (id: string, scope: WorkScope, digest: string) =>
    command<Simulation>('start_simulation', { id, scope, digest }),
  waitForReply: (id: string, runId: string, attempt: number) =>
    command<void>('wait_for_reply', { id, runId, attempt }),
  advance: (id: string, runId: string, attempt: number) =>
    command<Progress | null>('advance_simulation', { id, runId, attempt }),
  decidePlan: (id: string, runId: string, assignments: Record<string, string> | null) =>
    command<Simulation>('decide_plan', { id, runId, assignments }),
  stop: (id: string, runId: string) => command<Simulation>('stop_run', { id, runId }),
  history: (id: string) => command<Simulation[]>('run_history', { id }),
  reminders: (id: string) => command<import('../ReviewInbox').Reminder[]>('review_reminders', { id }),
  compareEvidence: (id: string, runId: string, taskId: string, findingId?: string) =>
    command<EvidenceReview>('compare_evidence', { id, runId, taskId, findingId }),
  promote: (id: string, runId: string, taskId: string, reviewedChanges: string | null) =>
    command<Progress>('promote_result', { id, runId, taskId, reviewedChanges }),
  rebuild: (id: string) => command<void>('rebuild_index', { id }),
  preview: (source: string) => command<Preview[]>('preview_import', { source }),
  import: (source: string, selection: string, folder: string) =>
    command<Project>('import_project', { source, selection, folder }),
  export: (id: string, destination: string) => command<void>('export_project', { id, destination }),
  backup: (id: string, folder: string) => command<BackupReport>('backup_project', { id, folder }),
  restore: (source: string, folder: string) => command<Project>('restore_project', { source, folder }),
  chooseSource: () => open({ filters, title: 'Choose a JSON project or workspace' }),
  chooseHandoff: () =>
    save({
      filters: [{ name: 'Offline finding review', extensions: ['html'] }],
      title: 'Save finding review',
      defaultPath: 'finding.html',
    }),
  handoff: (record: import('../handoff').Handoff, destination?: string, approved?: string) =>
    command<string>('finding_handoff', { record, destination, approved }),
  chooseExport: () => save({ filters, title: 'Export project', defaultPath: 'project.json' }),
  chooseFolder: () => open({ directory: true, title: 'Choose a project folder' }),
  recordInput: (id: string, path: string) => command<Omit<FileVersion, 'id'>>('record_input', { id, path }),
  checkInputs: (id: string, paths: string[]) => command<FileState[]>('check_inputs', { id, paths }),
  chooseInput: () => open({ title: 'Choose a code or data file' }),
}

export function guardDesktopClose() {
  return getCurrentWindow().onCloseRequested(async (event) => {
    if (document.querySelector('[data-busy="true"]')) {
      event.preventDefault()
      return
    }
    if (!document.querySelector('[data-unsaved="true"]')) return
    const discard = await confirm('Close the workspace and discard your unsaved changes?', {
      kind: 'warning',
      okLabel: 'Discard changes',
      cancelLabel: 'Keep editing',
    })
    if (!discard) event.preventDefault()
  })
}
