import { RichText } from './RichText'
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronRight,
  Circle,
  CircleCheck,
  FileText,
  GitBranch,
  History,
  Layers,
  Link2,
  ListChecks,
  MessageCircle,
  MessageSquarePlus,
  Pencil,
  Plus,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'
import { depths, entry, newItem, now, statuses, uid } from './model'
import type { Comment, CommentSource, Depth, Item, Link, Project, Status, Task, Update } from './model'
import { duplicateReference, sourceUrl } from './references'
import { Modal, wrapDialogTab } from './Dialogs'
import { lineKey, useInspectorPosition } from './inspectorPosition'
import './inspector.css'

// Desktop only: recording and checking file versions needs local file access.
const InputVersions =
  import.meta.env.MODE === 'desktop'
    ? lazy(() => import('./InputVersions').then((m) => ({ default: m.InputVersions })))
    : undefined

type Props = {
  project: Project
  item: Item
  update: Update
  onClose: () => void
  onDelete?: () => void
  askDiscard?: (proceed: () => void) => void
  onOpen: (id: string) => void
  onRework?: () => void
  onContext?: (taskId?: string) => void
  onRuns?: (runId?: string, taskId?: string) => void
  sourceEvidence?: (open: Props['onOpen']) => ReactNode
  runStatus?: string
  pending?: boolean
  failure?: ReactNode
  message?: ReactNode
  requireRootQuestion?: boolean
  projectLabel?: string
  onLink: () => void
  onAddChild: () => void
}
type Anchor = Pick<Comment, 'anchor' | 'quote' | 'source'>
type Target = Omit<CommentSource, 'itemId' | 'revision'>
type Panel =
  | { kind: 'task'; taskId: string }
  | { kind: 'edit-task'; taskId?: string }
  | { kind: 'edit-item' }
  | { kind: 'comment'; target: Anchor; taskId?: string }
type Tab = 'Overview' | 'Comments' | 'Connections' | 'History'

export const depthExplanations: Record<Depth, string> = {
  'Quick assessment': 'Give an initial assessment using what is already known.',
  'Targeted investigation': 'Choose the shortest reliable route to answer this question.',
  'Detailed analysis': 'Include the derivation, checks and limitations.',
  'Exploratory research': 'Compare plausible alternatives and identify open questions.',
  'Publication-ready': 'Verify the evidence and prepare text suitable for the paper.',
}
const timestamp = (value: string) =>
  new Date(value).toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
const field = (form: FormData, key: string) => String(form.get(key) || '').trim()

function linkText(project: Project, link: Link) {
  const title = (id: string) => project.items.find((n) => n.id === id)?.title
  return [title(link.from), link.label, title(link.to)].join(' ') + (link.locator ? ' · ' + link.locator : '')
}

function sourceText(project: Project, item: Item, source: Target) {
  const { field, taskId, targetId } = source
  switch (field) {
    case 'general':
      return item.title
    case 'taskTitle':
    case 'details':
    case 'depth':
    case 'result': {
      const task = item.tasks.find((t) => t.id === taskId)
      return task && (task[field === 'taskTitle' ? 'title' : field] ?? '')
    }
    case 'link': {
      const link = project.links.find((l) => l.id === targetId && (l.from === item.id || l.to === item.id))
      return link && linkText(project, link)
    }
    case 'section':
      return project.items.find((n) => n.id === targetId && (n.parentId === item.id || n.id === item.parentId))
        ?.title
    case 'history':
      return item.history.find((e) => e.id === targetId)?.body
    default:
      return item[field] ?? ''
  }
}

// Old browser comments have display names only. Avoid guessing task or link IDs.
const legacyFields = new Map<string, Target['field']>([
  ['General', 'general'],
  ['Title', 'title'],
  ['Status', 'status'],
  ['Objective', 'objective'],
  ['Current understanding', 'summary'],
  ['Guidance', 'guidance'],
  ['Citation', 'citation'],
  ['Year', 'year'],
  ['Source', 'url'],
])
function legacyTarget(anchor: string): Target | undefined {
  const field = legacyFields.get(anchor.replace(/ · line \d+$/, ''))
  if (!field) return
  return ['general', 'title', 'status'].includes(field) ? { field } : { field, line: 1 }
}

// Keep the stored source immutable. A shifted quote is safe to follow only within
// the same field of the same item or task and only when it has a single match.
function currentTarget(project: Project, item: Item, comment: Anchor): Target | undefined {
  if (comment.source && comment.source.itemId !== item.id) return
  const source = comment.source ?? legacyTarget(comment.anchor)
  const { quote } = comment
  if (!source) return
  if (source.field === 'general') return source
  const text = sourceText(project, item, source)
  if (typeof text !== 'string') return
  if (!source.line) return text === quote ? source : undefined
  const rows = text.split(/\r?\n/)
  const index = rows.indexOf(quote)
  if (index >= 0 && rows.lastIndexOf(quote) === index) return { ...source, line: index + 1 }
}

function sameTarget(a: Target | undefined, b: Target) {
  return a?.field === b.field && a.taskId === b.taskId && a.targetId === b.targetId && a.line === b.line
}

function previousText<T extends object>(before: T, after: Partial<T>, keys: (keyof T)[]) {
  return keys
    .filter((key) => key in after && (before[key] ?? '') !== (after[key] ?? ''))
    .map((key) => 'Previous ' + String(key) + ' — ' + (before[key] || '(empty)'))
}

function BranchPosition({ item, items, parents }: { item: Item; items: Item[]; parents: Item[] }) {
  const [parent, setParent] = useState(item.parentId)
  const siblings = items.filter((n) => n.parentId === parent)
  const next = parent === item.parentId ? siblings[siblings.findIndex((n) => n.id === item.id) + 1] : undefined
  return (
    <>
      <label className="ins-field">
        Parent section
        <select
          name="parent"
          aria-label="Parent section"
          value={parent}
          onChange={(e) => setParent(e.target.value)}
        >
          {parents.map((n) => (
            <option key={n.id} value={n.id}>
              {n.title}
            </option>
          ))}
        </select>
      </label>
      <label className="ins-field">
        Position
        <select key={parent} name="before" aria-label="Position" defaultValue={next?.id ?? ''}>
          {siblings
            .filter((n) => n.id !== item.id)
            .map((n) => (
              <option key={n.id} value={n.id}>
                Before {n.title}
              </option>
            ))}
          <option value="">Last</option>
        </select>
      </label>
    </>
  )
}

function DepthPicker({ depth, onChange }: { depth: Depth; onChange?: (depth: Depth) => void }) {
  const [picked, setPicked] = useState(depth)
  const selected = onChange ? depth : picked
  return (
    <label className="ins-field">
      Depth
      <select
        name="depth"
        aria-label="Depth"
        value={selected}
        onChange={(e) => (onChange ?? setPicked)(e.target.value as Depth)}
      >
        {depths.map((d) => (
          <option key={d}>{d}</option>
        ))}
      </select>
      <small>{depthExplanations[selected]}</small>
    </label>
  )
}

export function Inspector({
  project,
  item,
  update,
  onClose,
  onDelete,
  askDiscard,
  onOpen,
  onRework,
  onContext,
  onRuns,
  sourceEvidence,
  runStatus,
  pending,
  failure,
  message,
  requireRootQuestion = false,
  projectLabel = project.title,
  onLink,
  onAddChild,
}: Props) {
  const [tab, setTab] = useState<Tab>('Overview')
  const [panel, setPanel] = useState<Panel | null>(null)
  const [mode, setMode] = useState<Comment['kind']>('instruction')
  const [dirty, setDirty] = useState(false)
  const [notice, setNotice] = useState('')
  const [narrow, setNarrow] = useState(() => matchMedia('(max-width: 820px)').matches)
  const modal = useRef<HTMLDivElement>(null)
  const drawer = useRef<HTMLElement>(null)
  const [discard, setDiscard] = useState<() => void>()
  const nested = useRef<{ id: string; top: number; trigger?: string } | null>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const lastTrigger = useRef<HTMLElement | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const activeTask = panel && 'taskId' in panel ? item.tasks.find((t) => t.id === panel.taskId) : undefined
  const openCount = item.comments.filter((c) => !c.resolved && c.kind === 'instruction').length
  const selectedCount = item.tasks.filter((t) => t.selected && !t.done).length
  const targets = new Map(item.comments.map((c) => [c.id, currentTarget(project, item, c)]))
  const { content, visit, capture, pointer, focusLine } = useInspectorPosition(tab, !!panel)
  const requiredQuestion = requireRootQuestion && item.kind === 'Section' && !item.parentId
  const displayTitle = requiredQuestion ? projectLabel : item.title
  const parent = project.items.find((n) => n.id === item.parentId)
  const ancestors: Item[] = []
  for (let a = parent; a && !ancestors.includes(a); a = project.items.find((n) => n.id === a?.parentId))
    ancestors.unshift(a)
  const possibleParents =
    parent && panel?.kind === 'edit-item'
      ? project.items.filter((candidate) => {
          if (candidate.kind !== 'Section') return false
          const seen = new Set([item.id])
          let n: Item | undefined = candidate
          while (n && n.kind === 'Section' && !seen.has(n.id)) {
            if (!n.parentId) return true
            seen.add(n.id)
            n = project.items.find((other) => other.id === n?.parentId)
          }
          return false
        })
      : []
  const connections = project.links.filter((l) => l.from === item.id || l.to === item.id)
  const children = project.items.filter((n) => n.parentId === item.id)
  const label = item.kind === 'Section' ? 'Section' : item.kind

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    const media = matchMedia('(max-width: 820px)')
    const sync = () => setNarrow(media.matches)
    media.addEventListener('change', sync)
    closeButton.current?.focus({ preventScroll: true })
    return () => {
      media.removeEventListener('change', sync)
      window.clearTimeout(timer.current)
      if (opener?.isConnected) opener.focus({ preventScroll: true })
    }
  }, [])

  useLayoutEffect(() => {
    if (!panel) {
      if (lastTrigger.current) {
        const previous = lastTrigger.current
        const target = previous.isConnected && previous.getClientRects().length ? previous : closeButton.current
        target?.focus({ preventScroll: true })
        lastTrigger.current = null
      }
      return
    }
    const el = drawer.current
    const saved = panel.kind === 'task' && nested.current?.id === panel.taskId ? nested.current : null
    const body = el?.querySelector<HTMLElement>('.ins-pane-body')
    if (body) body.scrollTop = saved?.top ?? 0
    const trigger =
      saved?.trigger && body?.querySelector<HTMLElement>('[data-ins-trigger="' + CSS.escape(saved.trigger) + '"]')
    if (panel.kind === 'task') nested.current = null
    if (!visit.current)
      (trigger || el?.querySelector<HTMLElement>('[data-ins-focus]'))?.focus({ preventScroll: true })
  }, [panel, visit])

  useLayoutEffect(() => {
    if (narrow && panel && !drawer.current?.contains(document.activeElement))
      drawer.current?.querySelector<HTMLElement>('[data-ins-focus]')?.focus({ preventScroll: true })
  }, [narrow, panel])
  useLayoutEffect(focusLine)
  useLayoutEffect(() => {
    // When the window shrinks around an existing focus, the native tab
    // order does not run again. Reveal just that control in its own pane.
    const observer = new ResizeObserver((entries) => {
      const current = document.activeElement
      if (!(current instanceof HTMLElement)) return
      for (const { target } of entries) {
        if (target === current || !target.contains(current)) continue
        const pane = target.getBoundingClientRect()
        const control = current.getBoundingClientRect()
        if (
          control.height &&
          control.height <= pane.height &&
          (control.top < pane.top || control.bottom > pane.bottom)
        )
          current.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      }
    })
    modal.current?.querySelectorAll('.ins-scroll, .ins-pane-body').forEach((port) => observer.observe(port))
    return () => observer.disconnect()
  }, [panel])

  useEffect(() => {
    if (!dirty || askDiscard) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty, askDiscard])

  function show(message: string) {
    setNotice(message)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setNotice(''), 2600)
  }

  function change(proceed: () => void, leaving = false) {
    if (leaving && modal.current?.querySelector('.iv-record[data-busy=true]')) {
      show('Wait for the file check to finish.')
      return
    }
    const review = leaving && modal.current?.querySelector('[data-review-note="true"]')
    if (!dirty && !review) proceed()
    else if (askDiscard) askDiscard(proceed)
    else setDiscard(() => proceed)
  }

  function transition(next: Panel | null) {
    if (!!panel !== !!next) capture()
    const active = document.activeElement as HTMLElement | null
    if (!panel && next) lastTrigger.current = active
    if (panel?.kind === 'task' && next && next.kind !== 'task') {
      nested.current = {
        id: panel.taskId,
        top: drawer.current?.querySelector('.ins-pane-body')?.scrollTop ?? 0,
        trigger: active?.dataset.insTrigger,
      }
    }
    if (!next) nested.current = null
    setPanel(next)
    setDirty(false)
    setMode('instruction')
  }

  function open(next: Panel) {
    change(() => transition(next))
  }

  function returnPanel(current: Panel | null): Panel | null {
    if (current && current.kind !== 'task' && 'taskId' in current && current.taskId)
      return { kind: 'task', taskId: current.taskId }
    return null
  }

  function changeTab(next: Tab) {
    if (next === tab) return
    capture()
    setTab(next)
  }

  function close() {
    change(onClose, true)
  }

  function follow(id: string) {
    change(() => onOpen(id), true)
  }

  function edit(fn: (node: Item, project: Project) => void, description?: string) {
    update((draft) => {
      const current = draft.items.find((n) => n.id === item.id)
      if (!current) return
      fn(current, draft)
      if (description) current.history.unshift(entry(description))
    })
  }

  function changeTask(taskId: string, patch: Partial<Task>, description?: string) {
    edit((n) => {
      const t = n.tasks.find((t) => t.id === taskId)
      if (t) Object.assign(t, patch)
    }, description)
  }

  function toggleBatch(task: Task) {
    if (task.done) return
    changeTask(
      task.id,
      { selected: !task.selected },
      (task.selected ? 'Unmarked “' : 'Marked “') + task.title + '”.',
    )
    show(task.selected ? 'Removed from the next batch' : 'Marked for the next batch')
  }

  function toggleDone(task: Task) {
    changeTask(
      task.id,
      { done: !task.done, selected: false },
      (task.done ? 'Reopened “' : 'Completed “') + task.title + '”.',
    )
  }

  function recordFinding(task: Task) {
    if (!task.result) return
    const finding = newItem(task.title, 'Result')
    finding.summary = task.result
    finding.status = 'In review'
    finding.history.push(entry('Copied from “' + task.title + '” in ' + item.title + ' for review.'))
    update((draft) => {
      draft.items.push(finding)
      draft.links.push({ id: uid(), from: item.id, to: finding.id, label: 'Reports', locator: task.title })
      draft.items
        .find((n) => n.id === item.id)!
        .history.unshift(entry('Added “' + task.title + '” to the knowledge graph.'))
    })
    onOpen(finding.id)
  }

  function saveNode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const title = field(form, 'title')
    if (!title) return
    const objective = field(form, 'objective')
    if (requiredQuestion && !objective) {
      const input = event.currentTarget.elements.namedItem('objective') as HTMLTextAreaElement
      input.setCustomValidity('Enter a research question for the project.')
      input.reportValidity()
      return
    }
    const raw = field(form, 'url')
    const url = sourceUrl(raw) ?? ''
    const reference = { citation: field(form, 'citation'), year: field(form, 'year'), url }
    if (item.kind === 'Reference') {
      const input = event.currentTarget.elements.namedItem('url') as HTMLInputElement
      const duplicate = duplicateReference(project.items, { title, ...reference }, item.id)
      if (raw && !url) input.setCustomValidity('Enter an HTTP address, DOI or leave the field blank.')
      else if (duplicate) input.setCustomValidity('Already in this project as “' + duplicate.title + '”.')
      if (!input.reportValidity()) return
    }
    const parentId = field(form, 'parent')
    const nextParent = possibleParents.find((p) => p.id === parentId)
    const before = field(form, 'before')
    if (parent && !nextParent) return show('Choose a parent outside this branch.')
    const siblings = nextParent ? project.items.filter((n) => n.parentId === nextParent.id && n.id !== item.id) : []
    const position = before ? siblings.findIndex((n) => n.id === before) : siblings.length
    if (position < 0) return show('Choose a position within the selected section.')
    const oldPosition = project.items.filter((n) => n.parentId === item.parentId).findIndex((n) => n.id === item.id)
    const moved = nextParent && (nextParent.id !== parent?.id || position !== oldPosition)
    const fields: Partial<Item> = {
      title,
      objective,
      motivation: field(form, 'motivation'),
      summary: field(form, 'summary'),
      guidance: field(form, 'guidance'),
      status: field(form, 'status') as Status,
      ...(item.kind === 'Reference' ? reference : {}),
    }
    const changes = previousText(item, fields, [
      'title',
      'status',
      'objective',
      'motivation',
      'summary',
      'guidance',
      'citation',
      'year',
      'url',
    ])
    if (moved || changes.length) {
      const description = moved
        ? `Moved “${title}” from ${parent?.title} (position ${oldPosition + 1}) to ${nextParent.title} (position ${position + 1}).`
        : `Edited “${title}”.`
      edit(
        (n, draft) => {
          Object.assign(n, fields)
          if (!moved) return
          n.parentId = nextParent.id
          // Only sibling order matters. Descendants and links keep their stable IDs.
          draft.items.splice(draft.items.indexOf(n), 1)
          const index = before ? draft.items.findIndex((s) => s.id === before) : draft.items.length
          draft.items.splice(index, 0, n)
        },
        [description, ...changes].join('\n'),
      )
    }
    transition(null)
    changeTab('Overview')
    show(moved || changes.length ? 'Node updated' : 'No changes')
  }

  function saveTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const title = field(form, 'title')
    if (!title) return
    const task: Task = {
      ...activeTask,
      id: activeTask?.id ?? uid(),
      title,
      details: field(form, 'details'),
      depth: field(form, 'depth') as Depth,
      done: activeTask?.done ?? false,
      selected: !activeTask?.done && (onContext ? form.has('selected') : !!activeTask?.selected),
      result: field(form, 'result') || undefined,
    }
    const changes = activeTask ? previousText(activeTask, task, ['title', 'details', 'depth', 'result']) : []
    if (activeTask && !changes.length && activeTask.selected === task.selected) {
      transition({ kind: 'task', taskId: task.id })
      return
    }
    edit(
      (n) => {
        const index = n.tasks.findIndex((t) => t.id === task.id)
        if (index < 0) n.tasks.push(task)
        else n.tasks[index] = task
      },
      activeTask ? [`Edited task “${title}”.`, ...changes].join('\n') : `Added task “${title}”.`,
    )
    transition({ kind: 'task', taskId: task.id })
    show(activeTask ? 'Task updated' : 'Task created')
  }

  function postComment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (panel?.kind !== 'comment') return
    const body = field(new FormData(event.currentTarget), 'comment')
    if (!body) {
      const input = event.currentTarget.elements.namedItem('comment') as HTMLTextAreaElement
      input.setCustomValidity('Enter a comment.')
      input.reportValidity()
      return
    }
    const info = mode === 'information'
    const comment: Comment = { ...panel.target, id: uid(), kind: mode, body, created: now(), resolved: info }
    const addGuidance = info && !('\n' + item.guidance.trimEnd() + '\n').includes('\n' + body + '\n')
    edit(
      (n) => {
        n.comments.unshift(comment)
        if (addGuidance) n.guidance = [n.guidance.trimEnd(), body].filter(Boolean).join('\n')
      },
      addGuidance
        ? 'Added guidance from a comment on ' +
            comment.anchor +
            '.\nPrevious guidance — ' +
            (item.guidance || '(empty)')
        : 'Added ' + (info ? 'information' : 'an instruction') + ' on ' + comment.anchor + '.',
    )
    transition(returnPanel(panel))
    show(info ? 'Information added to guidance' : 'Instruction added')
  }

  function target(anchor: string, quote: string, location: Target): Anchor {
    return { anchor, quote, source: { ...location, itemId: item.id, revision: item.updated } }
  }

  function annotate(anchor: string, quote: string, location: Target) {
    const count = item.comments.filter((c) => !c.resolved && sameTarget(targets.get(c.id), location)).length
    const title = 'Comment on ' + anchor + (count ? ' · Open comments ' + count : '')
    return (
      <button
        type="button"
        className={'ins-annotate' + (count ? ' ins-has-comments' : '')}
        title={title}
        aria-label={title}
        data-ins-trigger={lineKey(location)}
        onClick={() =>
          open({
            kind: 'comment',
            target: target(anchor, quote, location),
            taskId: activeTask?.id === location.taskId ? location.taskId : undefined,
          })
        }
      >
        {count ? (
          <>
            <MessageCircle size={14} />
            {count}
          </>
        ) : (
          <MessageSquarePlus size={15} />
        )}
      </button>
    )
  }

  function lines(name: string, value: string, location: Target) {
    const rows = value.split(/\r?\n/)
    const original = rows.map((quote, i) => {
      const anchor = rows.length > 1 ? name + ' · line ' + (i + 1) : name
      return (
        <div
          key={i}
          className="ins-line"
          data-ins-line={lineKey({ ...location, line: i + 1 })}
          data-number={rows.length > 1 ? i + 1 : undefined}
        >
          <span>{quote || '\u00a0'}</span>
          {annotate(anchor, quote, { ...location, line: i + 1 })}
        </div>
      )
    })
    if (location.field === 'url' || (item.kind === 'Code' && location.field === 'summary')) return original
    return (
      <RichText
        plain={original}
        after={
          <details className="ins-source">
            <summary>Source and line comments</summary>
            {original}
          </details>
        }
      >
        {value}
      </RichText>
    )
  }

  function block(
    key: 'objective' | 'motivation' | 'summary' | 'guidance' | 'citation' | 'year' | 'url',
    name: string,
    fallback?: string,
  ) {
    const value = item[key]
    if (!value && !fallback) return null
    return (
      <section className="ins-block">
        <h3>{name}</h3>
        {value ? (
          lines(name, value, { field: key })
        ) : (
          <div className="ins-line ins-muted">
            <span>{fallback}</span>
            {annotate(name, '', { field: key, line: 1 })}
          </div>
        )}
      </section>
    )
  }

  function commentLinks(c: Comment, location?: Target) {
    const source = location ?? c.source
    if (!source?.line || (c.source?.itemId && c.source.itemId !== item.id) || !c.quote) return null
    const rows = sourceText(project, item, source)?.split(/\r?\n/)
    if (!rows) return null
    const matches = location ? [source.line] : rows.flatMap((row, i) => (row === c.quote ? [i + 1] : []))
    if (!matches.length) return null
    const links = matches.map((line) => (
      <button
        key={line}
        className="ins-text"
        onClick={() =>
          change(() => {
            const next = { ...source, line }
            visit.current = next
            if (next.taskId) transition({ kind: 'task', taskId: next.taskId })
            else {
              transition(null)
              changeTab(next.field === 'history' ? 'History' : 'Overview')
            }
          })
        }
      >
        View line {line}
        <ArrowUpRight size={14} />
      </button>
    ))
    return matches.length === 1 ? (
      links
    ) : (
      <details className="ins-matches">
        <summary>Review {matches.length} matches</summary>
        <div className="ins-actions">{links}</div>
      </details>
    )
  }

  function comments(list: Comment[]) {
    return list.map((c) => {
      const location = targets.get(c.id)
      return (
        <article key={c.id} className="ins-comment" data-ins-stop={c.id}>
          <div className="ins-between">
            <span className={'ins-chip' + (c.resolved ? '' : ' ins-pending')}>
              {c.kind === 'information' ? 'In guidance' : c.resolved ? 'Resolved' : 'Instruction'}
            </span>
            <small>{timestamp(c.created)}</small>
          </div>
          <div className="ins-anchor">{c.anchor}</div>
          {c.source && (
            <small>
              Source revision{' '}
              <time dateTime={c.source.revision} title={c.source.revision}>
                {c.source.revision.startsWith('v1-') ? c.source.revision : timestamp(c.source.revision)}
              </time>
              {location?.line && location.line !== c.source.line && ' · Now line ' + location.line}
            </small>
          )}
          {!location && c.anchor !== 'General' && (
            <div className="ins-review">Needs review · The original text no longer has a unique match.</div>
          )}
          {c.quote && (
            <blockquote>
              <RichText>{c.quote}</RichText>
            </blockquote>
          )}
          <div className="ins-body">
            <RichText>{c.body}</RichText>
          </div>
          {tab === 'Comments' && !panel && commentLinks(c, location)}
          <div className="ins-actions">
            <button
              className="ins-text"
              onClick={() =>
                open({
                  kind: 'comment',
                  target: { anchor: c.anchor, quote: c.quote, source: c.source },
                  taskId: activeTask?.id,
                })
              }
            >
              <MessageCircle size={14} /> Reply
            </button>
            {c.kind === 'instruction' && (
              <button
                className="ins-text"
                onClick={() =>
                  edit(
                    (n) => {
                      const note = n.comments.find((note) => note.id === c.id)
                      if (note) note.resolved = !note.resolved
                    },
                    (c.resolved ? 'Reopened' : 'Resolved') + ' instruction on ' + c.anchor + '.',
                  )
                }
              >
                {c.resolved ? 'Reopen' : 'Resolve'}
              </button>
            )}
          </div>
        </article>
      )
    })
  }

  const generalButton = (
    <button
      className="ins-button"
      onClick={() => open({ kind: 'comment', target: target('General', item.title, { field: 'general' }) })}
    >
      <MessageSquarePlus size={16} /> Add comment
    </button>
  )

  function overview() {
    const href = sourceUrl(item.url)
    return (
      <>
        {item.kind === 'Reference' && (
          <>
            {block('citation', 'Citation', 'Add a citation in Edit node.')}
            {block('year', 'Year')}
            {block('url', 'Source')}
            {href && (
              <a className="ins-text" href={href} target="_blank" rel="noopener noreferrer">
                Open original <ArrowUpRight size={14} />
              </a>
            )}
          </>
        )}
        {block('objective', 'Objective', 'Describe the question this work should answer.')}
        {block(
          'motivation',
          'Motivation',
          item.kind === 'Section' ? 'Explain why this section matters.' : undefined,
        )}
        {block('summary', 'Current understanding', 'No findings recorded yet.')}
        {sourceEvidence?.(follow)}
        {InputVersions && ['Data', 'Code', 'Result'].includes(item.kind) && (
          <Suspense fallback={null}>
            <InputVersions project={project} item={item} edit={edit} />
          </Suspense>
        )}
        <section className="ins-block">
          <div className="ins-between">
            <h3>
              Tasks{' '}
              <small>
                {item.tasks.length > 0 &&
                  item.tasks.filter((t) => t.done).length + ' of ' + item.tasks.length + ' done'}
              </small>
            </h3>
            <button className="ins-text" onClick={() => open({ kind: 'edit-task' })}>
              <Plus size={15} /> Add task
            </button>
          </div>
          {item.tasks.length === 0 && <p className="ins-muted">No tasks yet.</p>}
          {item.tasks.map((task) => (
            <div
              key={task.id}
              data-ins-stop={task.id}
              className={'ins-task' + (activeTask?.id === task.id ? ' ins-chosen' : '')}
            >
              <button
                aria-pressed={task.done}
                className="ins-icon"
                aria-label={(task.done ? 'Reopen ' : 'Complete ') + task.title}
                title={task.done ? 'Reopen task' : 'Mark complete'}
                onClick={() => toggleDone(task)}
              >
                {task.done ? <CircleCheck size={18} /> : <Circle size={18} />}
              </button>
              <div className="ins-task-label">
                <button
                  className="ins-task-main"
                  onClick={() => open({ kind: 'task', taskId: task.id })}
                  aria-describedby={'ins-task-' + task.id}
                  aria-expanded={task.id === activeTask?.id}
                  title="Open task details"
                >
                  <span>
                    <RichText compact>{task.title}</RichText>
                  </span>
                  <ChevronRight size={15} />
                </button>
                <small id={'ins-task-' + task.id}>
                  {task.depth}
                  {task.done ? ' · Complete' : task.selected ? <b> · Next batch</b> : ''}
                  {task.result && ' · Result available'}
                </small>
              </div>
              {annotate('Task · ' + task.title, task.title, { field: 'taskTitle', taskId: task.id, line: 1 })}
            </div>
          ))}
        </section>
        {block('guidance', 'Guidance', 'Save an information comment here for future work.')}
      </>
    )
  }

  function connectionsView() {
    return (
      <>
        <div className="ins-between">
          <h3>Linked items</h3>
          <button
            className="ins-text"
            onClick={() =>
              change(() => {
                transition(null)
                onLink()
              })
            }
          >
            <Link2 size={14} /> Link item
          </button>
        </div>
        {!connections.length && (
          <p className="ins-empty">Connect a finding, source, dataset or section to this node.</p>
        )}
        {connections.map((link) => {
          const forward = link.from === item.id
          const other = project.items.find((n) => n.id === (forward ? link.to : link.from))
          if (!other) return null
          return (
            <div className="ins-linked" key={link.id}>
              <button onClick={() => follow(other.id)}>
                <small>
                  {other.kind} · {forward ? 'Outgoing' : 'Incoming'} · {link.label}
                </small>
                <span>
                  {other.title} <ArrowUpRight size={13} />
                </span>
                {link.locator && <small>{link.locator}</small>}
              </button>
              {annotate('Link · ' + other.title, linkText(project, link), {
                field: 'link',
                targetId: link.id,
              })}
            </div>
          )
        })}
        {(parent || children.length > 0) && <h3 className="ins-branch-title">In the project tree</h3>}
        {[...(parent ? [parent] : []), ...children].map((n) => (
          <div className="ins-linked" key={n.id}>
            <button onClick={() => follow(n.id)}>
              <small>
                {n === parent ? 'Parent' : 'Subsection'} · {n.status}
              </small>
              <span>
                {n.title} <ArrowUpRight size={13} />
              </span>
            </button>
            {annotate('Section · ' + n.title, n.title, { field: 'section', targetId: n.id })}
          </div>
        ))}
      </>
    )
  }

  function taskView(t: Task) {
    const ref = 'Task · ' + t.title
    const finding =
      t.result &&
      project.items.find(
        (n) =>
          n.kind === 'Result' &&
          n.summary === t.result &&
          connections.some((l) => l.from === item.id && l.to === n.id && l.locator === t.title),
      )
    return (
      <>
        <div className="ins-between">
          <small>{t.done ? 'Complete' : t.selected ? 'Next batch' : 'Open'}</small>
          <button
            className="ins-text"
            data-ins-trigger="edit-task"
            onClick={() => open({ kind: 'edit-task', taskId: t.id })}
          >
            <Pencil size={14} /> Edit task
          </button>
        </div>
        <div className="ins-task-heading">{lines(ref, t.title, { field: 'taskTitle', taskId: t.id })}</div>
        <div className="ins-task-details">
          {t.details ? (
            lines(ref + ' · Details', t.details, { field: 'details', taskId: t.id })
          ) : (
            <div className="ins-line">
              <span>No details yet.</span>
              {annotate(ref + ' · Details', '', { field: 'details', taskId: t.id, line: 1 })}
            </div>
          )}
        </div>
        <div className="ins-depth">
          <DepthPicker
            depth={t.depth}
            onChange={(d) =>
              changeTask(
                t.id,
                { depth: d },
                'Changed depth for “' + t.title + '” from ' + t.depth + ' to ' + d + '.',
              )
            }
          />
          {annotate(ref + ' · Depth', t.depth, { field: 'depth', taskId: t.id })}
        </div>
        {t.result && (
          <div className="ins-result">
            <h3>Result</h3>
            {lines(ref + ' · Result', t.result, { field: 'result', taskId: t.id })}
          </div>
        )}
        <div className="ins-task-actions">
          {t.result && t.resultRunId && onRuns ? (
            <button className="ins-button" onClick={() => onRuns(t.resultRunId, t.id)}>
              <GitBranch size={15} /> Review result
            </button>
          ) : (
            t.result && (
              <button className="ins-button" onClick={() => (finding ? onOpen(finding.id) : recordFinding(t))}>
                <GitBranch size={15} />
                {finding ? 'Open linked result' : 'Add result to knowledge graph'}
              </button>
            )
          )}
          {onContext && !t.done && (
            <button
              className={'ins-button' + (t.selected ? '' : ' ins-primary')}
              aria-pressed={t.selected}
              onClick={() => toggleBatch(t)}
            >
              {t.selected ? <Check size={15} /> : <Layers size={15} />}{' '}
              {t.selected ? 'Remove from batch' : 'Mark for next batch'}
            </button>
          )}
          {onContext && (
            <button className="ins-button" onClick={() => onContext(t.id)}>
              <FileText size={15} /> Task context
            </button>
          )}
          <button className="ins-button" onClick={() => toggleDone(t)}>
            <CircleCheck size={15} /> {t.done ? 'Reopen task' : 'Mark complete'}
          </button>
        </div>
      </>
    )
  }

  function panelView(active: Panel) {
    let title: string
    let body: ReactNode
    if (active.kind === 'comment') {
      title = 'Add comment'
      const { anchor, quote } = active.target
      const location = currentTarget(project, item, active.target)
      const previous = item.comments.filter((c) => {
        if (location) return sameTarget(targets.get(c.id), location)
        const source = active.target.source
        if (c.quote !== quote || c.anchor !== anchor) return false
        return source ? c.source?.revision === source.revision && sameTarget(c.source, source) : !c.source
      })
      body = (
        <>
          <form onSubmit={postComment} onInput={() => setDirty(true)}>
            <div className="ins-anchor">{anchor === 'General' ? 'Whole node' : anchor}</div>
            {active.target.source && (
              <small className="ins-revision">
                Source revision{' '}
                <time title={active.target.source.revision} dateTime={active.target.source.revision}>
                  {active.target.source.revision.startsWith('v1-')
                    ? active.target.source.revision
                    : timestamp(active.target.source.revision)}
                </time>
              </small>
            )}
            {quote && (
              <blockquote>
                <RichText>{quote}</RichText>
              </blockquote>
            )}
            <div className="ins-segment" role="group" aria-label="Comment type">
              <button type="button" aria-pressed={mode === 'instruction'} onClick={() => setMode('instruction')}>
                Instruction
              </button>
              <button type="button" aria-pressed={mode === 'information'} onClick={() => setMode('information')}>
                Information
              </button>
            </div>
            <small>
              {mode === 'instruction'
                ? onRework
                  ? 'Included when you rework this node.'
                  : 'Stays open until you resolve it.'
                : 'Saved directly to guidance for future tasks.'}
            </small>
            <label className="ins-field">
              Comment
              <textarea
                name="comment"
                data-ins-focus
                required
                rows={5}
                onInput={(e) => e.currentTarget.setCustomValidity('')}
                placeholder={
                  mode === 'instruction'
                    ? 'What would you like to change?'
                    : 'What should future work take into account?'
                }
              />
            </label>
            <button type="submit" className="ins-button ins-primary">
              <Send size={14} />
              {mode === 'instruction' ? 'Add instruction' : 'Save to guidance'}
            </button>
          </form>
          {previous.length > 0 && (
            <div className="ins-thread">
              <h3>Earlier comments</h3>
              {comments(previous)}
            </div>
          )}
        </>
      )
    } else if (active.kind === 'edit-item') {
      title = 'Edit node'
      body = (
        <form
          onSubmit={saveNode}
          onInput={(e) => {
            setDirty(true)
            const url = e.currentTarget.elements.namedItem('url') as HTMLInputElement | null
            url?.setCustomValidity('')
          }}
        >
          <p className="ins-muted">
            {parent
              ? 'Moving this section also moves its subsections.'
              : 'Editing this ' + label.toLowerCase() + ' only.'}
          </p>
          <label className="ins-field">
            Title
            <input name="title" defaultValue={item.title} required pattern=".*\S.*" data-ins-focus />
          </label>
          {parent && <BranchPosition item={item} items={project.items} parents={possibleParents} />}
          <label className="ins-field">
            Status
            <select name="status" aria-label="Status" defaultValue={item.status}>
              {statuses.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          {item.kind === 'Reference' && (
            <>
              <label className="ins-field">
                Citation
                <textarea name="citation" aria-label="Citation" rows={3} defaultValue={item.citation} />
              </label>
              <label className="ins-field">
                Year
                <input name="year" defaultValue={item.year} />
              </label>
              <label className="ins-field">
                URL or DOI
                <input name="url" defaultValue={item.url} />
              </label>
            </>
          )}
          <label className="ins-field">
            Objective
            <textarea
              name="objective"
              aria-label="Objective"
              rows={3}
              defaultValue={item.objective}
              required={requiredQuestion}
              onInput={(e) => e.currentTarget.setCustomValidity('')}
            />
          </label>
          <label className="ins-field">
            Motivation
            <textarea name="motivation" aria-label="Motivation" rows={3} defaultValue={item.motivation} />
          </label>
          <label className="ins-field">
            Current understanding
            <textarea name="summary" aria-label="Current understanding" rows={6} defaultValue={item.summary} />
          </label>
          <label className="ins-field">
            Guidance
            <textarea name="guidance" aria-label="Guidance" rows={3} defaultValue={item.guidance} />
          </label>
          <button type="submit" className="ins-button ins-primary">
            <Check size={15} /> Save changes
          </button>
        </form>
      )
    } else if (active.kind === 'edit-task') {
      title = activeTask ? 'Edit task' : 'Add task'
      body = (
        <form onSubmit={saveTask} onInput={() => setDirty(true)}>
          <p className="ins-muted">Task in {item.title}</p>
          <label className="ins-field">
            Task title
            <input name="title" required pattern=".*\S.*" defaultValue={activeTask?.title} data-ins-focus />
          </label>
          <label className="ins-field">
            Details
            <textarea
              name="details"
              aria-label="Details"
              rows={4}
              defaultValue={activeTask?.details}
              placeholder="Describe the question, output and when to stop."
            />
          </label>
          <DepthPicker depth={activeTask?.depth ?? 'Targeted investigation'} />
          {activeTask && (
            <label className="ins-field">
              Result
              <textarea name="result" aria-label="Result" rows={4} defaultValue={activeTask.result} />
            </label>
          )}
          {onContext && !activeTask?.done && (
            <label className="ins-check">
              <input name="selected" type="checkbox" defaultChecked={activeTask?.selected} /> Mark for next batch
            </label>
          )}
          <button type="submit" className="ins-button ins-primary">
            <Check size={15} /> {activeTask ? 'Save task' : 'Create task'}
          </button>
        </form>
      )
    } else {
      title = 'Task details'
      body = activeTask ? taskView(activeTask) : <p>This task is no longer available.</p>
    }
    const back = returnPanel(active)
    const panelKey =
      active.kind + (active.kind === 'comment' ? JSON.stringify(active.target) : '') + (activeTask?.id ?? '')
    return (
      <>
        <div className="ins-pane-title">
          <h3>{title}</h3>
          <button
            data-ins-focus={active.kind === 'task' ? '' : undefined}
            className="ins-icon"
            aria-label={back ? 'Back to task' : 'Close side panel'}
            title={back ? 'Back to task (Esc)' : 'Close side panel (Esc)'}
            onClick={() => {
              change(() => transition(back))
            }}
          >
            {back ? <ArrowLeft size={17} /> : <X size={17} />}
          </button>
        </div>
        <div key={panelKey} className="ins-pane-body">
          {body}
        </div>
      </>
    )
  }

  const tabs: [Tab, number][] = [
    ['Overview', 0],
    ['Comments', item.comments.length],
    ['Connections', connections.length],
    ['History', item.history.length],
  ]
  return (
    <div
      className="ins-backdrop"
      onMouseDown={(e) => {
        if (e.currentTarget === e.target) close()
      }}
    >
      <div
        className={'ins-modal' + (panel ? ' ins-open' : '')}
        data-unsaved={dirty}
        onPointerDownCapture={(e) => pointer(e.target)}
        ref={modal}
        role="dialog"
        aria-modal="true"
        aria-label={displayTitle}
        tabIndex={-1}
        onKeyDown={(e) => {
          if (document.querySelector('dialog[open]') || e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229)
            return
          e.stopPropagation()
          if (e.key === 'Escape') {
            e.preventDefault()
            if (!e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey)
              change(() => (panel ? transition(returnPanel(panel)) : onClose()), !panel)
          } else if (!e.repeat && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            const form = (e.target as HTMLElement).closest('form')
            if (form) {
              e.preventDefault()
              form.requestSubmit()
            }
          } else wrapDialogTab(e)
        }}
      >
        <div className="ins-document" inert={!!panel && narrow}>
          <div className="ins-toolbar">
            <div className="ins-path">
              <FileText size={15} />
              <span>
                {ancestors.map((n) => n.parentId ? n.title : projectLabel).join(' › ') ||
                  (item.kind === 'Section' ? 'Project root' : projectLabel)}
              </span>
              <ChevronRight size={13} />
              {label}
            </div>
            <small className="ins-revision" role="status">
              {pending ? (
                'Saving…'
              ) : (
                <time dateTime={item.updated} title={item.updated}>
                  {item.updated.startsWith('v1-') ? item.updated : timestamp(item.updated)}
                </time>
              )}
            </small>
            <button
              className="ins-icon"
              title="Close node (Esc)"
              aria-label="Close node"
              ref={closeButton}
              onClick={close}
            >
              <X size={18} />
            </button>
          </div>
          <div className="ins-head">
            <div className="ins-title">
              <h2 title={displayTitle}>
                <RichText compact>{displayTitle}</RichText>
              </h2>
              {displayTitle === item.title && annotate('Title', item.title, { field: 'title' })}
            </div>
            <div className="ins-meta">
              <label className="ins-status">
                <span className={'ins-dot ins-dot-' + statuses.indexOf(item.status)} />
                {item.status}
                <ChevronDown size={13} />
                <select
                  aria-label="Node status"
                  disabled={panel?.kind === 'edit-item'}
                  value={item.status}
                  onChange={(e) => {
                    const status = e.target.value as Status
                    edit(
                      (n) => {
                        n.status = status
                      },
                      'Status changed from “' + item.status + '” to “' + status + '”.',
                    )
                  }}
                >
                  {statuses.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </label>
              {annotate('Status', item.status, { field: 'status' })}
              <button className="ins-text" onClick={() => open({ kind: 'edit-item' })}>
                <Pencil size={14} /> Edit node
              </button>
              {item.kind === 'Section' && (
                <button
                  className="ins-text"
                  onClick={() => {
                    change(() => {
                      transition(null)
                      onAddChild()
                    })
                  }}
                >
                  <GitBranch size={14} /> Add subsection
                </button>
              )}
              {onDelete && (
                <button
                  className="ins-icon"
                  aria-label="Delete item"
                  title="Delete item"
                  disabled={dirty || pending}
                  onClick={onDelete}
                >
                  <Trash2 size={15} />
                </button>
              )}
            </div>
          </div>
          <div className="ins-nav" role="group" aria-label="Node views">
            {tabs.map(([key, count]) => (
              <span key={key} className="ins-tab">
                <button
                  aria-pressed={tab === key}
                  aria-describedby={count ? 'ins-count-' + key : undefined}
                  onClick={() => changeTab(key)}
                >
                  {key}
                </button>
                {count > 0 && <small id={'ins-count-' + key}>{count}</small>}
              </span>
            ))}
          </div>
          {!panel && (failure || message)}
          <div className="ins-scroll" ref={content} role="region" aria-label={tab} tabIndex={0}>
            <div className="ins-overview" hidden={tab !== 'Overview'}>
              {overview()}
            </div>
            {tab === 'Comments' && (
              <>
                <div className="ins-between">
                  <h3>
                    {openCount
                      ? openCount + (openCount === 1 ? ' open instruction' : ' open instructions')
                      : 'No open instructions'}
                  </h3>
                </div>
                {item.comments.length ? (
                  comments(
                    [...item.comments].sort(
                      (a, b) => Number(a.resolved) - Number(b.resolved) || b.created.localeCompare(a.created),
                    ),
                  )
                ) : (
                  <p className="ins-empty">
                    Add a comment for the whole node or use the speech bubble beside a line.
                  </p>
                )}
              </>
            )}
            {tab === 'Connections' && connectionsView()}
            {tab === 'History' &&
              (item.history.length ? (
                [...item.history]
                  .sort((a, b) => b.created.localeCompare(a.created))
                  .map((event) => (
                    <article key={event.id} className="ins-entry">
                      <small>{timestamp(event.created)}</small>
                      {lines('Update · ' + timestamp(event.created), event.body, {
                        field: 'history',
                        targetId: event.id,
                      })}
                    </article>
                  ))
              ) : (
                <p className="ins-empty">Changes to this node will appear here.</p>
              ))}
          </div>
          <div className="ins-footer">
            {onRuns && (
              <button
                className="ins-button"
                disabled={dirty}
                aria-describedby={runStatus || item.origin ? 'ins-run-state' : undefined}
                title="Run history"
                onClick={() => onRuns(item.origin?.runId, item.origin?.taskId)}
              >
                <History size={15} /> Run history
              </button>
            )}
            {onRuns && (runStatus || item.origin) && (
              <small className="ins-run-state" id="ins-run-state">
                {runStatus || 'Source run'}
              </small>
            )}
            {onContext && (
              <button className="ins-button" disabled={dirty} onClick={() => onContext()}>
                <ListChecks size={15} /> {item.kind === 'Section' ? 'Section context' : 'Node context'}
              </button>
            )}
            {onContext && selectedCount > 0 && <small>{selectedCount} marked for batch</small>}
            <div className="ins-actions">
              {generalButton}
              {onRework && (
                <span className="ins-rework">
                  <button
                    className="ins-button ins-primary"
                    aria-describedby={openCount ? 'ins-instructions' : undefined}
                    onClick={() => {
                      if (dirty) return show('Save your edits or close the side panel before reworking.')
                      onRework()
                    }}
                  >
                    <Sparkles size={15} /> Rework
                  </button>
                  {openCount > 0 && (
                    <b id="ins-instructions">
                      {openCount}
                      <span hidden> open instructions</span>
                    </b>
                  )}
                </span>
              )}
            </div>
          </div>
        </div>
        <aside className="ins-pane ws-panel" aria-label="Side panel" ref={drawer} inert={!panel}>
          {panel && (failure || message)}
          {panel && panelView(panel)}
        </aside>
        {discard && (
          <Modal title="Discard inspector edits?" close={() => setDiscard(undefined)}>
            <div className="dialog-stack">
              <p>Unsaved changes in this editor will be lost. Other drafts will be kept.</p>
              <div className="ws-actions">
                <button
                  className="ws-btn danger"
                  onClick={() => {
                    setDiscard(undefined)
                    discard()
                  }}
                >
                  Discard edits
                </button>
                <button data-focus className="ws-btn primary" onClick={() => setDiscard(undefined)}>
                  Keep editing
                </button>
              </div>
            </div>
          </Modal>
        )}
        {notice && (
          <span className="ins-notice" role="status">
            {notice}
          </span>
        )}
      </div>
    </div>
  )
}
