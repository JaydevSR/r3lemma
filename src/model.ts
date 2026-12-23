export const kinds = [
  'Section',
  'Reference',
  'Literature',
  'Data',
  'Code',
  'Theory',
  'Result',
  'Note',
] as const
export const statuses = ['Open', 'In progress', 'In review', 'Complete'] as const
export const depths = [
  'Quick assessment',
  'Targeted investigation',
  'Detailed analysis',
  'Exploratory research',
  'Publication-ready',
] as const
export type Kind = (typeof kinds)[number]
export type Status = (typeof statuses)[number]
export type Depth = (typeof depths)[number]
export type Task = {
  id: string
  title: string
  details: string
  depth: Depth
  selected: boolean
  done: boolean
  result?: string
  resultRunId?: string
}
export type CommentSource = {
  itemId: string
  revision: string
  field:
    | 'general'
    | 'title'
    | 'status'
    | 'objective'
    | 'motivation'
    | 'summary'
    | 'guidance'
    | 'citation'
    | 'year'
    | 'url'
    | 'taskTitle'
    | 'details'
    | 'depth'
    | 'result'
    | 'link'
    | 'section'
    | 'history'
  taskId?: string
  targetId?: string
  line?: number
}
export type Comment = {
  id: string
  anchor: string
  quote: string
  source?: CommentSource
  body: string
  kind: 'instruction' | 'information'
  created: string
  resolved: boolean
}
export type Entry = {
  assessment?: import('./review').Assessment
  versions?: InputPin[]
  id: string
  created: string
  body: string
}
export type Item = {
  passageEdits?: { id: string; text: string }[]
  passages?: {
    id: string
    turnId: string
    runId?: string
    quote: string
    created: string
    dependencies: string[]
  }[]
  excerptOrigin?: { turnId: string; excerptId: string }
  locator?: string
  dismissedAnswers?: string[]
  reviewLog?: import('./decisions').ReviewRecord[]
  assessment?: import('./review').Assessment
  id: string
  kind: Kind
  title: string
  parentId?: string
  status: Status
  objective: string
  motivation?: string
  summary: string
  guidance: string
  tasks: Task[]
  comments: Comment[]
  history: Entry[]
  citation?: string
  url?: string
  year?: string
  updated: string
  contextIds?: string[]
  versions?: FileVersion[]
  inputVersions?: InputPin[]
  origin?: { runId: string; taskId: string; itemId: string }
}
// A recorded code or data file. Status checks compare its digest with the current file.
export type FileVersion = {
  id: string
  path: string
  sha256: string
  size: number
  modified: string
  recorded: string
  revision?: string
}
export function fileLabel(path: string) {
  return path.replace(/^attached\/[0-9a-f-]{36}\//, 'Attachment · ')
}
// A finding's explicit choice of one recorded version of an input item.
export type InputPin = { itemId: string; versionId: string; pinned: string }
export type Link = { id: string; from: string; to: string; label: string; locator?: string }
export type Project = {
  id: string
  title: string
  items: Item[]
  links: Link[]
  color: string
  updated: string
  lastRunId?: string
}
export type Update = (fn: (draft: Project) => void) => void
export const uid = () => crypto.randomUUID()
export const now = () => new Date().toISOString()
export const entry = (body: string): Entry => ({ id: uid(), body, created: now() })
export const newItem = (title: string, kind: Kind = 'Section', parentId?: string): Item => ({
  id: uid(),
  title,
  kind,
  parentId,
  status: 'Open',
  objective: '',
  summary: '',
  guidance: '',
  tasks: [],
  comments: [],
  history: [],
  updated: now(),
})
