import { Channel, invoke } from '@tauri-apps/api/core'
import { open, save } from '@tauri-apps/plugin-dialog'
import type { Project as Document, FileVersion } from '../model'
import type {
  Journal,
  Submission,
  ChatPreview,
  ChatRequest,
  ComparisonPreview,
  ConversationRecord,
  Decision,
  Organization,
  Candidate,
  SelectedText,
  Excerpt as ConversationExcerpt,
  FileBinding,
  DraftOwner,
  DeviceDraft,
  DraftIndex,
  PdfReview,
  PdfAttachment,
} from '../conversation/types'

export type Location = { id: string; title: string; folder: string }
export type DeleteTarget =
  | { kind: 'project' }
  | { kind: 'discussion'; id: string }
  | { kind: 'item'; id: string }
export type Unsent = DraftOwner & { id: string; question: string }
export type AppUpdate = {
  current: string
  available: { version: string; notes: string | null } | null
  unavailable: string | null
}
export type SelectedPdf = { token: string; name: string; digest: string }
export type Project = Location & { question: string; revision: number; document: Document; journal: Journal }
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
  | { kind: 'selected'; taskIds: string[] }
  | { kind: 'retry'; runId: string; taskIds: string[] }
  | { kind: 'delegate'; runId: string; taskId: string; quote?: string }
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
    role: 'orchestrator' | 'worker' | 'rework' | 'context' | 'conversation'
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
export type Excerpt = {
  id: string
  title: string
  text: string
  kind: 'Note' | 'Reference'
  locator?: string
}
export type ProjectSource = { title: string; excerpt: ConversationExcerpt; binding: FileBinding }
export type FileChoice = { source: ProjectSource; include: boolean; keep: boolean }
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
  textSources?: { source: Excerpt; include: boolean; keep: boolean }[]
  fileSources?: FileChoice[]
  inherit?: boolean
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
  chat?: ConversationRecord
  delegatedFrom?: { runId: string; taskId: string } | null
  projectId: string
  started: string
  session?: string
  state: string
  skill: string
  digest: string
  settings: RunSettings
  calls: number
  attempts: {
    launchedAt?: string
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
  inspection?: {
    title: string
    answer: string
    request: string
    revisions: Record<string, string>
    inputs: { id: string; excerptLines: [number, number] | null }[]
  }
  blocked: string | null
  digest: string | null
  originalRequest: string | null
  changes: {
    name: string
    itemId: string | null
    recorded: string | null
    current: string | null
    currentRevision: string | null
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
  deleteRecord: ({ id, folder, revision, journal }: Project, target: DeleteTarget) =>
    command<Project | null>('delete_record', {
      deletion: { id, folder, revision, journalRevision: journal.revision, target },
    }),
  checkUpdate: () => command<AppUpdate>('check_app_update'),
  downloadUpdate: (version: string, report: (percent: number) => void) => {
    const progress = new Channel<number>()
    progress.onmessage = report
    return command<void>('download_app_update', { version, progress })
  },
  installUpdate: (version: string) => command<void>('install_app_update', { version }),
  saveConversation: (input: Submission) => command<Project>('save_conversation', { input }),
  saveRecovery: (session: string, drafts: Unsent[]) => command<void>('save_recovery', { session, drafts }),
  recoverQuestions: (session: string, owner: DraftOwner) =>
    command<Unsent[]>('recover_questions', { session, ...owner }),
  forgetRecovery: (id?: string) => command<void>('forget_recovery', { id }),
  undoBranch: (p: Project, thread: string) =>
    command<Project>('edit_conversation', {
      edit: { id: p.id, revision: p.revision, journalRevision: p.journal.revision, rejoin: thread },
    }),
  position: (id: string, position?: [string, number]) =>
    command<[string, number] | null>('discussion_position', { id, position }),
  editConversation: (p: Project, document?: Document, decision?: Decision, organization?: Organization, watch?: FileBinding[]) =>
    command<Project>('edit_conversation', {
      edit: {
        id: p.id,
        revision: p.revision,
        journalRevision: p.journal.revision,
        document,
        decision,
        organization,
        watch,
      },
    }),
  previewTurn: (request: ChatRequest) => command<ChatPreview>('preview_turn', { request }),
  prepareComparison: (request: ChatRequest, digest: string, secondModel: string) =>
    command<ComparisonPreview>('prepare_comparison', { request, digest, secondModel }),
  reviewSecond: (comparisonId: string) => command<ComparisonPreview>('review_second', { comparisonId }),
  withdrawSecond: ({ comparisonId, approval }: ComparisonPreview) =>
    command<void>('withdraw_second', { comparisonId, approval }),
  approveComparison: ({ comparisonId, approval }: ComparisonPreview) =>
    command<Progress>('approve_comparison', { comparisonId, approval }),
  cancelComparison: (comparisonId: string) => command<void>('cancel_comparison', { comparisonId }),
  listDrafts: (owner: DraftOwner) => command<DraftIndex>('list_device_drafts', owner),
  keepDraft: (draft: DeviceDraft) => command<void>('keep_device_draft', { draft }),
  readDraft: (owner: DraftOwner, id: string) => command<DeviceDraft>('read_device_draft', { ...owner, id }),
  deleteDrafts: (ids: string[]) => command<void>('delete_device_drafts', { ids }),
  sendTurn: (request: ChatRequest, digest: string) => command<Progress>('send_turn', { request, digest }),
  quota: () => command<WindowUsage[]>('codex_quota'),
  defaults: (id = '') => command<Defaults>('role_defaults', { id }),
  setRole: (id: string, role: string, choice: string | null) => command<void>('set_role', { id, role, choice }),
  previewDraft: (brief: Brief, model: string, scenario: string) =>
    command<DraftPreview>('preview_draft', { brief, model, scenario }),
  generateDraft: async (
    id: string,
  ): Promise<{ launched: true; outline: Outline } | { launched: boolean; message: string }> => {
    try {
      return { launched: true, outline: await invoke<Outline>('generate_draft', { id }) }
    } catch (e) {
      if (e && typeof e === 'object' && 'launched' in e && 'message' in e)
        return { launched: e.launched === true, message: String(e.message) }
      throw e
    }
  },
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
  create: (folder: string, title: string, question: string, sources?: ProjectSource[]) =>
    command<Project>('create_project', { folder, title, question, sources }),
  open: (id: string) => command<Project>('open_project', { id }),
  locate: (id: string, folder: string) => command<Project>('locate_project', { id, folder }),
  save: (id: string, revision: number, question: string) =>
    command<Project>('save_question', { id, revision, question }),
  saveDocument: (id: string, revision: number, document: Document) =>
    command<Project>('save_document', { id, revision, document }),
  search: (id: string, text: string) => command<Hit[]>('search_project', { id, text }),
  workPreview: (id: string, revision: number, scope: WorkScope, settings?: RunSettings, saveDigest?: string) =>
    command<WorkPreview>('work_preview', { id, revision, scope, settings, saveDigest }),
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
  reveal: (id: string, path: string, kind: 'project' | 'export' | 'backup') =>
    command<void>('reveal_location', { id, path, kind }),
  backup: (id: string, folder: string) => command<BackupReport>('backup_project', { id, folder }),
  restore: (source: string, folder: string) => command<Project>('restore_project', { source, folder }),
  chooseSource: () => open({ filters, title: 'Choose a JSON project or workspace' }),
  chooseManuscript: () => open({
    filters: [{ name: 'Markdown or LaTeX draft', extensions: ['md', 'markdown', 'tex'] }],
    title: 'Check kept wording against a draft',
  }),
  chooseSection: () => save({
    filters: [{ name: 'Markdown section', extensions: ['md'] }],
    title: 'Save a new copy of this section',
    defaultPath: 'section.md',
  }),
  exportSection: (id: string, revision: number, section: string, destination: string) =>
    command<void>('export_section', { id, revision, section, destination }),
  chooseHandoff: () =>
    save({
      filters: [{ name: 'Offline finding review', extensions: ['html'] }],
      title: 'Save finding review',
      defaultPath: 'finding.html',
    }),
  handoff: (record: import('../handoff').Handoff, destination?: string, approved?: string) =>
    command<string>('finding_handoff', { record, destination, approved }),
  chooseExport: () => save({ filters, title: 'Export project', defaultPath: 'project.json' }),
  choosePreset: (writing: boolean) =>
    writing
      ? save({ filters, title: 'Save display preset', defaultPath: 'display.json' })
      : open({ filters, title: 'Choose a display preset' }),
  readPreset: (source: string) => command<unknown>('inspect_display_preset', { source }),
  writePreset: (destination: string, preset: import('../desktop/presets').NamedDisplay) =>
    command<void>('export_display_preset', {
      destination,
      preset: { version: 1, name: preset.name, values: preset.values },
    }),
  chooseFolder: () => open({ directory: true, title: 'Choose a project folder' }),
  recordInput: (id: string, path: string) => command<Omit<FileVersion, 'id'>>('record_input', { id, path }),
  checkInputs: (id: string, paths: string[]) => command<FileState[]>('check_inputs', { id, paths }),
  setAttachmentCheck: (id: string, itemId: string, alias: string, path: string | null) =>
    command<void>('set_attachment_check', { id, itemId, alias, path }),
  chooseInput: () => open({ title: 'Choose a code or data file' }),
  chooseTexts: () => open({ multiple: true, title: 'Choose text files' }),
  choosePdf: () => open({ title: 'Read one PDF locally', filters: [{ name: 'PDF', extensions: ['pdf'] }] }),
  selectPdf: (path: string) => command<SelectedPdf>('select_pdf', { path }),
  readPdf: (token: string) => command<ArrayBuffer>('read_pdf', { token }),
  displayPdfPage: (token: string, page: { page: number; count: number; label?: string; text: string }) =>
    command<void>('display_pdf_page', { token, page }),
  attachPdf: (token: string, choice: PdfReview) => command<PdfAttachment>('attach_pdf_passage', { token, choice }),
  checkPdfPassage: (value: PdfAttachment) => command<void>('check_pdf_passage', value),
  checkPdf: (token: string) => command<void>('check_pdf', { token }),
  closePdf: (token: string) => command<void>('close_pdf', { token }),
  chooseResearch: () => open({ directory: true, title: 'Inspect a research folder' }),
  listTexts: (paths: string[]) => command<Candidate[]>('list_text_files', { paths }),
  readText: (token: string) => command<SelectedText>('read_text_file', { token }),
}
