import { usePaneFocus } from '../usePaneFocus'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { followReading, readLine, restoreLine, visibleTurn } from './readingPosition'
import { useFileTarget } from '../desktop/fileDrop'
import {
  Paperclip,
  ClipboardPaste,
  Ellipsis,
  Cable,
  Copy,
  TextCursorInput,
  Trash2,
  BookOpen,
  NotebookPen,
  FolderPlus,
  TextQuote,
  History,
  ListTree,
  Square,
  Columns2,
  FlaskConical,
  Database,
} from 'lucide-react'
import { ActionPopover, type Action } from '../desktop/ActionPopover'
import { Attachments, StoredExcerpt } from './Attachments'
import { BringWork, FileSelection } from './BringWork'
import type { Candidate } from './types'
import { ArrowUp, ChevronDown, FolderOpen, MessageSquarePlus, Pencil, Plus, Save, X } from 'lucide-react'
import { mark } from '../brand'
import { Modal } from '../Dialogs'
import { composingText, modalOpen, useCommands, mac, keyHint } from '../desktop/menus'
import { sendMode } from '../desktop/reading'
import { sendKey, sendsOnEnter } from './sendKeys'
import { RevealLocation } from '../ProjectFiles'
import { ProviderChoice, destination, isSimulated } from '../ProviderChoice'
import { ProviderIcon } from '../ProviderIcon'
import { FirstAnswer } from './FirstAnswer'
import { PdfReader } from './PdfReader'
import { asManual, checkedCopies, isSavedPdf, releasePassages } from './pdfPassages'
import { names } from '../model-picker/choices'
import { useDestination } from './useDestination'
import { checkClipboard, ExternalExchange } from './ExternalExchange'
import { Example } from './Example'
import { uid } from '../model'
import { desktop, type Project, type Simulation } from '../platform/desktop'
import { Request, usePreview } from './Request'
import { SourcePicker, mentions, sourceOptions, changedSources, withSource } from './Sources'
import { useCompletions } from './Completions'
import type { Trigger } from './completion'
import { TurnAnswer } from './TurnAnswer'
import { CompareAnswers } from './CompareAnswers'
import { AnswerActions } from './AnswerActions'
import { AskQuote } from './AskQuote'
import { useRecall } from './Recall'
import { Prompts, type PromptSelection } from './Prompts'
import { promptList, templates, slashEnabled } from './templates'
import { ParkedDrafts } from './ParkedDrafts'
import { useDeviceDrafts } from './deviceDrafts'
import { Recovery, updateRecovery, useRecoverySetting } from './Recovery'
import {
  PasteChoice,
  bytes,
  pasteThreshold,
  pastedText,
  excerptProblem,
  selectionForPaste,
  type Paste,
} from './Paste'
import { hasDraft } from './types'
import { Changes } from './Corrections'
import type { Navigation, Fork } from './types'
import { discussionPath } from './Topics'
import { Resume } from './Resume'
import { RichText } from '../RichText'
import { sourceText } from '../sourceRange'
import { locatePassage, selectRange, uniqueStart } from './quote'
import { QuoteReview } from './QuoteReview'
import { Search } from 'lucide-react'
import { DiscussionFind, discussionOrigin } from './DiscussionFind'
import { Outline } from './Outline'
import { initialView } from '../desktop/layout'
import { root, amend } from '../workspace'
import { blank, type Draft, type Excerpt, type Session, type Submission } from './types'
import './conversation.css'

type Props = {
  project?: Project
  session: Session
  history?: Simulation[]
  navigation?: Navigation
  blocked: boolean
  create?: () => void
}

export function Conversation({ project, session, history = [], navigation, blocked, create }: Props) {
  const { memory, display, lock, activity } = session
  const pid = project?.id ?? ''
  const threads = project?.journal.threads ?? []
  const [thread, select] = useState(() => {
    const saved = project && initialView(project)
    return (
      memory.selected.get(pid) ??
      (saved?.tab === 3 ? saved.target : undefined) ??
      project?.journal.turns.at(-1)?.threadId ??
      ''
    )
  })
  const turns = project?.journal.turns.filter((t) => t.threadId === thread) ?? []
  const key = pid + '/' + thread
  const [, refresh] = useState(0)
  const [retrying, retry] = useState<Draft>()
  const draft = retrying ?? memory.drafts.get(key) ?? blank()
  const discussion = threads.find((t) => t.id === thread)
  const firstQuestion = turns[0]?.question
  // Once there are several discussions their titles help distinguish them in the picker.
  const onlyMain = threads.length === 1 && !threads[0].fork
  const repeatsHeading = onlyMain && threads[0].title === project?.journal.turns[0]?.question.trim()
  const fork = draft.fork ?? discussion?.fork
  const parentId = fork && project?.journal.turns.find((t) => t.id === fork.turnId)?.threadId
  const org = project?.journal.organization
  const path = project ? discussionPath(project.journal, thread, draft.fork) : []
  const branches = [...memory.drafts.entries()].filter(([id, d]) => id.startsWith(pid + '/') && d.fork)
  if (!memory.drafts.has(key)) memory.drafts.set(key, draft)
  const choice = useDestination(session, pid, key)
  const enter = sendMode.useValue()
  const shortcut = sendKey(enter, draft.question, mac)
  const [dialog, show] = useState<
    | 'excerpt'
    | 'folder'
    | 'rename'
    | 'copy'
    | 'paste'
    | 'example'
    | 'first'
    | 'pdf'
    | 'import'
    | 'attachments'
    | 'sources'
    | 'parked'
    | 'prompts'
    | 'large'
    | 'files'
    | 'readonly'
    | 'undo'
  >()
  const [candidates, list] = useState<Candidate[]>([])
  const [initial, importText] = useState('')
  const [editing, edit] = useState<Excerpt>()
  const [paste, setPaste] = useState<Paste>()
  const [reversible, rememberPaste] = useState<{ paste: Paste; id: string }>()
  const [includeExcerpt, include] = useState(true)
  const excerptError = editing && dialog === 'excerpt' ? excerptProblem(editing, draft.excerpts) : ''
  const [quote, stageQuote] = useState<Fork>()
  const [prompt, selectPrompt] = useState<PromptSelection>()
  const passage = useRef<{ key: string; text: string }>(undefined)
  const prompts = promptList(templates.useValue())
  const slash = slashEnabled.useValue()
  const [parkedFocus, focusParked] = useState<string>()
  const alternatives = [...memory.parked.values()].filter((d) => d.key === key)
  const parentThread = draft.fork && project?.journal.turns.find((t) => t.id === draft.fork?.turnId)?.threadId
  const device = useDeviceDrafts(pid, parentThread ?? thread)
  const hasSaved = !!device.index?.here.length
  const canManageDrafts =
    hasDraft(draft) || !!alternatives.length || hasSaved || !!device.error || (!pid && !!device.index?.ids.length)
  function showParked() {
    device.reload()
    focusParked(undefined)
    show('parked')
  }
  const originalExcerpt = useRef<Excerpt>(undefined)
  const [error, warn] = useState('')
  const [saving, setSaving] = useState(false)
  const submitting = useRef(false)
  const composer = useRef<HTMLTextAreaElement>(null)
  const focusPane = usePaneFocus()
  const area = useRef<HTMLDivElement>(null)
  const [finder, find] = useState<{ key: string; restore: () => void }>()
  const [outline, showOutline] = useState<string>()
  const [reading, read] = useState(false)
  const [expanded, expand] = useState<string[]>([])
  const [position, returnHere] = useState<{ restore: () => void }>()
  const readingOrigin = useRef<() => void>(undefined)
  function openOutline() {
    if (!area.current) return
    readingOrigin.current = discussionOrigin(area.current)
    showOutline(visibleTurn(area.current)?.dataset.turn ?? '')
  }
  function startFind() {
    if (finder?.key === key) {
      document.querySelector<HTMLInputElement>('.discussion-find input')?.select()
    } else if (area.current) find({ key, restore: discussionOrigin(area.current) })
  }
  const [restored, restore] = useState(!pid || memory.selected.has(pid) || !threads.length)
  useEffect(() => {
    if (restored || !pid) return
    let active = true
    desktop
      .position(pid)
      .then((position) => {
        if (!active || !position || memory.selected.has(pid) || !threads.some((t) => t.id === position[0])) return
        memory.scroll.set(pid + '/' + position[0], position[1])
        changeThread(position[0])
      })
      .catch((e) => warn(String(e)))
      .finally(() => {
        if (active) restore(true)
      })
    return () => {
      active = false
    }
  }, [pid, restored])
  const readable = !!(
    restored &&
    project &&
    turns.length &&
    (history.length || !turns.some((t) => t.runs.length) || activity.latest?.projectId === pid)
  )
  useLayoutEffect(() => {
    const list = area.current
    if (!readable || !list) return
    if (!navigation?.jump && !restoreLine(list, memory.lines.get(key)))
      list.scrollTop = memory.scroll.get(key) ?? (turns.length > 1 ? list.scrollHeight : 0)
    const stopReading = followReading(list, memory.lines, key)
    let timer: number
    let dirty = false
    const persist = () => {
      dirty = false
      void desktop
        .position(pid, [thread, Math.max(0, Math.round(memory.scroll.get(key) ?? list.scrollTop))])
        .catch((e) => warn(String(e)))
    }
    const moved = () => {
      dirty = true
      memory.scroll.set(key, list.scrollTop)
      window.clearTimeout(timer)
      timer = window.setTimeout(persist, 180)
    }
    moved()
    list.addEventListener('scroll', moved)
    return () => {
      window.clearTimeout(timer)
      stopReading()
      list.removeEventListener('scroll', moved)
      if (dirty && memory.scroll.has(key)) persist()
    }
  }, [key, readable])
  const ready = !blocked && !saving
  const [notice, announce] = useState('')
  const [previous, compare] = useState<string>()
  const [pair, viewPair] = useState<string>()
  const needsFiles = draft.excerpts.some(
    (e) =>
      draft.needsFiles?.includes(e.id) && (!retrying || (!draft.onlyQuestion && !draft.excluded?.includes(e.id))),
  )
  const request = {
    input: input(),
    model: choice.model,
    inherit: choice.inherit,
    excluded: draft.excluded,
    onlyQuestion: draft.onlyQuestion,
    projectSources: draft.projectSources,
    retryRun: draft.retryRun,
    section: navigation?.section,
    files: draft.files,
    pdfs: draft.pdfs,
  }
  const {
    preview,
    problem,
    pending,
    refresh: refreshPreview,
  } = usePreview(request, project, !session.settingsOpen && !choice.error && !needsFiles)
  const staleSources = changedSources(project, draft, preview)
  const mustReview = !draft.onlyQuestion && !!staleSources.length
  const suggest = mentions.useValue()
  const recall = useRecall(draft, turns, ready && !retrying, (question) => patch({ question }))
  function chooseSource(id: string, token?: Trigger) {
    const item = project?.document.items.find((i) => i.id === id)
    if (!item || !ready || retrying || (token && token.text !== draft.question)) return
    const question = token ? draft.question.slice(0, token.start) + draft.question.slice(token.end) : draft.question
    patch({ ...withSource(draft, id, item), question })
    show(undefined)
    focusPane(() => {
      const field = composer.current
      if (!field || field.dataset.draft !== draft.id || field.value !== question) return
      field.focus({ preventScroll: true })
      if (token) field.setSelectionRange(token.start, token.start)
    })
  }
  function openPrompt(id?: string, token?: Trigger) {
    const field = composer.current
    if (!field || !ready || retrying || (token && token.text !== field.value)) return
    selectPrompt({
      id,
      draft: draft.id,
      question: draft.question,
      start: token?.start ?? field.selectionStart,
      end: token?.end ?? field.selectionEnd,
      quote: passage.current?.key === key ? passage.current.text : undefined,
    })
    show('prompts')
  }
  const completion = useCompletions(
    draft.id,
    draft.question,
    suggest && !!project && !retrying && ready,
    (token) =>
      token.kind === 'source'
        ? project
          ? sourceOptions(project, token.query)
          : []
        : prompts
            .filter(
              (p) =>
                p.slug.startsWith(token.query.toLowerCase()) ||
                p.name.toLowerCase().startsWith(token.query.toLowerCase()),
            )
            .map((p) => ({ id: p.id, label: p.name, detail: '/' + p.slug })),
    (id, token) => (token.kind === 'source' ? chooseSource(id, token) : openPrompt(id, token)),
    slash && !retrying && ready,
  )
  const working = activity.latest?.state === 'Working'
  const canCompare = ready && (!!preview || pending) && !working && !retrying && !mustReview && !needsFiles
  const eligible = turns
    .flatMap((turn) =>
      turn.runs
        .map((id) => (activity.latest?.id === id ? activity.latest : history.find((r) => r.id === id)))
        .filter((run): run is Simulation => !!run?.chat && run.state === 'Completed' && !run.delegatedFrom)
        .map((run) => ({ turn, run })),
    )
    .at(-1)
  useCommands({
    freshComparison: {
      run: canCompare ? startComparison : undefined,
      target: key + '/' + draft.id + '/' + choice.model,
      reason: working ? 'Finish the current run first.' : 'Enter a new question and choose a model first.',
    },
    parkDraft: {
      run: ready && !retrying && canManageDrafts ? showParked : undefined,
      target: key,
      aliases: 'saved device drafts',
    },
    prompts: {
      run: ready && !retrying ? () => openPrompt() : undefined,
      target: key + '/' + draft.id,
      aliases: 'manage templates reusable prompts',
      entries: prompts.map((p) => ({
        id: 'prompt/' + p.id,
        label: 'Insert prompt · ' + p.name,
        aliases: 'template /' + p.slug,
        run: () => openPrompt(p.id),
      })),
    },
  })
  useCommands(
    navigation
      ? {
          addSource: { run: ready && !retrying ? () => show('sources') : undefined, target: key },
          findDiscussion: { run: ready && turns.length ? startFind : undefined, target: key },
          outline: {
            run: ready && turns.length ? openOutline : undefined,
            target: key,
            aliases: 'jump question long discussion unanswered kept',
          },
          readingView: { run: ready && turns.length ? () => read(!reading) : undefined, target: key },
          challenge: {
            title: eligible?.turn.question.slice(0, 80),
            target: eligible?.run.id,
            reason: working ? 'Finish the current run first.' : 'Open a discussion with a completed model answer.',
            run:
              eligible && ready && !working
                ? () =>
                    navigation.review({
                      kind: 'delegate',
                      runId: eligible.run.id,
                      taskId: eligible.turn.id,
                      quote: String(eligible.run.attempts[0].response),
                    })
                : undefined,
          },
        }
      : {},
  )
  const waitingElsewhere = working && !turns.some((t) => t.runs.includes(activity.latest!.id))
  const inspection = useRef(0)
  const [inspecting, setInspecting] = useState(false)
  const [inspectionIssue, reportIssue] = useState('')
  useLayoutEffect(() => {
    setInspecting(false)
    reportIssue('')
    return () => {
      inspection.current++
    }
  }, [key, draft.id, dialog, ready])
  function closeMaterials() {
    show(undefined)
    focusPane(() => {
      const field = composer.current
      if (field?.dataset.draft === draft.id && field.value === draft.question && !modalOpen())
        field.focus({ preventScroll: true })
    })
  }
  const failedHere = activity.latest?.state === 'Failed' && turns.some((t) => t.runs.at(-1) === activity.latest?.id)
  async function inspectFiles(input: string[] | 'folder' | 'files') {
    if (inspecting || retrying || !ready) return
    const id = ++inspection.current
    const origin = document.activeElement
    const current = () => id === inspection.current && memory.drafts.get(key)?.id === draft.id
    setInspecting(true)
    reportIssue('')
    try {
      const selected = Array.isArray(input)
        ? input
        : await (input === 'folder' ? desktop.chooseResearch() : desktop.chooseTexts())
      if (!current()) return
      if (!selected || !selected.length) {
        requestAnimationFrame(() => {
          if (current() && origin instanceof HTMLElement) origin.focus()
        })
        return
      }
      const candidates = await desktop.listTexts(typeof selected === 'string' ? [selected] : selected)
      if (!current()) return
      list(candidates)
      show('files')
    } catch (reason) {
      if (!current()) return
      if (dialog === 'attachments') reportIssue(String(reason))
      else warn(String(reason))
    } finally {
      if (current()) setInspecting(false)
    }
  }
  const drop = useFileTarget(
    key + '/' + draft.id,
    !ready || retrying || inspecting
      ? undefined
      : !dialog
        ? 'question'
        : dialog === 'attachments'
          ? 'attachments'
          : undefined,
    inspectFiles,
  )
  const activeTurn =
    activity.latest?.projectId === pid && activity.latest?.chat
      ? activity.latest.attempts[0].request.taskId
      : undefined
  const sent = useRef<string | null>(null)
  const [unread, notify] = useState<string>()
  useEffect(() => {
    const list = area.current
    const article = unread && list?.querySelector('[data-turn="' + CSS.escape(unread) + '"]')
    if (!list || !article) return
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) notify(undefined)
      },
      { root: list },
    )
    observer.observe(article)
    return () => observer.disconnect()
  }, [unread])
  useEffect(() => {
    if (activeTurn && working && turns.some((t) => t.id === activeTurn)) sent.current = activeTurn
    if (activeTurn && !working && sent.current === activeTurn) {
      sent.current = null
      const target = project?.journal.turns.find((t) => t.id === activeTurn)
      const parent = threads.find((t) => t.id === target?.threadId)?.fork?.turnId
      if (target?.threadId === thread && activity.latest?.state === 'Completed') {
        const list = area.current
        const article = list?.querySelector('[data-turn="' + CSS.escape(activeTurn) + '"]')
        if (list && article && article.getBoundingClientRect().top >= list.getBoundingClientRect().bottom)
          notify(activeTurn)
      }
      if (
        target &&
        target.threadId !== thread &&
        turns.some((t) => t.id === parent) &&
        !draft.question &&
        !draft.excerpts.length &&
        !dialog &&
        !modalOpen() &&
        (document.activeElement === composer.current || document.activeElement === document.body) &&
        !window.getSelection()?.toString()
      ) {
        if (!choice.inherit) memory.models.set(pid + '/' + target.threadId, choice.model)
        changeThread(target.threadId)
      }
    }
  }, [activeTurn, working, project])
  useEffect(() => {
    if (!working || waitingElsewhere || activity.error) return
    const stop = (event: KeyboardEvent) => {
      if (
        event.key === 'Escape' &&
        !event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.shiftKey &&
        !event.defaultPrevented &&
        !event.repeat &&
        !modalOpen() &&
        !blocked &&
        !composingText(event) &&
        !document.querySelector('.desktop.overlay-open') &&
        !activity.stopping
      ) {
        event.preventDefault()
        void activity.stop(activity.latest!)
      }
    }
    window.addEventListener('keydown', stop)
    return () => window.removeEventListener('keydown', stop)
  }, [activity, working, turns, blocked])
  const unsaved = hasDraft(draft)
  const recovering = useRecoverySetting()
  useEffect(() => {
    if (recovering) updateRecovery(memory, warn)
  }, [recovering, memory, key, draft.question, draft.id])
  const scopeLabel = fork
    ? (discussion ? 'Side discussion ' + (threads.indexOf(discussion) + 1) : 'Unsent branch') +
      ' · ' +
      (org?.names[thread] ?? discussion?.title ?? fork.quote.slice(0, 68))
    : discussion
      ? 'Discussion ' + (threads.indexOf(discussion) + 1) + ' · ' + (org?.names[thread] ?? discussion.title)
      : 'New question'
  useLayoutEffect(() => {
    if (unsaved) memory.discussionLabels.set(key, scopeLabel)
    else memory.discussionLabels.delete(key)
    session.draftsChanged()
  }, [key, unsaved, scopeLabel])
  useEffect(() => {
    const target = session.resume
    if (!target || target.project !== pid || !('thread' in target)) return
    changeThread(target.thread)
    if (target.parked) {
      focusParked(target.parked)
      show('parked')
    }
    session.arrived()
    composer.current?.focus({ preventScroll: true })
  }, [session.resume, pid])
  function patch(changes: Partial<Draft>) {
    if (pid && !restored) memory.selected.set(pid, thread)
    if (retrying) retry({ ...draft, ...changes })
    else memory.drafts.set(key, { ...draft, ...changes })
    refresh((n) => n + 1)
    warn('')
    announce('')
  }
  // Move focus while both neighboring chips still exist. The composer keeps
  // its caret and focus never falls back to the document during removal.
  function focusAfterRemoval(trigger: HTMLButtonElement) {
    const buttons = Array.from(
      trigger.closest('.ask-box')!.querySelectorAll<HTMLButtonElement>('.remove-chip:enabled'),
    )
    const index = buttons.indexOf(trigger)
    const target = buttons[index + 1] ?? buttons[index - 1] ?? composer.current
    target?.focus({ preventScroll: true })
    target?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }

  function changeThread(id: string) {
    passage.current = undefined
    setPaste(undefined)
    rememberPaste(undefined)
    recall.leave()
    recall.show(undefined)
    stageQuote(undefined)
    showOutline(undefined)
    notify(undefined)
    returnHere(undefined)
    expand([])
    find(undefined)
    retry(undefined)
    compare(undefined)
    select(id)
    memory.selected.set(pid, id)
    warn('')
  }
  function prepare(next: Partial<Draft>) {
    if (retrying) {
      announce('Cancel the retry before preparing a follow-up.')
      return
    }
    patch({
      ...next,
      question: [draft.question, next.question].filter(Boolean).join('\n\n'),
      excerpts: [...draft.excerpts, ...(next.excerpts ?? [])],
      projectSources: [...new Set([...(draft.projectSources ?? []), ...(next.projectSources ?? [])])],
    })
    focusPane(() => composer.current?.focus())
  }
  function explore(parent: Fork, question = '') {
    session.visits.capture({
      ...parent,
      thread,
      offset: area.current?.scrollTop,
      line: area.current ? readLine(area.current) : undefined,
    })
    const side = { ...blank(), fork: parent, question }
    memory.drafts.set(pid + '/' + side.id, side)
    if (!choice.inherit) memory.models.set(pid + '/' + side.id, choice.model)
    changeThread(side.id)
  }
  useLayoutEffect(() => {
    const selection = memory.carets.get(key)
    if (selection) composer.current?.setSelectionRange(...selection)
    composer.current?.focus({ preventScroll: true })
  }, [key])
  const [reviewQuote, checkQuote] = useState<{ quote: string; answer?: HTMLElement }>()
  const jump = navigation?.jump
  useEffect(() => {
    if (!project || !restored || session.resume || jump || !discussion || document.querySelector('.ins-modal'))
      return
    session.visits.visit({ project: pid, view: 3, thread, label: org?.names[thread] ?? discussion.title })
  }, [pid, thread, restored, discussion?.title, org?.names[thread], session.resume, jump])
  useEffect(() => {
    if (!jump || !navigation) return
    if (jump.thread !== undefined && thread !== jump.thread) {
      changeThread(jump.thread)
      return
    }
    if (jump.offset !== undefined && area.current && !restoreLine(area.current, jump.line))
      area.current.scrollTop = jump.offset
    const turn = project?.journal.turns.find((t) => t.id === jump.turnId)
    if (!turn) {
      navigation.arrived()
      return
    }
    if (turn.threadId !== thread) {
      changeThread(turn.threadId)
      return
    }
    const article = area.current?.querySelector<HTMLElement>('[data-turn="' + turn.id + '"]')
    if (!article) return
    const answer = Array.from(article.querySelectorAll<HTMLElement>('.answer')).find((node) =>
      jump.anchor ? (node.dataset.run || null) === jump.anchor.run : !jump.runId || node.dataset.run === jump.runId,
    )
    if (!answer && turn.runs.length && !history.length && activity.latest?.id !== turn.runs.at(-1)) return
    const target = (jump.question ? article.querySelector<HTMLElement>('.question-bubble') : answer) ?? article
    if (discussion)
      session.visits.visit({
        project: pid,
        view: 3,
        thread,
        label: org?.names[thread] ?? discussion.title,
        jump,
      })
    if (jump.offset === undefined) target.scrollIntoView({ block: 'center' })
    target.focus({ preventScroll: true })
    if (jump.quote) {
      const text = sourceText(answer)
      const start =
        jump.anchor === undefined
          ? uniqueStart(text, jump.quote)
          : locatePassage(text, answer?.dataset.run || null, jump.quote, jump.anchor)
      if (
        (!answer || !selectRange(answer, start, jump.quote)) &&
        (jump.anchor !== undefined || !!jump.runId || text.includes(jump.quote))
      ) {
        window.getSelection()?.removeAllRanges()
        checkQuote({ quote: jump.quote, answer })
      }
    }
    navigation.arrived()
  }, [jump, thread, history, navigation])
  useLayoutEffect(() => {
    const field = composer.current
    // Native field sizing also responds to changes in the available column.
    if (!field || CSS.supports('field-sizing: content')) return
    field.style.height = 'auto'
    field.style.height = Math.min(180, field.scrollHeight + 2) + 'px'
  }, [draft.question, key])
  async function commit(operation: () => Promise<void>) {
    if (submitting.current || !ready) return
    submitting.current = true
    setSaving(true)
    lock(true)
    warn('')
    try {
      await operation()
    } catch (e) {
      warn(String(e))
    } finally {
      lock(false)
      submitting.current = false
      setSaving(false)
    }
  }
  function input(): Submission {
    return {
      id: draft.id,
      projectId: project?.id,
      threadId: draft.fork ? undefined : thread || undefined,
      fork: draft.fork,
      question: draft.question,
      excerpts: draft.excerpts,
    }
  }
  function saved(next: Project, turnId: string, action: 'clear' | 'keep' | 'compare' = 'clear') {
    // A comparison keeps the original grants until the second review ends.
    if (action === 'clear' && !retrying) releasePassages(draft.pdfs)
    const savedTurn = next.journal.turns.find((t) => t.id === turnId)!
    const target = savedTurn.threadId
    for (const binding of draft.files ?? []) {
      if (savedTurn.excerpts.some((e) => e.id === binding.id))
        memory.evidenceFiles.set(next.id + '/' + binding.id, { binding, watch: !!draft.watch?.includes(binding.id) })
    }
    for (const entry of alternatives) {
      if (entry.key !== next.id + '/' + target)
        memory.parked.set(entry.id, {
          ...entry,
          key: next.id + '/' + target,
          discussion: next.journal.threads.find((t) => t.id === target)?.title ?? entry.discussion,
          draft: { ...entry.draft, fork: undefined },
        })
    }
    if (!retrying) memory.drafts.delete(key)
    if (!retrying) memory.carets.delete(key)
    if (!retrying) memory.discussionLabels.delete(key)
    if (action === 'keep') memory.drafts.set(next.id + '/' + target, { ...draft, id: uid(), fork: undefined })
    retry(undefined)
    announce('')
    compare(undefined)
    memory.copied.delete(key)
    if (!choice.inherit) memory.models.set(next.id + '/' + target, choice.model)
    if (!thread) memory.models.delete(key)
    memory.selected.set(next.id, target)
    memory.scroll.delete(next.id + '/' + target)
    memory.lines.delete(next.id + '/' + target)
    select(target)
    display(next)
    show(undefined)
    requestAnimationFrame(() => {
      if (area.current)
        area.current.scrollTop = area.current.querySelectorAll('.turn').length === 1 ? 0 : area.current.scrollHeight
      composer.current?.focus()
    })
  }
  function save() {
    if (!draft.question.trim() || needsFiles) return
    const submission = input()
    void commit(async () => {
      await checkedCopies(draft, submission.excerpts)
      saved(await desktop.saveConversation(submission), submission.id)
    })
  }
  function startComparison() {
    if (!canCompare) return
    void commit(async () => {
      // The action menu can open during the composer's preview debounce.
      const reviewed = preview ?? (await desktop.previewTurn(request))
      if (!draft.onlyQuestion && changedSources(project, draft, reviewed).length)
        throw new Error('Review the changed or missing project source first.')
      session.compare({
        request,
        digest: reviewed.digest,
        saved: (next) => saved(next, draft.id, 'compare'),
        refresh: refreshPreview,
      })
    })
  }
  function send() {
    if (!ready || !draft.question.trim() || working || needsFiles) return
    if (!choice.model) {
      announce('Choose a model to send, or save your question locally.')
      return
    }
    if (mustReview) {
      warn('Review the changed or missing project source first.')
      return
    }
    if (!preview) {
      announce(pending ? 'Review the refreshed request, then press Send.' : 'Check your destination and context.')
      return
    }
    void commit(async () => {
      try {
        const progress = await desktop.sendTurn(request, preview.digest)
        saved(progress.project, draft.id)
        activity.started(progress.run)
      } catch (e) {
        compare(preview.text)
        refreshPreview()
        throw e
      }
    })
  }
  function editExcerpt(e?: Excerpt) {
    include(!draft.onlyQuestion && (!e || !draft.excluded?.includes(e.id)))
    originalExcerpt.current = e ?? {
      id: uid(),
      title: 'Excerpt ' + (draft.excerpts.length + 1),
      text: '',
      locator: '',
    }
    edit(originalExcerpt.current)
    show('excerpt')
  }
  function finishPaste(p: Paste, inline = false, remove?: string) {
    const field = composer.current
    show(undefined)
    setPaste(undefined)
    requestAnimationFrame(() => {
      if (
        !field ||
        field !== composer.current ||
        !field.isConnected ||
        field.readOnly ||
        field.disabled ||
        field.dataset.draft !== p.draft ||
        field.value !== p.question
      )
        return
      field.focus({ preventScroll: true })
      field.setSelectionRange(p.start, p.end, p.direction)
      if (!inline) return
      const question = pastedText(p)
      // Use the native editing command so Ctrl+Z can undo the insertion in WebView2.
      if (!document.execCommand('insertText', false, p.text) || field.value !== question || remove) {
        patch({
          question,
          ...(remove
            ? {
                excerpts: draft.excerpts.filter((x) => x.id !== remove),
                excluded: draft.excluded?.filter((id) => id !== remove),
              }
            : {}),
        })
      }
      rememberPaste(undefined)
    })
  }
  const fresh = !turns.length
  const additions: Action[] = [
    { label: 'Add excerpt', icon: TextQuote, run: () => editExcerpt(), disabled: !ready },
    ...(project ? [{ label: 'Add source', icon: BookOpen, run: () => show('sources'), disabled: !ready }] : []),
    {
      label: 'Attach files or conversation',
      icon: Paperclip,
      run: () => show('attachments'),
      disabled: !ready || inspecting,
    },
  ]
  const draftsLabel = alternatives.length
    ? 'Drafts · ' + alternatives.length + ' parked'
    : unsaved || !canManageDrafts
      ? 'Park draft'
      : hasSaved
        ? 'Drafts · ' + device.index?.here.length + ' saved'
        : 'Manage saved drafts'
  const actions: Action[] = [
    ...(!fresh ? [{ label: 'Prompts', icon: TextCursorInput, run: () => openPrompt(), disabled: !ready }] : []),
    {
      label: draftsLabel,
      icon: NotebookPen,
      run: showParked,
      disabled: !ready || !canManageDrafts,
      hint: canManageDrafts
        ? 'Keep, restore or manage a private draft'
        : 'Write a question or attach material first',
    },
    ...(choice.model
      ? [
          {
            label: 'Compare new answers',
            icon: Columns2,
            run: startComparison,
            disabled: !canCompare,
            hint: 'Review two independent requests with separate approvals',
          },
        ]
      : []),
    ...(!choice.model || choice.error || problem || failedHere || isSimulated(choice.model)
      ? [{ label: 'Connect a model', icon: Cable, run: () => session.connect() }]
      : []),
    {
      label: 'Copy for my agent',
      icon: Copy,
      run: () => show('copy'),
      disabled: !draft.question.trim() || needsFiles,
    },
    { label: 'Paste answer', icon: ClipboardPaste, run: () => show('paste'), disabled: needsFiles },
    ...(create ? [{ label: 'Create a project', icon: FolderPlus, run: create }] : []),
  ]
  const workingHere = working && !waitingElsewhere
  const canRejoin =
    discussion?.automatic &&
    turns.length === 1 &&
    !draft.question &&
    !draft.excerpts.length &&
    !org?.kept[thread] &&
    !org?.names[thread] &&
    !org?.hidden.includes(thread) &&
    !org?.notes.some((n) => n.turnId === thread && n.scope === 'branch') &&
    !threads.some((t) => t.fork?.turnId === thread) &&
    !branches.some(([, d]) => d.fork?.turnId === thread)
  return (
    <section className={'conversation' + (fresh ? ' fresh' : '')} data-busy={saving}>
      {fresh && fork && (
        <h1 className="workspace-sr">{org?.names[thread] ?? discussion?.title ?? 'Side question'}</h1>
      )}
      {pair && project && navigation && (
        <CompareAnswers
          firstRun={pair}
          project={project}
          runs={activity.latest?.projectId === project.id ? [...history, activity.latest] : history}
          close={() => viewPair(undefined)}
          open={(id, task) => {
            viewPair(undefined)
            navigation.runs(id, task)
          }}
        />
      )}
      {project && (
        <div className="discussion-controls">
          {navigation?.back && (
            <button className="ws-btn" onClick={navigation.back}>
              Back
            </button>
          )}
          <label className="thread-picker">
            <select
              aria-label="Discussion"
              title={org?.names[thread] ?? discussion?.title ?? 'Choose discussion'}
              value={thread}
              disabled={!ready}
              onChange={(e) => changeThread(e.target.value)}
            >
              <option value="">New question here</option>
              {threads
                .filter((t) => thread === t.id || !org?.hidden.includes(t.id))
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.fork ? '↳ ' : ''}
                    {org?.names[t.id] ??
                      (repeatsHeading || (t.title === project.title && t.id === threads[0]?.id)
                        ? 'Main discussion'
                        : t.title)}
                  </option>
                ))}
              {branches.map(([, d]) => (
                <option key={d.id} value={d.id}>
                  ↳ Draft · {d.question.slice(0, 40) || 'Side question'}
                </option>
              ))}
            </select>
            <ChevronDown size={14} />
          </label>
          {!!turns.length && (
            <button
              className="ws-icon"
              aria-label="Find in discussion"
              {...keyHint('findDiscussion')}
              disabled={!ready}
              onClick={startFind}
            >
              <Search />
            </button>
          )}
          {unread && navigation && (
            <button
              className="ws-btn compact primary"
              onClick={() => {
                notify(undefined)
                navigation.go(unread)
              }}
            >
              Jump to latest reply
            </button>
          )}
          {position && (
            <button
              className="ws-btn compact"
              onClick={() => {
                position.restore()
                returnHere(undefined)
              }}
            >
              Back to reading position
            </button>
          )}
          {!!turns.length && (
            <>
              <button
                type="button"
                className="ws-icon"
                aria-label="Question outline"
                {...keyHint('outline')}
                disabled={!ready}
                onClick={openOutline}
              >
                <ListTree aria-hidden />
              </button>
              <button
                type="button"
                className="ws-icon"
                aria-pressed={reading}
                title={reading ? 'Exit reading view' : 'Reading view'}
                aria-label={reading ? 'Exit reading view' : 'Reading view'}
                disabled={!ready}
                onClick={() => read(!reading)}
              >
                <BookOpen aria-hidden />
              </button>
            </>
          )}
          <button className="ws-btn quiet compact" disabled={!ready} onClick={() => changeThread('')}>
            <MessageSquarePlus />
            New question here
          </button>
          <button
            className="ws-icon"
            aria-label="Rename project"
            title="Rename project"
            disabled={!ready}
            onClick={() => show('rename')}
          >
            <Pencil />
          </button>
          <button className="ws-icon" aria-label="Show folder" title="Show folder" onClick={() => show('folder')}>
            <FolderOpen />
          </button>
          {discussion && (
            <button
              className="ws-icon"
              aria-label="Delete discussion"
              title="Delete discussion"
              disabled={!ready || !!retrying}
              onClick={() => session.remove({ kind: 'discussion', id: discussion.id })}
            >
              <Trash2 />
            </button>
          )}
          {navigation && threads.length > 0 && (
            <Resume project={project} history={history} navigation={navigation} />
          )}
        </div>
      )}
      {outline !== undefined && project && navigation && (
        <Outline
          current={outline}
          turns={turns}
          history={history}
          project={project}
          heading={
            (discussion?.fork ? 'Branch · ' : '') +
            (org?.names[thread] ??
              (firstQuestion === discussion?.title
                ? discussion?.fork
                  ? 'Side discussion'
                  : 'Main discussion'
                : discussion?.title) ??
              'Current discussion')
          }
          navigation={navigation}
          close={() => showOutline(undefined)}
          choose={(id) => {
            showOutline(undefined)
            if (readingOrigin.current) returnHere({ restore: readingOrigin.current })
            navigation.go(id, '', undefined, true)
          }}
        />
      )}
      {finder?.key === key && (
        <DiscussionFind
          area={area}
          revision={history}
          choose={(node, start, text) => {
            find(undefined)
            returnHere({ restore: finder.restore })
            requestAnimationFrame(() => {
              if (node.isConnected) selectRange(node, start, text)
            })
          }}
          close={() => {
            find(undefined)
            requestAnimationFrame(finder.restore)
          }}
        />
      )}
      {reviewQuote && <QuoteReview {...reviewQuote} close={() => checkQuote(undefined)} />}
      {fork && navigation && (
        <div className="branch-context" aria-label="Side discussion" role="group">
          <button
            className="ws-btn"
            disabled={!ready}
            onClick={() => navigation.go(fork.turnId, fork.quote, fork.anchor ?? null)}
          >
            ← Return to parent
          </button>
          <details>
            <summary>
              {fork.alternative ? 'What if?' : 'Exploring'} · <RichText compact>{fork.quote.slice(0, 82)}</RichText>
            </summary>
            <strong>
              From{' '}
              {(parentId && (org?.names[parentId] ?? threads.find((d) => d.id === parentId)?.title)) ||
                'Parent discussion'}
            </strong>
            <div>
              <RichText>{fork.quote}</RichText>
            </div>
            {fork.alternative && (
              <div>
                Only here · <RichText>{fork.alternative}</RichText>
              </div>
            )}
          </details>
          {draft.fork && (
            <button
              className="ws-icon"
              aria-label="Discard side question"
              title="Discard side question"
              onClick={() => {
                memory.drafts.delete(key)
                memory.models.delete(key)
                navigation.go(fork.turnId, fork.quote, fork.anchor ?? null)
              }}
            >
              <X />
            </button>
          )}
          {canRejoin && (
            <button className="ws-btn" disabled={!ready || working} onClick={() => show('undo')}>
              Undo branch
            </button>
          )}
        </div>
      )}
      {dialog === 'undo' && project && fork && (
        <Modal title="Undo automatic branch" close={saving ? undefined : () => show(undefined)}>
          <div className="dialog-stack">
            <p>
              Return this exchange to its original discussion. Future follow-ups there may include it. Its recorded
              request and answer stay unchanged.
            </p>
            <div className="ws-quote">
              <RichText>{turns[0].question}</RichText>
            </div>
            {error && <p role="alert">{error}</p>}
            <button
              className="ws-btn primary"
              disabled={!canRejoin || saving}
              onClick={() =>
                void commit(async () => {
                  const next = await desktop.undoBranch(project, thread)
                  const parent = next.journal.turns.find((t) => t.id === thread)!.threadId
                  memory.drafts.delete(key)
                  memory.models.delete(key)
                  memory.copied.delete(key)
                  display(next)
                  changeThread(parent)
                  show(undefined)
                })
              }
            >
              Move exchange back
            </button>
          </div>
        </Modal>
      )}
      {!fresh && (
        <div className="discussion-log" ref={area} tabIndex={0} role="region" aria-label="Conversation history">
          <div className="conversation-width">
            {turns.map((t, i) => (
              <article
                key={t.id}
                data-turn={t.id}
                className={'turn' + (reading && !expanded.includes(t.id) ? ' reading-turn' : '')}
                tabIndex={-1}
              >
                <div className="question-bubble" tabIndex={-1}>
                  {t.question.includes('\n') ? (
                    <div className="turn-question" role="heading" aria-level={i === 0 ? 1 : 2}>
                      <RichText>{t.question}</RichText>
                    </div>
                  ) : i === 0 ? (
                    <h1 className="turn-question" aria-description={org?.names[thread] ?? discussion?.title}>
                      <RichText compact links>
                        {t.question}
                      </RichText>
                    </h1>
                  ) : (
                    <h2 className="turn-question">
                      <RichText compact links>
                        {t.question}
                      </RichText>
                    </h2>
                  )}
                  <div className="question-sources">
                    {t.excerpts.map((e) => (
                      <details key={e.id}>
                        <summary>
                          <Database size={14} aria-hidden />{' '}
                          <span>
                            {e.title} {e.locator}
                          </span>{' '}
                          <ChevronDown size={14} aria-hidden />
                        </summary>
                        <div className="ws-disclosure">
                          <div>
                            <RichText>{e.text}</RichText>
                          </div>
                          <button
                            className="ws-btn compact"
                            disabled={!!retrying || draft.excerpts.some((x) => x.id === e.id)}
                            onClick={() =>
                              prepare({
                                excerpts: [e],
                                onlyQuestion: false,
                                needsFiles: isSavedPdf(e) ? [...(draft.needsFiles ?? []), e.id] : draft.needsFiles,
                              })
                            }
                          >
                            Include in follow-up
                          </button>
                        </div>
                      </details>
                    ))}
                    <span className="turn-order">Question {i + 1}</span>
                    {!retrying && (
                      <button
                        className="ws-icon compact recall-question"
                        type="button"
                        aria-label="Recall question"
                        title="Recall question"
                        disabled={!ready}
                        onClick={() => recall.show(t)}
                      >
                        <History size={15} aria-hidden />
                      </button>
                    )}
                    {reading && (
                      <button
                        className="ws-btn compact quiet"
                        aria-expanded={expanded.includes(t.id)}
                        onClick={() =>
                          expand((ids) => (ids.includes(t.id) ? ids.filter((id) => id !== t.id) : [...ids, t.id]))
                        }
                      >
                        {expanded.includes(t.id) ? 'Fold details' : 'Show details'}
                      </button>
                    )}
                  </div>
                </div>
                <TurnAnswer
                  turn={t}
                  history={history}
                  activity={activity}
                  viewPair={viewPair}
                  resumePair={ready && !working ? session.pausedComparison : undefined}
                  render={(answer, run) => (
                    <AnswerActions
                      onPassage={(text) => {
                        passage.current = text ? { key, text } : undefined
                      }}
                      ask={(q) =>
                        retrying ? announce('Cancel the retry before preparing a follow-up.') : stageQuote(q)
                      }
                      context={{
                        answer,
                        run,
                        turn: t,
                        project: project!,
                        session,
                        history,
                        prepare,
                        explore,
                        navigation: navigation!,
                      }}
                    />
                  )}
                  retry={(turn, run) => {
                    const included = run.chat?.materials ?? []
                    retry({
                      id: turn.id,
                      question: turn.question,
                      excerpts: turn.excerpts,
                      retryRun: run.id,
                      needsFiles: turn.excerpts.filter(isSavedPdf).map((e) => e.id),
                      projectSources: included.filter((m) => m.revision).map((m) => m.id),
                      excluded: [
                        ...turn.excerpts.filter((e) => !included.some((m) => m.id === e.id)).map((e) => e.id),
                        ...turns.filter((t) => !run.chat?.history.includes(t.id)).map((t) => t.id),
                      ],
                    })
                    if (!choice.model) choice.select(run.settings.model)
                    composer.current?.focus()
                  }}
                />
              </article>
            ))}
            {project && navigation && <Changes c={{ project, navigation, prepare }} />}
          </div>
        </div>
      )}
      <div className="compose-region">
        <div className="conversation-width">
          {fresh && !fork && (
            <div className="ask-heading">
              <img src={mark(session.theme)} width="42" height="42" alt="" />
              <h1>What are you working on?</h1>
            </div>
          )}
          {error && !dialog && <p role="alert">{error}</p>}
          {recovering && !retrying && !draft.fork && (
            <Recovery key={key} projectId={pid} threadId={thread} occupied={unsaved || !ready}
              restore={(question) => {
                patch({ question })
                announce('Question text restored. Check attachments and destination before sending.')
                composer.current?.focus()
              }}
            />
          )}
          {inspecting && !dialog && <small role="status">Inspecting local files…</small>}
          {notice && (
            <p className="conversation-note" role="status">
              {notice}
            </p>
          )}
          {retrying && (
            <p className="conversation-note">
              A previous attempt may have incurred charges. Send approves one new attempt.
              <button className="ws-btn" onClick={() => retry(undefined)}>
                Cancel retry
              </button>
            </p>
          )}
          <div className="ask-box" ref={drop.box}>
            <div className="ask-materials">
              {!!draft.projectSources?.length && (
                <div className="attachments">
                  {draft.projectSources.map((id) => {
                    const item = project?.document.items.find((i) => i.id === id)
                    return (
                      <div className="ws-chip" key={id}>
                        <button disabled={!!retrying} onClick={() => show('sources')} title={item?.locator}>
                          <Database size={14} aria-hidden />
                          {item?.title ?? 'Missing source'}
                          {draft.onlyQuestion ? ' · Local only' : ''}
                          {staleSources.includes(id) && ' · Review changes'}
                        </button>
                        <button
                          className="remove-chip"
                          aria-label={'Remove source ' + (item?.title ?? id)}
                          onClick={(event) => {
                            focusAfterRemoval(event.currentTarget)
                            patch(withSource(draft, id))
                          }}
                        >
                          <X size={14} />
                        </button>
                      </div>
                    )
                  })}
                </div>
              )}
              {mustReview && (
                <small role="alert">
                  A source changed or is unavailable. Reopen it in Add source to confirm its current revision or
                  remove it.
                </small>
              )}
              {needsFiles && (
                <small role="alert">
                  File access expired.{' '}
                  {retrying
                    ? 'Exclude the stored passage from this retry or cancel the retry and reselect the file for a new question.'
                    : 'Remove and reselect each file or open its excerpt to confirm a manual copy.'}
                </small>
              )}
              {draft.excerpts.length > 0 && (
                <div className="attachments">
                  {draft.excerpts.map((e) => (
                    <div className="ws-chip" key={e.id}>
                      <button
                        type="button"
                        disabled={!!retrying}
                        onClick={() => {
                          if (
                            draft.files?.some((b) => b.id === e.id) ||
                            draft.pdfs?.some((b) => b.id === e.id) ||
                            draft.needsFiles?.includes(e.id)
                          ) {
                            edit(e)
                            show('readonly')
                          } else editExcerpt(e)
                        }}
                      >
                        <TextQuote size={14} aria-hidden />
                        {e.title}
                        {draft.needsFiles?.includes(e.id) && ' · Check file'}
                        {draft.quotes?.[e.id] && draft.quotes[e.id].quote !== e.text ? ' · Edited' : ''}
                        {draft.onlyQuestion || draft.excluded?.includes(e.id) ? ' · Local only' : ''}
                      </button>
                      {draft.quotes?.[e.id] && (
                        <button
                          className="ws-inline"
                          onClick={() => {
                            const source = draft.quotes![e.id]
                            if (!project?.journal.turns.some((t) => t.id === source.turnId))
                              checkQuote({ quote: source.quote })
                            else navigation?.go(source.turnId, source.quote, source.anchor)
                          }}
                        >
                          Original passage
                        </button>
                      )}
                      {!retrying &&
                        reversible?.id === e.id &&
                        reversible.paste.draft === draft.id &&
                        reversible.paste.question === draft.question && (
                          <button
                            className="ws-inline"
                            onClick={() => finishPaste({ ...reversible.paste, text: e.text }, true, e.id)}
                          >
                            Move paste inline
                          </button>
                        )}
                      {!retrying && (
                        <button
                          className="remove-chip"
                          aria-label={'Remove ' + e.title}
                          title={'Remove ' + e.title}
                          onClick={(event) => {
                            focusAfterRemoval(event.currentTarget)
                            releasePassages(draft.pdfs?.filter((b) => b.id === e.id))
                            patch({
                              excerpts: draft.excerpts.filter((x) => x.id !== e.id),
                              excluded: draft.excluded?.filter((id) => id !== e.id),
                              files: draft.files?.filter((b) => b.id !== e.id),
                              pdfs: draft.pdfs?.filter((b) => b.id !== e.id),
                              needsFiles: draft.needsFiles?.filter((id) => id !== e.id),
                            })
                          }}
                        >
                          <X size={14} />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
              {recall.active && (
                <small role="status">Recalled question · Up or Down to browse · Escape to clear</small>
              )}
            </div>
            {completion.menu}
            <textarea
              ref={composer}
              data-draft={draft.id}
              {...completion.attributes}
              onPointerDown={completion.dismiss}
              onCompositionStart={completion.dismiss}
              rows={1}
              className="question-input"
              aria-label="Your question"
              placeholder={fresh ? 'Ask a research question or paste your notes…' : 'Ask a follow-up…'}
              disabled={saving}
              value={draft.question}
              onBlur={(event) => {
                recall.leave()
                completion.dismiss()
                const el = event.currentTarget
                if (!retrying) memory.carets.set(key, [el.selectionStart, el.selectionEnd, el.selectionDirection])
              }}
              readOnly={!!retrying}
              onPaste={(e) => {
                if (retrying || !ready) return
                completion.dismiss()
                const text = e.clipboardData.getData('text/plain')
                if (text.trimStart().startsWith('# r3lemma handoff')) {
                  e.preventDefault()
                  importText(text)
                  show('import')
                } else if (bytes(text) >= pasteThreshold) {
                  e.preventDefault()
                  setPaste(selectionForPaste(e.currentTarget, draft.id, text))
                  show('large')
                }
              }}
              onChange={(e) => {
                recall.leave()
                completion.change(e.currentTarget, e.nativeEvent as InputEvent)
                patch({ question: e.target.value })
              }}
              onKeyDown={(e) => {
                if (completion.handle(e) || recall.handle(e)) return
                if (
                  e.key === 'Enter' &&
                  sendsOnEnter(enter, draft.question, mac, e.nativeEvent) &&
                  !e.defaultPrevented &&
                  !composingText(e.nativeEvent)
                ) {
                  e.preventDefault()
                  if (!e.repeat) send()
                }
              }}
            />
            <div className="ask-actions">
              {!retrying && (
                <ActionPopover
                  label="Add context"
                  hint="Add an excerpt, project source, file or conversation"
                  icon={Plus}
                  actions={additions}
                  disabled={!ready}
                />
              )}
              <ProviderChoice
                value={choice.model}
                providers={choice.providers}
                label="Conversation"
                origin={choice.origin}
                setup={session.connect}
                simulated={['Sim Analyst']}
                onChange={choice.select}
              />
              {!retrying && (
                <ActionPopover
                  label="Question actions"
                  hint={draftsLabel + ', model setup and external answers'}
                  icon={Ellipsis}
                  actions={actions}
                  count={alternatives.length || device.index?.here.length}
                />
              )}
              <span className="ask-spacer" aria-hidden />
              {!retrying && (
                <button
                  type="button"
                  className={'ws-btn submit-turn' + (!choice.model && !workingHere ? ' primary' : ' quiet')}
                  disabled={!ready || !draft.question.trim() || needsFiles}
                  onClick={save}
                >
                  <Save aria-hidden /> Save locally
                </button>
              )}
              {workingHere && activity.error && !activity.stopping ? (
                <button
                  type="button"
                  className="ws-btn primary"
                  aria-describedby="send-busy"
                  onClick={activity.retry}
                >
                  Retry saving reply
                </button>
              ) : workingHere && activity.latest ? (
                <button
                  className="ws-btn danger stop-turn"
                  disabled={activity.stopping && !activity.error}
                  aria-describedby="send-busy"
                  onClick={() => activity.stop(activity.latest!)}
                >
                  <Square size={14} fill="currentColor" aria-hidden />{' '}
                  {activity.stopping ? (activity.error ? 'Retry stop' : 'Stopping…') : 'Stop'}
                </button>
              ) : choice.model ? (
                <button
                  className="ws-btn primary"
                  disabled={!ready || !preview || working || mustReview}
                  aria-label="Send"
                  aria-busy={pending || undefined}
                  title={'Send (' + shortcut + ')'}
                  aria-description={'Send with ' + shortcut}
                  aria-keyshortcuts={shortcut.replace('Ctrl', 'Control').replace('⌘', 'Meta')}
                  aria-describedby={working ? 'send-busy' : 'send-details'}
                  onClick={(event) => {
                    if (event.detail <= 1) send()
                  }}
                >
                  <ArrowUp aria-hidden />
                  Send{' '}
                  <kbd aria-hidden className="send-key">
                    {shortcut === 'Enter' ? '↵' : shortcut}
                  </kbd>
                </button>
              ) : null}
            </div>
          </div>
          {working && (
            <div className="conversation-note send-busy" id="send-busy">
              <span>
                {activity.error
                  ? activity.stopping
                    ? 'The stop was not saved. Check the active run.'
                    : 'Work paused in ' + session.runOwner + '. Retrying the save makes no new request.'
                  : activity.stopping
                    ? 'Stopping the active run…'
                    : activity.received && !waitingElsewhere
                      ? activity.settling
                        ? 'Saving the response locally…'
                        : 'Response received. Finish open edits to save it locally.'
                      : waitingElsewhere
                        ? 'Send is waiting for work in ' + session.runOwner + '.'
                        : 'Working in ' + session.runOwner + '. Wait for this reply or stop it before sending.'}
              </span>
              {(waitingElsewhere || activity.error) && (
                <button className="ws-inline" disabled={!ready} onClick={session.showRun}>
                  Show run
                </button>
              )}
            </div>
          )}
          {!choice.model && choice.origin && (
            <p className="conversation-note">
              Simulation preference · {choice.origin}. Choose a destination to send.
            </p>
          )}
          {choice.model ? (
            <div className="conversation-note" id="send-details">
              {isSimulated(choice.model)
                ? 'Simulation only · No real model response'
                : destination(choice.model) + ' · 1 launch · Charges may apply'}
              <span>· {choice.origin}</span>
              {!choice.inherit && (
                <button type="button" className="ws-inline" onClick={choice.reset}>
                  Use defaults
                </button>
              )}
              {choice.error && <span role="alert"> · {choice.error}</span>}
              {problem && <span role="alert"> · {problem}</span>}
              {!working && !draft.question.trim() && <span> · Enter a question to send.</span>}
            </div>
          ) : (
            choice.choices.length > 0 && (
              <div className="ask-options quick-models">
                {choice.choices.map((c) => (
                  <button
                    className="ws-btn quiet compact"
                    key={c.value}
                    title={c.name}
                    onClick={() => {
                      choice.select(c.value)
                      composer.current?.focus()
                    }}
                  >
                    <ProviderIcon provider={c.provider} />
                    Use {names[c.provider]}
                  </button>
                ))}
              </div>
            )
          )}
          {choice.model && (
            <Request
              history={history}
              key={draft.id}
              draft={draft}
              patch={patch}
              project={project}
              preview={preview}
              turns={path}
              inspect={navigation?.runs}
              previous={previous}
              back={() => composer.current?.focus({ preventScroll: true })}
              pending={pending}
              model={choice.model}
              origin={choice.origin}
              problem={
                choice.error ||
                problem ||
                (needsFiles
                  ? 'Reselect the changed or missing file before sending.'
                  : mustReview
                    ? 'Review the changed or missing project source first.'
                    : undefined)
              }
            />
          )}
          {fresh && !retrying && (
            <div className="ask-options start-options">
              <button className="ws-btn compact quiet" onClick={() => show('example')}>
                <FlaskConical size={14} aria-hidden /> Try an example
              </button>
              <button className="ws-btn compact quiet" onClick={() => openPrompt()} disabled={!ready}>
                Prompts
              </button>
              {!project && (
                <button className="ws-btn compact quiet" onClick={() => show('first')}>
                  Ways to start
                </button>
              )}
            </div>
          )}
        </div>
      </div>
      {recall.dialog}
      {dialog === 'prompts' && prompt && (
        <Prompts
          source={prompt}
          close={() => show(undefined)}
          insert={(text) => {
            if (prompt.draft !== draft.id || prompt.question !== draft.question || retrying) return
            const question = draft.question.slice(0, prompt.start) + text + draft.question.slice(prompt.end)
            patch({ question })
            show(undefined)
            const caret = prompt.start + text.length
            focusPane(() => {
              const field = composer.current
              if (!field || field.dataset.draft !== prompt.draft || field.value !== question) return
              field.focus({ preventScroll: true })
              field.setSelectionRange(caret, caret)
            })
          }}
        />
      )}
      {dialog === 'parked' && (
        <ParkedDrafts
          key={key}
          session={session}
          owner={key}
          focus={parkedFocus}
          draft={draft}
          device={device}
          record={project}
          destination={choice.model ? destination(choice.model) : ''}
          project={project?.title ?? 'New conversation'}
          discussion={scopeLabel}
          close={() => show(undefined)}
          replace={(next, fromDevice) => {
            const target = fromDevice && next.fork ? pid + '/' + next.id : key
            memory.drafts.set(target, next)
            memory.carets.delete(target)
            memory.copied.delete(target)
            if (target !== key) {
              if (!choice.inherit) memory.models.set(target, choice.model)
              changeThread(next.id)
            }
            session.draftsChanged()
            warn('')
            compare(undefined)
            announce(
              fromDevice
                ? 'Restored a copy. Check the current destination and request before sending.'
                : next.files?.length
                  ? 'Check file access. Remove and reselect any file that has changed.'
                  : '',
            )
            refreshPreview()
            show(undefined)
            focusPane(() => composer.current?.focus())
          }}
        />
      )}
      {quote && (
        <AskQuote
          quote={quote}
          draft={draft}
          close={() => stageQuote(undefined)}
          apply={(next) => {
            patch(next)
            stageQuote(undefined)
            focusPane(() => composer.current?.focus())
          }}
        />
      )}
      {dialog === 'sources' && project && (
        <SourcePicker project={project} draft={draft} choose={chooseSource} close={() => show(undefined)} />
      )}
      {dialog === 'example' && <Example close={() => show(undefined)} />}
      {dialog === 'first' && (
        <FirstAnswer
          choice={choice}
          hasQuestion={!!draft.question.trim()}
          open={show}
          close={() => {
            show(undefined)
            focusPane(() => composer.current?.focus())
          }}
          setup={(provider) => {
            show(undefined)
            session.connect(provider)
          }}
        />
      )}
      {dialog === 'pdf' && (
        <PdfReader
          key={draft.id}
          onlyQuestion={draft.onlyQuestion}
          full={draft.excerpts.length >= 100}
          close={closeMaterials}
          manual={editExcerpt}
          attach={({ excerpt, binding }, include) => {
            if (!ready || retrying || memory.drafts.get(key) !== draft) {
              releasePassages([binding])
              return
            }
            patch({
              excerpts: [...draft.excerpts, excerpt],
              pdfs: [...(draft.pdfs ?? []), binding],
              excluded: include ? draft.excluded : [...(draft.excluded ?? []), excerpt.id],
            })
            closeMaterials()
          }}
        />
      )}
      {dialog === 'attachments' && (
        <Attachments
          target={drop.attachments}
          inspect={inspectFiles}
          close={closeMaterials}
          busy={inspecting}
          error={inspectionIssue}
          pdf={() => show('pdf')}
          handoff={() => {
            importText('')
            show('import')
          }}
        />
      )}
      {dialog === 'files' && (
        <FileSelection
          key={draft.id}
          rows={candidates}
          onlyQuestion={draft.onlyQuestion}
          available={100 - draft.excerpts.length}
          manual={() =>
            editExcerpt({
              id: uid(),
              title: 'PDF excerpt',
              locator: 'Manual PDF transcription · Unverified',
              text: '',
            })
          }
          close={closeMaterials}
          attach={(picked) => {
            if (!ready || retrying || memory.drafts.get(key) !== draft) return
            patch({
              watch: [...(draft.watch ?? []), ...picked.filter((p) => p.watch).map((p) => p.binding.id)],
              excerpts: [...draft.excerpts, ...picked.map((p) => p.excerpt)],
              files: [...(draft.files ?? []), ...picked.map((p) => p.binding)],
              excluded: [...(draft.excluded ?? []), ...picked.filter((p) => !p.share).map((p) => p.excerpt.id)],
            })
            closeMaterials()
          }}
        />
      )}
      {dialog === 'readonly' && editing && (
        <StoredExcerpt
          draft={draft}
          excerpt={editing}
          close={closeMaterials}
          manual={() => {
            releasePassages(draft.pdfs?.filter((b) => b.id === editing.id))
            patch({
              needsFiles: draft.needsFiles?.filter((id) => id !== editing.id),
              pdfs: draft.pdfs?.filter((b) => b.id !== editing.id),
              files: draft.files?.filter((b) => b.id !== editing.id),
              excerpts: draft.excerpts.map((e) => (e.id === editing.id ? asManual(e) : e)),
            })
            closeMaterials()
          }}
        />
      )}
      {dialog === 'import' && (
        <BringWork
          initial={initial}
          close={closeMaterials}
          busy={saving}
          error={error}
          save={(selection) =>
            void commit(async () => {
              const submission = { ...input(), ...selection }
              saved(await desktop.saveConversation(submission), selection.id, hasDraft(draft) ? 'keep' : 'clear')
            })
          }
        />
      )}
      {(dialog === 'copy' || dialog === 'paste') && (
        <ExternalExchange
          key={draft.id}
          mode={dialog}
          sourceNote={
            draft.projectSources?.length && !draft.onlyQuestion && (!preview || mustReview)
              ? 'Project sources are omitted because their current text has not been reviewed. Return to the question to check them.'
              : undefined
          }
          copiedRequest={memory.copied.get(key)}
          check={(excerpts) => checkClipboard(draft, excerpts)}
          input={input()}
          materials={mustReview || draft.onlyQuestion ? [] : (preview?.record.materials ?? [])}
          excluded={draft.onlyQuestion ? draft.excerpts.map((e) => e.id) : draft.excluded}
          close={closeMaterials}
          busy={saving}
          error={error}
          copied={(snapshot) => {
            memory.copied.set(key, snapshot)
            closeMaterials()
            announce('Copied. Use Paste answer to keep the exchange here.')
          }}
          save={(submission) =>
            void commit(async () =>
              saved(
                await desktop.saveConversation(submission),
                submission.id,
                (!!draft.question && draft.question !== submission.question) ||
                  draft.projectSources?.some((id) => {
                    const current = preview?.record.materials.find((m) => m.id === id && m.revision)
                    return (
                      !current ||
                      !submission.excerpts.some(
                        (e) =>
                          e.title === current.title && e.text === current.text && e.locator === current.locator,
                      )
                    )
                  }) ||
                  draft.excerpts.some(
                    (e) =>
                      !submission.excerpts.some(
                        (s) => s.id === e.id && s.text === e.text && s.title === e.title && s.locator === e.locator,
                      ),
                  )
                  ? 'keep'
                  : 'clear',
              ),
            )
          }
        />
      )}
      {dialog === 'large' && paste && (
        <PasteChoice
          paste={paste}
          cancel={() => finishPaste(paste)}
          inline={() => finishPaste(paste, true)}
          excerpt={() => editExcerpt({ id: uid(), title: 'Pasted excerpt', text: paste.text, locator: '' })}
        />
      )}
      {dialog === 'excerpt' && editing && (
        <Modal title="Paste an excerpt" close={() => (paste ? finishPaste(paste) : closeMaterials())}>
          <form
            className="dialog-stack material-box"
            data-unsubmitted={
              !!paste ||
              editing.text !== originalExcerpt.current?.text ||
              editing.title !== originalExcerpt.current?.title ||
              editing.locator !== originalExcerpt.current?.locator
            }
            onSubmit={(e) => {
              e.preventDefault()
              if (excerptError || (paste && (paste.draft !== draft.id || paste.question !== draft.question))) return
              const excluded = (draft.excluded ?? []).filter((id) => id !== editing.id)
              const label = ['Manual PDF transcription · Unverified', 'Unverified manual copy'].find((prefix) =>
                originalExcerpt.current?.locator.startsWith(prefix),
              )
              const kept =
                label && !editing.locator.startsWith(label)
                  ? { ...editing, locator: label + (editing.locator ? ' · ' + editing.locator : '') }
                  : editing
              patch({
                excluded: includeExcerpt ? excluded : [...excluded, editing.id],
                excerpts: draft.excerpts.some((x) => x.id === editing.id)
                  ? draft.excerpts.map((x) => (x.id === editing.id ? kept : x))
                  : [...draft.excerpts, kept],
              })
              if (paste) {
                rememberPaste({ id: editing.id, paste })
                setPaste(undefined)
              }
              closeMaterials()
            }}
          >
            <div className="material-scroll dialog-stack">
              <label className="ws-field">
                Excerpt name
                <input
                  required
                  value={editing.title}
                  onChange={(e) => edit({ ...editing, title: e.target.value })}
                />
              </label>
              <label className="ws-field">
                Text
                <textarea
                  rows={7}
                  data-focus
                  required
                  value={editing.text}
                  onChange={(e) => edit({ ...editing, text: e.target.value })}
                />
              </label>
              <label className="ws-field">
                Location (optional)
                <input
                  placeholder="Page, equation or rows"
                  value={editing.locator}
                  onChange={(e) => edit({ ...editing, locator: e.target.value })}
                />
              </label>
              {draft.onlyQuestion ? (
                <small>Question alone is on. The excerpt will stay local.</small>
              ) : (
                <label className="ws-choice">
                  <input type="checkbox" checked={includeExcerpt} onChange={(e) => include(e.target.checked)} />
                  Include in this request
                </label>
              )}
            </div>
            <div className="material-footer">
              {excerptError && <p role="alert">{excerptError}</p>}
              <div className="ws-actions">
                <small>{bytes(editing.text).toLocaleString()} UTF-8 bytes</small>
                {!paste && (
                  <button className="ws-btn" type="button" onClick={closeMaterials}>
                    Cancel
                  </button>
                )}
                {paste && (
                  <button type="button" className="ws-btn" onClick={() => finishPaste(paste)}>
                    Cancel paste
                  </button>
                )}
                <button
                  className="ws-btn primary"
                  disabled={!editing.title.trim() || !editing.text.trim() || !!excerptError}
                >
                  Keep excerpt
                </button>
              </div>
            </div>
          </form>
        </Modal>
      )}
      {dialog === 'folder' && project && (
        <Modal title="Project folder" close={() => show(undefined)}>
          <div className="dialog-stack">
            <strong>
              <RichText compact>{project.title}</RichText>
            </strong>
            <RevealLocation id={project.id} path={project.folder} kind="project" />
          </div>
        </Modal>
      )}
      {dialog === 'rename' && project && (
        <Modal title="Rename project" close={() => show(undefined)}>
          <form
            className="dialog-stack"
            onSubmit={(e) => {
              e.preventDefault()
              const title = String(new FormData(e.currentTarget).get('name')).trim()
              if (!title) return
              void commit(async () => {
                const doc = amend(project.document, (p) => {
                  root(p).title = title
                })
                display(await desktop.saveDocument(pid, project.revision, doc))
                show(undefined)
              })
            }}
          >
            <label className="ws-field">
              Project name
              <input
                data-focus
                required
                maxLength={200}
                name="name"
                defaultValue={project.title}
                onChange={(event) => {
                  event.currentTarget.dataset.unsubmitted = String(event.currentTarget.value !== project.title)
                }}
              />
            </label>
            {error && <p role="alert">{error}</p>}
            <div className="ws-actions">
              <button className="ws-btn primary" disabled={!ready}>
                Rename
              </button>
            </div>
          </form>
        </Modal>
      )}
    </section>
  )
}
