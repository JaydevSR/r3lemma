import type { ReadingLine } from './readingPosition'
import { uid } from '../model'
import type { Anchor } from './quote'
import type { Visit, VisitLog } from '../desktop/history'
import type { DeleteTarget, Project as DesktopProject } from '../platform/desktop'
import type { Activity } from '../Simulation'
import type { Concern } from '../impact'
import type { WorkScope } from '../platform/desktop'

export type Excerpt = { id: string; title: string; text: string; locator: string }
export type Submission = {
  id: string
  projectId?: string
  threadId?: string
  fork?: Fork
  question: string
  excerpts: Excerpt[]
  externalAnswer?: string | null
  imported?: 'handoff' | 'transcript' | null
}
export type Turn = Submission & { created: string; threadId: string; runs: string[] }
export type Fork = { turnId: string; quote: string; alternative?: string | null; anchor?: Anchor | null }
export type Thread = { id: string; title: string; fork?: Fork | null; automatic: boolean }
export type Topic = { id: string; title: string; turns: string[]; aliases: string[]; section: string }
export type Note = { id: string; text: string; turnId: string; scope: 'private' | 'branch' | 'project' }
export type Organization = {
  topics: Topic[]
  hidden: string[]
  names: Record<string, string>
  kept: Record<string, string>
  notes: Note[]
}
export type Decision = { runId: string; index: number; accepted: boolean; created?: string }
export type Journal = {
  revision: number
  threads: Thread[]
  turns: Turn[]
  decisions: Decision[]
  organization: Organization
}
export type Jump = {
  turnId: string
  quote: string
  thread?: string
  offset?: number
  runId?: string
  line?: ReadingLine
  anchor?: Anchor | null
  question?: boolean
}
export type Navigation = {
  jump?: Jump
  arrived: () => void
  go: (turnId: string, quote?: string, anchor?: Anchor | null, question?: boolean) => void
  back?: () => void
  section: string
  open: (id: string, origin?: Jump) => void
  review: (scope: WorkScope) => void
  runs: (runId?: string, taskId?: string) => void
  inbox: (key: string) => void
  concerns: Concern[]
  fileChecks: import('../impact').Files
}
export type Material = Excerpt & { revision: string | null; body?: string }
export type Suggestion = {
  kind: 'correct' | 'rewrite' | 'remember' | 'investigate' | 'explore' | 'cite' | 'object' | 'draft'
  targetId: string
  revision: string
  quote: string
  text: string
}
export type ConversationRecord = {
  comparison?: { firstRun: string; secondModel: string }
  materials: Material[]
  history: string[]
  omissions?: Omission[]
  guidance: string[]
  title: string | null
  topic: string | null
  citations: { id: string; locator: string }[]
  suggestions: Suggestion[]
}
export type Omission = {
  id: string
  kind: 'excerpt' | 'exchange' | 'earlierSource'
  title?: string
  reason: 'questionOnly' | 'excluded' | 'missingReply' | 'unfinishedReply' | 'doesNotFit' | 'afterLimit' | 'notReattached'
  bytes: number | null
  remaining: number | null
  attempt: string | null
}
export type Candidate = { name: string; token?: string; problem?: string }
export type SelectedText = { name: string; text: string; digest: string }
export type FileBinding = { id: string; token: string; digest: string; start: number; end: number }
export type PdfBinding = FileBinding & { page: number }
export type PdfAttachment = { binding: PdfBinding; excerpt: Excerpt }
export type PdfReview = {
  page: number
  start: number
  end: number
  original: string
  title: string
  label: string
  detail: string
  text: string
  uncertain: boolean
}
export type Scope = {
  projectSources?: string[]
  excluded?: string[]
  onlyQuestion?: boolean
  retryRun?: string
  files?: FileBinding[]
  pdfs?: PdfBinding[]
}
export type ChatRequest = Scope & { input: Submission; model: string; inherit: boolean; section?: string }
export type ChatPreview = {
  digest: string
  text: string
  limit: number
  record: ConversationRecord
  omitted: string[]
}
export type ComparisonPreview = {
  comparisonId: string
  approval: string
  preview: ChatPreview
  firstModel: string
  secondModel: string
  secondLimit: number
}
export type ComparisonDraft = {
  request: ChatRequest
  digest: string
  saved: (project: DesktopProject) => void
  refresh: () => void
}
export type Draft = Scope & {
  id: string
  watch?: string[]
  question: string
  excerpts: Excerpt[]
  fork?: Fork
  sourceRevisions?: Record<string, string>
  quotes?: Record<string, Fork>
  needsFiles?: string[]
}
export type DraftOwner = { projectId: string; threadId: string }
export type DeviceDraft = DraftOwner & {
  id: string
  name: string
  question: string
  excerpts: Excerpt[]
  needsFiles: string[]
  excluded: string[]
  onlyQuestion: boolean
  projectSources: string[]
  sourceRevisions: Record<string, string>
  fork?: Fork
}
export type DraftIndex = { here: { id: string; name: string; savedAt: string }[]; ids: string[] }
export function blank(): Draft {
  return { id: uid(), question: '', excerpts: [] }
}
export type Parked = { id: string; key: string; name: string; discussion: string; draft: Draft }
export function hasDraft(draft: Draft) {
  return !!(draft.question || draft.excerpts.length || draft.projectSources?.length)
}

// Drafts stay in this window. A project ID and thread ID both matter after restore.
export class ConversationMemory {
  // File picker grants expire with this window. A retained file check is
  // created only as part of saving the matching Data item.
  evidenceFiles = new Map<string, { binding: FileBinding; watch: boolean }>()
  drafts = new Map<string, Draft>()
  parked = new Map<string, Parked>()
  discussionLabels = new Map<string, string>()
  models = new Map<string, string>()
  copied = new Map<string, Submission>()
  selected = new Map<string, string>()
  scroll = new Map<string, number>()
  lines = new Map<string, ReadingLine>()
  // Neighboring answer text stays in this window. Never copy it into a project.
  keptOrigins = new Map<string, Anchor>()
  carets = new Map<string, [number, number, 'forward' | 'backward' | 'none']>()
  pending() {
    return [...this.drafts].filter(([, draft]) => hasDraft(draft))
  }
  get dirty() {
    return this.pending().length > 0 || this.parked.size > 0
  }
}

export type ResumeTarget =
  | { project: string; thread: string; parked?: string }
  | { project: string; run: string }
  | { project: string; visit: Visit }
export type Session = {
  remove: (target: DeleteTarget) => void
  resume?: ResumeTarget
  arrived: () => void
  draftsChanged: () => void
  activity: Activity
  compare: (draft: ComparisonDraft) => void
  pausedComparison?: { first: string; resume: () => void }
  visits: VisitLog
  navigationProblem: (message: string) => void
  runOwner: string
  showRun: () => void
  memory: ConversationMemory
  display: (p: DesktopProject) => void
  lock: (busy: boolean) => void
  connect: (provider?: 'local' | 'codex' | 'claude') => void
  settingsOpen: boolean
  theme: string
}
