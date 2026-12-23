import { RichText } from './RichText'
import { useEffect, useState, useRef, useSyncExternalStore } from 'react'
import { VisitLog, availableVisit, type Visit } from './desktop/history'
import { Recents } from './desktop/Recents'
import {
  Archive,
  FileDown,
  FolderInput,
  RotateCcw,
  SlidersHorizontal,
  Settings,
  HardDrive,
  LoaderCircle,
  Menu,
  Search,
  PanelLeft,
  Plus,
} from 'lucide-react'
import { Modal } from './Dialogs'
import { arrived, ProjectFiles, ProjectReceipt, type Arrival, type FileAction } from './ProjectFiles'
import { PathField } from './PathField'
import { AssistedProject } from './AssistedProject'
import { ProviderSettings } from './ProviderSettings'
import { isSimulated } from './model-picker/choices'
import { ProjectViews } from './ProjectViews'
import { ProjectSearch } from './ProjectSearch'
import { commandChoices, type ActionChoice, type SettingsPage } from './desktop/menus'
import { WorkspaceSettings, readingStyle } from './desktop/Settings'
import { sendMode } from './desktop/reading'
import { useDisplay, type Secondary } from './desktop/layout'
import type { Activity } from './Simulation'
import type { Project as Document, Update } from './model'
import { amend } from './workspace'
import { logo } from './brand'
import { Conversation } from './conversation/Conversation'
import { FreshComparison } from './conversation/FreshComparison'
import { ConversationMemory, type ComparisonDraft, type ResumeTarget } from './conversation/types'
import { desktop, type Location, type Project, type Simulation, type ProviderStatus } from './platform/desktop'
import {
  bindings,
  commandIds,
  dispatch,
  keyHint,
  labelOf,
  shortcut,
  settingsIndex,
  modifier,
  useCommands,
} from './desktop/menus'
import { useAppearance, useProjectsPane } from './desktop/Preferences'
import { useDismissal } from './desktop/Dismissal'
import { useAppUpdates } from './desktop/AppUpdates'
import { StatusBar } from './desktop/StatusBar'
import { useDesktopFileDrop } from './desktop/fileDrop'
import { useWorkspaceFocus } from './desktop/focus'
import { forgetProject, ProjectList } from './desktop/ProjectList'
import { DeleteDialog, forgetDeleted, type Removal } from './desktop/DeleteDialog'
import { updateRecovery } from './conversation/Recovery'
import { useRunAlerts } from './desktop/Alerts'
import { PresentationHost } from './desktop/Presentation'
import { eventText } from './desktop/runEvents'
import { FileSelection } from './conversation/BringWork'
import { ProjectSources, inspectFolder, projectNotes } from './ProjectSources'
import type { DeleteTarget, ProjectSource } from './platform/desktop'
import type { Candidate } from './conversation/types'
import './desktop.css'

type Draft =
  | {
      action: 'create'
      title: string
      question: string
      folder: string
      assisted?: boolean
      sources?: ProjectSource[]
      candidates?: Candidate[]
    }
  | { action: 'edit'; project: Project; question: string; reviewed?: boolean; folder?: string }
  | { action: 'locate'; location: Location; folder: string }

const titles = { create: 'New project', edit: 'Edit question', locate: 'Locate project' }
const submissions = { create: 'Create project', edit: 'Save changes', locate: 'Locate project' }

export function Desktop() {
  useDesktopFileDrop()
  const focusMessage = useWorkspaceFocus()
  const [projects, setProjects] = useState<Location[]>([])
  const [memory] = useState(() => new ConversationMemory())
  const [visits] = useState(() => new VisitLog())
  useSyncExternalStore(visits.subscribe, visits.snapshot)
  const [recent, showRecent] = useState(false)
  const [unavailable, explainVisit] = useState('')
  const [resume, go] = useState<ResumeTarget>()
  const [, refreshDrafts] = useState(0)
  const [chatBusy, lockChat] = useState(false)
  // The composer may remount when its first question creates a project.
  const [comparison, compare] = useState<ComparisonDraft>()
  const [pausedComparison, pauseComparison] = useState<{ project: string; first: string }>()
  const [active, setActive] = useState<Project>()
  const [removal, confirmRemoval] = useState<Removal>()
  const [removed, resetViews] = useState(0)
  const [receipt, setReceipt] = useState<{ id: string; folder: string; arrival: Arrival; open: boolean }>()
  const currentReceipt =
    receipt && receipt.id === active?.id && receipt.folder === active.folder ? receipt : undefined
  const [files, setFiles] = useState<FileAction>()
  const [providersOpen, setProvidersOpen] = useState(false)
  const [providerSection, setProviderSection] = useState<ProviderStatus['provider']>()
  const [settings, changeSettings] = useState<SettingsPage>()
  const displayOptions = useDisplay()
  const enter = sendMode.useValue()
  bindings.useValue()
  const [edits, setEdits] = useState<Document>()
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [latest, setLatest] = useState<Simulation>()
  const liveRun = useRef(latest)
  liveRun.current = latest
  const stoppingRun = useRef(false)
  const [readyAttempt, setReadyAttempt] = useState<string>()
  const [deliveryError, setDeliveryError] = useState('')
  const retrying = useRef<{ run: string; call: number } | undefined>(undefined)
  const [recovered, markRecovered] = useState<{ run: string; call: number }>()
  const [stopping, setStopping] = useState(false)
  const [settling, settle] = useState(false)
  const [draft, setDraft] = useState<Draft>()
  const [help, showHelp] = useState(false)
  const [actions, showActions] = useState<ActionChoice[]>()
  function findActions() {
    showActions(commandChoices())
  }
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [preferenceWarning, reportPreference] = useState('')
  const pane = useProjectsPane(reportPreference)
  const { expanded: sidebar, expand } = pane
  const { theme, control: appearance } = useAppearance(reportPreference)
  const dirty =
    draft?.action === 'create'
      ? !!(draft.title || draft.question || draft.folder || draft.sources?.length)
      : draft?.action === 'edit' && draft.question !== draft.project.question

  const operating = useRef(false)
  const [submitting, setSubmitting] = useState(false)
  async function run(operation: () => Promise<void>, submitting = false) {
    if (operating.current) return
    operating.current = true
    setSubmitting(submitting)
    setBusy(true)
    setError('')
    try {
      await operation()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      operating.current = false
      setSubmitting(false)
      setBusy(false)
    }
  }
  function load() {
    void run(async () => setProjects(await desktop.list()))
  }
  useEffect(load, [])

  // An edit arriving during a save builds on the visible draft. Send it only
  // after the preceding revision is acknowledged by the project database.
  const update: Update = (change) => {
    if (active) setEdits((pending) => amend(pending ?? active.document, change))
  }
  useEffect(() => {
    if (!active || !edits || saving || saveError) return
    setSaving(true)
    desktop
      .saveDocument(active.id, active.revision, edits)
      .then((project) => {
        display(project)
        setEdits((pending) => (pending === edits ? undefined : pending))
      })
      .catch((e) => setSaveError(String(e)))
      .finally(() => setSaving(false))
  }, [active, edits, saving, saveError])
  const locked = busy || !!edits || !!error || settling || chatBusy
  const updates = useAppUpdates({
    busy: busy || saving || settling || chatBusy || stopping || !!removal,
    running: latest?.state === 'Working',
    comparing: !!comparison,
    dirty: !!edits || !!saveError || memory.dirty,
  })
  const { request, dialog: confirmation } = useDismissal(updates.installing)
  const externalAttempt =
    latest?.state === 'Working' && !isSimulated(latest.attempts[latest.calls - 1].model)
      ? latest.id + ':' + latest.calls
      : undefined
  const activity: Activity = {
    received: !!externalAttempt && readyAttempt === externalAttempt,
    settling,
    recovered,
    latest,
    stop,
    stopping,
    started: setLatest,
    promoted: ({ project, run }) => {
      display(project)
      if (run.id === latest?.id) setLatest(run)
    },
    error: deliveryError,
    retry: () => {
      if (!latest || !deliveryError || stopping || latest.state !== 'Working') return
      retrying.current = { run: latest.id, call: latest.calls }
      setDeliveryError('')
    },
  }
  const alert = useRunAlerts(
    activity,
    returnTo,
    locked ||
      pane.overlay ||
      !!draft ||
      !!providersOpen ||
      !!settings ||
      !!files ||
      (!!comparison && !pausedComparison),
  )
  const session = {
    memory,
    remove: (target: DeleteTarget) => {
      if (active && !locked) confirmRemoval({ location: active, snapshot: active, target })
    },
    compare: (next: ComparisonDraft) => {
      pauseComparison(undefined)
      compare(next)
    },
    pausedComparison:
      pausedComparison && pausedComparison.project === active?.id
        ? { first: pausedComparison.first, resume: () => pauseComparison(undefined) }
        : undefined,
    visits,
    navigationProblem: explainVisit,
    resume,
    arrived: () => go(undefined),
    draftsChanged: () => refreshDrafts((n) => n + 1),
    activity,
    // A project title can contain its first question. Use the same short run
    // reference in the composer, project list and status bar across workspaces.
    runOwner:
      latest && latest.projectId !== active?.id
        ? 'another project (run ' + latest.id.slice(0, 6) + ')'
        : 'this project',
    showRun: () => {
      if (latest && latest.id === liveRun.current?.id && latest.projectId === liveRun.current.projectId)
        returnTo({ project: latest.projectId, run: latest.id })
    },
    display,
    lock: lockChat,
    connect: (provider?: ProviderStatus['provider']) => {
      setProviderSection(provider)
      setProvidersOpen(true)
    },
    settingsOpen: providersOpen || !!settings,
    theme,
  }

  // Mixed batches can switch between simulated and external models at each
  // step. Subscribe once per live call, independently of open editors and saves.
  useEffect(() => {
    if (!latest || !externalAttempt || readyAttempt === externalAttempt || deliveryError || stopping) return
    let current = true
    desktop.waitForReply(latest.projectId, latest.id, latest.calls).then(
      () => {
        if (current) setReadyAttempt(externalAttempt)
      },
      (reason) => {
        if (current) setDeliveryError(String(reason))
      },
    )
    return () => {
      current = false
    }
  }, [latest, externalAttempt, readyAttempt, deliveryError, stopping])

  // Only an explicit launch creates a live attempt. Reading history never
  // schedules work. A ready reply can wait safely while the researcher edits.
  useEffect(() => {
    if (!latest || latest.state !== 'Working' || locked || deliveryError || stopping || draft || files) return
    if (externalAttempt && readyAttempt !== externalAttempt) return
    const attempt = latest
    async function deliver() {
      // Let the researcher finish an open editor before comparing revisions.
      if (document.querySelector('[data-unsaved="true"],[data-busy="true"]')) {
        timer = window.setTimeout(deliver, 250)
        return
      }
      settle(true)
      try {
        const progress = await desktop.advance(attempt.projectId, attempt.id, attempt.calls)
        if (!progress) {
          setReadyAttempt(undefined)
          return
        }
        const { project, run } = progress
        if (
          project.id === active?.id &&
          (project.revision !== active.revision || project.journal.revision !== active.journal.revision)
        )
          display(project)
        if (
          retrying.current?.run === attempt.id &&
          retrying.current.call === attempt.calls &&
          (run.state !== 'Working' || run.calls !== attempt.calls)
        ) {
          markRecovered(retrying.current)
          retrying.current = undefined
        }
        setLatest((current) => (current === attempt ? run : current))
      } catch (reason) {
        setDeliveryError(String(reason))
      } finally {
        settle(false)
      }
    }
    const delayed =
      attempt.settings.scenario === 'delayed' &&
      (attempt.calls === 2 || attempt.calls === 3 || attempt.attempts.length === 1)
    let timer = window.setTimeout(deliver, externalAttempt ? 0 : delayed ? 8000 : 650)
    return () => window.clearTimeout(timer)
  }, [latest, active, locked, deliveryError, stopping, draft, files, externalAttempt, readyAttempt])

  async function stop(attempt: Simulation) {
    const current = liveRun.current
    if (
      stoppingRun.current ||
      current?.state !== 'Working' ||
      current.id !== attempt.id ||
      current.projectId !== attempt.projectId ||
      current.calls !== attempt.calls
    )
      return
    stoppingRun.current = true
    retrying.current = undefined
    setStopping(true)
    setDeliveryError('')
    try {
      const stopped = await desktop.stop(attempt.projectId, attempt.id)
      setLatest((previous) =>
        previous?.id === stopped.id && previous.projectId === stopped.projectId ? stopped : previous,
      )
      setStopping(false)
    } catch (reason) {
      setDeliveryError('Work paused. Could not save the stop. ' + String(reason))
    } finally {
      stoppingRun.current = false
    }
  }
  const menu = !sidebar && (
    <button
      className="ws-icon show-projects"
      ref={pane.toggle}
      {...keyHint('sidebar', 'Show projects')}
      aria-label="Show projects"
      onClick={() => expand(true)}
    >
      <Menu />
    </button>
  )

  function create() {
    setDraft({ action: 'create', title: '', question: '', folder: '' })
  }
  function newConversation() {
    setActive(undefined)
    pane.closeOverlay()
    requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('.question-input')?.focus())
  }
  async function travel(dest: Visit, step = 0) {
    if (locked || document.querySelector('[data-unsaved=true]')) return
    showRecent(false)
    setBusy(true)
    try {
      let next: Visit | undefined = dest
      while (next) {
        const target: Visit = next
        let project = active?.id === target.project ? active : undefined
        if (!project && projects.some((p) => p.id === target.project)) {
          try {
            project = await desktop.open(target.project)
          } catch {
            /* skip an unavailable folder */
          }
        }
        if (!project || !availableVisit(project, target)) {
          visits.forget(target)
          explainVisit('Skipped an unavailable discussion or item.')
          next = step ? visits.peek(step) : undefined
          continue
        }
        if (step) visits.restore(target)
        else visits.visit({ ...target })
        if (target.thread) memory.selected.set(project.id, target.thread)
        pane.closeOverlay()
        if (active?.id !== project.id) display(project)
        go({ project: project.id, visit: target })
        break
      }
    } finally {
      setBusy(false)
    }
  }
  const previousVisit = visits.peek(-1),
    nextVisit = visits.peek(1)
  useCommands({
    recent: { run: locked || !visits.recent.length ? undefined : () => showRecent(true) },
    back: {
      run: !locked && previousVisit ? () => void travel(previousVisit, -1) : undefined,
      target: String(visits.snapshot()),
      title: previousVisit?.label,
    },
    forward: {
      run: !locked && nextVisit ? () => void travel(nextVisit, 1) : undefined,
      target: String(visits.snapshot()),
      title: nextVisit?.label,
    },
    ...Object.fromEntries(
      (Object.keys(settingsIndex) as SettingsPage[]).map((id) => [
        id,
        { run: locked ? undefined : () => changeSettings(id) },
      ]),
    ),
    ...(!active ? { search: { run: locked ? undefined : findActions } } : {}),
    conversation: { run: locked ? undefined : newConversation },
    create: { run: locked ? undefined : create },
    import: { run: locked ? undefined : () => setFiles('import') },
    restore: { run: locked ? undefined : () => setFiles('restore') },
    backup: { run: locked || !active ? undefined : () => setFiles('backup') },
    export: { run: locked || !active ? undefined : () => setFiles('export') },
    settings: { run: locked ? undefined : () => setProvidersOpen(true) },
    sidebar: { run: () => expand(!sidebar), checked: sidebar },
    help: { run: () => showHelp(true) },
    updates: { run: updates.open },
  })
  function edit() {
    if (active && !busy) setDraft({ action: 'edit', project: active, question: active.question })
  }
  function dismiss() {
    setError('')
    setDraft(undefined)
  }
  function close() {
    if (busy) return
    if (dirty)
      request({
        title: 'Discard changes?',
        detail:
          draft?.action === 'create'
            ? 'The new project details will be lost.'
            : 'The saved question will be kept and your edits will be lost.',
        action: 'Discard draft',
        accept: dismiss,
      })
    else dismiss()
  }
  function display(project: Project) {
    const { id, title, folder } = project
    setActive(project)
    setProjects((list) =>
      list.some((p) => p.id === id)
        ? list.map((p) => (p.id === id ? { id, title, folder } : p))
        : [...list, { id, title, folder }],
    )
  }
  function deleted(project: Project, target: DeleteTarget, result: Project | null) {
    const { id } = project
    forgetDeleted(memory, visits, project, target)
    if (target.kind !== 'item') updateRecovery(memory, reportPreference)
    if (
      latest?.projectId === id &&
      (target.kind !== 'item' || latest.attempts.some((attempt) => attempt.findingId === target.id))
    ) setLatest(undefined)
    if (resume?.project === id) go(undefined)
    if (result) {
      // Discard cached selections, jumps, answers and open inspectors.
      resetViews((n) => n + 1)
      display(result)
    } else {
      if (receipt?.id === id) setReceipt(undefined)
      if (active?.id === id) newConversation()
      setProjects((list) => list.filter((p) => p.id !== id))
      const problem = forgetProject(id)
      if (problem) reportPreference(problem)
    }
    confirmRemoval(undefined)
  }
  function showTree(project: Project, origin?: Arrival) {
    setReceipt(origin && { id: project.id, folder: project.folder, arrival: origin, open: false })
    pane.closeOverlay()
    display(project)
    setFiles(undefined)
    dismiss()
    requestAnimationFrame(() => document.querySelector<HTMLElement>('.tree-map')?.focus())
  }
  function open(location: Location, target?: ResumeTarget) {
    void run(async () => {
      try {
        showTree(await desktop.open(location.id))
        go(target)
      } catch (e) {
        if (active?.id === location.id) setActive(undefined)
        setDraft({ action: 'locate', location, folder: location.folder })
        throw e
      }
    })
  }
  function returnTo(target: ResumeTarget) {
    if (locked) return
    if (target.project && target.project !== active?.id) {
      const location = projects.find((p) => p.id === target.project)
      if (location) open(location, target)
    } else {
      if (!target.project) newConversation()
      go(target)
    }
  }
  // Only an explicit review or relocation can advance the draft's base revision.
  function review() {
    if (draft?.action !== 'edit') return
    void run(async () => {
      const project =
        draft.folder === undefined
          ? await desktop.open(draft.project.id)
          : await desktop.locate(draft.project.id, draft.folder.trim())
      display(project)
      setDraft({ action: 'edit', project, question: draft.question, reviewed: true })
    })
  }
  function submit() {
    if (!draft || busy) return
    if (draft.action === 'edit' && draft.folder !== undefined) return review()
    void run(async () => {
      if (draft.action === 'create')
        showTree(
          await desktop.create(draft.folder.trim(), draft.title.trim(), draft.question.trim(), draft.sources),
          { kind: 'create', notes: draft.sources?.length ?? 0 },
        )
      else if (draft.action === 'locate') showTree(await desktop.locate(draft.location.id, draft.folder.trim()))
      else showTree(await desktop.save(draft.project.id, draft.project.revision, draft.question.trim()))
    }, true)
  }

  const secondaryButton = (id: Secondary) => {
    const Icon = { create: Plus, import: FolderInput, restore: RotateCcw, backup: Archive, export: FileDown }[id]
    return (
      <button
        key={id}
        {...keyHint(id)}
        className="side-action"
        disabled={locked}
        onClick={() => (id === 'create' ? create() : setFiles(id))}
      >
        <Icon /> {labelOf(id)}
      </button>
    )
  }
  const moved = (id: Secondary) => displayOptions.more.includes(id)
  const above: Secondary[] = ['create', 'import', 'restore']
  const below: Secondary[] = active ? ['backup', 'export'] : []
  const more = [...above, ...below].filter(moved)
  return (
    <PresentationHost>
      <div
        className={
          'desktop shell' +
          (sidebar ? ' expanded' : '') +
          (pane.narrow ? ' use-overlay' : '') +
          (pane.overlay ? ' overlay-open' : '') +
          (pane.resizing ? ' resizing' : '')
        }
        style={{ ...pane.style, ...readingStyle(displayOptions) }}
        data-contrast={displayOptions.contrast}
        data-unsaved={dirty || !!edits}
        data-unsubmitted={memory.dirty}
        data-busy={saving || (!!draft && busy) || settling || chatBusy}
      >
        {pane.metric}
        <div className="sidebar-shade" onClick={() => expand(false)} />
        <span className="workspace-sr" role="status">
          {focusMessage}
        </span>
        <span className="workspace-sr" role="status" aria-atomic="true" data-run-alert>
          {alert && <span key={alert.project + alert.run + alert.kind}>{eventText[alert.kind]}</span>}
        </span>
        <aside id="projects-pane" aria-label="Projects" className="sidebar" inert={!sidebar}>
          <div className="brand">
            <img src={logo(theme)} height="27" alt="r3lemma" />
            <button
              className="ws-icon"
              ref={pane.collapse}
              {...keyHint('sidebar', 'Collapse sidebar')}
              onClick={() => expand(false)}
            >
              <PanelLeft />
            </button>
          </div>
          <button
            {...keyHint('conversation')}
            className="side-action new-conversation"
            disabled={locked}
            onClick={newConversation}
          >
            <Plus /> New conversation
          </button>
          <button
            className="side-action find-work"
            {...keyHint('search', active ? 'Find in project' : 'Find actions')}
            disabled={locked}
            onClick={() => {
              if (pane.overlay) {
                pane.closeOverlay()
                requestAnimationFrame(() => dispatch('search'))
              } else dispatch('search')
            }}
          >
            <Search />
            <span>{active ? 'Find in project' : 'Find actions'}</span>
            {shortcut('search') && <kbd aria-hidden>{shortcut('search')}</kbd>}
          </button>
          {above.filter((id) => !moved(id)).map(secondaryButton)}
          {!!more.length && (
            <details className="more-commands">
              <summary>More commands</summary>
              <div className="ws-disclosure">{more.map(secondaryButton)}</div>
            </details>
          )}
          <ProjectList
            projects={projects}
            active={active?.id}
            locked={locked}
            open={open}
            remove={(location) => confirmRemoval({
              location,
              snapshot: active?.id === location.id ? active : undefined,
              target: { kind: 'project' },
            })}
            working={latest?.state === 'Working' ? { id: latest.projectId, run: latest.id.slice(0, 6) } : undefined}
          />
          {below.some((id) => !moved(id)) && (
            <div className="desktop-files">{below.filter((id) => !moved(id)).map(secondaryButton)}</div>
          )}
          <div className="workspace-options">
            <button
              {...keyHint('settings')}
              className="side-action"
              disabled={locked}
              onClick={() => setProvidersOpen(true)}
            >
              <SlidersHorizontal /> Provider settings
            </button>
            <button
              className="ws-icon"
              disabled={locked}
              aria-label="Settings"
              title="Settings"
              onClick={() => changeSettings('preferences')}
            >
              <Settings />
            </button>
          </div>
          <div className="side-foot ws-row">
            <span className="desktop-storage">
              <HardDrive size={15} /> This computer
            </span>
            {appearance}
          </div>
        </aside>
        {pane.separator && (
          <div role="region" aria-label="Resize Projects" className="pane-handle">
            {pane.separator}
          </div>
        )}
        {removal && (
          <DeleteDialog
            request={removal}
            memory={memory}
            blocked={
              latest?.state === 'Working' || comparison || settling || chatBusy
                ? 'Finish active work and comparisons before deleting.'
                : locked || document.querySelector('[data-unsaved=true]')
                  ? 'Finish saving or discard your unsaved edits before deleting.'
                  : ''
            }
            close={() => confirmRemoval(undefined)}
            done={deleted}
          />
        )}
        {recent && (
          <Recents
            entries={visits.recent}
            current={visits.current}
            projects={projects}
            close={() => showRecent(false)}
            go={(v) => void travel(v)}
          />
        )}
        {unavailable && (
          <Modal title="Navigation" close={() => explainVisit('')}>
            <p>{unavailable}</p>
          </Modal>
        )}
        {settings && (
          <WorkspaceSettings
            theme={theme}
            project={active}
            initial={settings}
            close={() => changeSettings(undefined)}
            providers={() => {
              changeSettings(undefined)
              setProvidersOpen(true)
            }}
          />
        )}
        <main className="workspace" data-project={active?.id ?? ''} inert={pane.overlay}>
          {active ? (
            <ProjectViews
              key={active.id + '/' + removed}
              snapshot={active}
              session={session}
              activity={activity}
              project={edits ?? active.document}
              revision={active.revision}
              update={update}
              menu={menu}
              blocked={pane.overlay || !!draft || !!files || providersOpen || busy || !!saveError || chatBusy}
              pending={!!edits || busy || settling}
              editQuestion={edit}
              askDiscard={(accept) =>
                request({
                  title: 'Discard inspector edits?',
                  detail: 'Unsaved changes in this editor will be lost. Other drafts will be kept.',
                  action: 'Discard edits',
                  accept,
                })
              }
            />
          ) : (
            <>
              {menu && (
                <header className="appbar conversation-header">
                  {menu}
                  <button
                    className="ws-btn quiet"
                    disabled={locked}
                    {...keyHint('search', 'Find actions')}
                    onClick={findActions}
                  >
                    <Search /> Find actions
                  </button>
                </header>
              )}
              {actions && (
                <Modal title="Find actions" close={() => showActions(undefined)}>
                  <ProjectSearch
                    id=""
                    open={() => {}}
                    actions={actions}
                    unavailable={explainVisit}
                    close={() => showActions(undefined)}
                  />
                </Modal>
              )}
              {busy && !draft ? (
                <div className="startup" role="status">
                  <LoaderCircle className="spin" aria-hidden /> Opening projects…
                </div>
              ) : error && !draft ? (
                <div className="startup">
                  <h1>Could not load projects</h1>
                  <p role="alert">{error}</p>
                  <button className="ws-btn" onClick={load}>
                    Try again
                  </button>
                </div>
              ) : (
                <Conversation
                  session={session}
                  blocked={pane.overlay || locked || !!draft || !!files || providersOpen}
                  create={create}
                />
              )}
            </>
          )}
          {preferenceWarning && (
            <div className="preference-warning">
              <span role="alert">{preferenceWarning}</span>
              <button className="ws-btn" onClick={() => reportPreference('')}>
                Dismiss
              </button>
            </div>
          )}
          <StatusBar
            updateNotice={updates.notice}
            memory={memory}
            active={active?.id}
            projects={projects}
            activity={activity}
            locked={locked}
            saving={!!edits || saving || submitting || chatBusy || settling}
            failed={!!saveError}
            open={returnTo}
            receipt={
              currentReceipt && (
                <button
                  type="button"
                  className="receipt-action"
                  disabled={locked}
                  aria-label={arrived[currentReceipt.arrival.kind] + ' · View details'}
                  title={arrived[currentReceipt.arrival.kind] + ' · View locations'}
                  onClick={() => setReceipt({ ...currentReceipt, open: true })}
                >
                  {currentReceipt.arrival.kind === 'import'
                    ? 'Imported'
                    : currentReceipt.arrival.kind === 'restore'
                      ? 'Restored'
                      : 'Created'}{' '}
                  · View details
                </button>
              )
            }
          />
        </main>
        {currentReceipt?.open && active && (
          <ProjectReceipt
            project={active}
            arrival={currentReceipt.arrival}
            close={() => setReceipt({ ...currentReceipt, open: false })}
          />
        )}
        {comparison && (
          <FreshComparison
            key={comparison.request.input.id}
            draft={comparison}
            project={active}
            session={session}
            paused={!!pausedComparison}
            pause={pauseComparison}
            close={() => {
              pauseComparison(undefined)
              compare(undefined)
            }}
          />
        )}
        {providersOpen && (
          <ProviderSettings
            initial={providerSection}
            project={active}
            running={latest?.state === 'Working'}
            close={() => {
              setProvidersOpen(false)
              setProviderSection(undefined)
            }}
          />
        )}
        {files && <ProjectFiles mode={files} active={active} opened={showTree} close={() => setFiles(undefined)} />}
        {saveError && active && (
          <Modal title="Unsaved project changes">
            <div className="dialog-stack">
              <p role="alert">{saveError}</p>
              <p>
                Your edits are still in memory. Retry after fixing the problem, or copy your draft before reloading.
              </p>
              <details>
                <summary>View unsaved draft</summary>
                <textarea
                  aria-label="Unsaved draft"
                  rows={8}
                  readOnly
                  value={JSON.stringify(edits, null, 2)}
                  onFocus={(e) => e.target.select()}
                />
              </details>
              <div className="ws-actions">
                <button
                  className="ws-btn"
                  disabled={busy}
                  onClick={() =>
                    request({
                      title: 'Reload this project?',
                      detail: 'Reloading from disk will discard the unsaved project changes shown here.',
                      action: 'Discard and reload',
                      accept: async () => {
                        setBusy(true)
                        try {
                          const loaded = await desktop.open(active.id)
                          setEdits(undefined)
                          setSaveError('')
                          showTree(loaded)
                        } catch (e) {
                          setSaveError(String(e))
                        } finally {
                          setBusy(false)
                        }
                      },
                    })
                  }
                >
                  Discard and reload
                </button>
                <button className="ws-btn primary" disabled={busy} onClick={() => setSaveError('')}>
                  Retry save
                </button>
              </div>
            </div>
          </Modal>
        )}
        {draft?.action === 'create' && draft.candidates ? (
          <FileSelection
            rows={draft.candidates}
            forProject
            attach={(picked) =>
              setDraft({
                ...draft,
                sources: [...(draft.sources ?? []), ...projectNotes(picked, draft.sources ?? [])],
                candidates: undefined,
              })
            }
            close={() => setDraft({ ...draft, candidates: undefined })}
          />
        ) : draft?.action === 'create' && draft.assisted ? (
          <AssistedProject
            initial={draft}
            close={dismiss}
            opened={showTree}
            manual={(fields) => setDraft({ action: 'create', ...fields })}
          />
        ) : (
          draft && (
            <Modal title={titles[draft.action]} close={busy ? undefined : close}>
              <form
                className={'file-task edit-' + draft.action}
                onSubmit={(e) => {
                  e.preventDefault()
                  submit()
                }}
              >
                <div className="file-scroll">
                  <fieldset className="dialog-stack" disabled={busy}>
                    {draft.action === 'create' && (
                      <div className="creation-mode" role="group" aria-label="Project setup">
                        <button className="ws-btn" type="button" aria-pressed="true">
                          Manual
                        </button>
                        <button
                          type="button"
                          className="ws-btn"
                          aria-pressed="false"
                          disabled={latest?.state === 'Working'}
                          title={latest?.state === 'Working' ? 'Finish or stop the active run first.' : undefined}
                          onClick={() => {
                            setError('')
                            setDraft({ ...draft, assisted: true })
                          }}
                        >
                          Assisted
                        </button>
                      </div>
                    )}
                    {draft.action === 'create' && (
                      <label className="ws-field">
                        Project name
                        <input
                          data-focus
                          required
                          maxLength={200}
                          value={draft.title}
                          onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                        />
                      </label>
                    )}
                    {draft.action === 'locate' && (
                      <p>
                        Choose the folder that now contains <strong>{draft.location.title}</strong>.
                        <bdi dir="ltr" className="location-path">
                          {draft.location.folder}
                        </bdi>
                      </p>
                    )}
                    {draft.action === 'edit' && draft.reviewed && (
                      <>
                        <div className="ws-field">
                          Latest saved question
                          <div className="ws-quote">
                            <RichText>{draft.project.question}</RichText>
                          </div>
                        </div>
                        <p>Saving will replace this version with the question below.</p>
                      </>
                    )}
                    {draft.action !== 'locate' && (
                      <div className="ws-field">
                        <label htmlFor="root-question">Research question</label>
                        <textarea
                          id="root-question"
                          data-focus
                          required
                          rows={draft.action === 'create' ? 3 : 4}
                          value={draft.question}
                          onChange={(e) => setDraft({ ...draft, question: e.target.value })}
                        />
                      </div>
                    )}
                    {draft.folder !== undefined && (
                      <PathField
                        label="Project folder"
                        value={draft.folder}
                        focus
                        run={run}
                        change={(folder) => {
                          setError('')
                          setDraft({ ...draft, folder })
                        }}
                        busy={busy}
                        pick={desktop.chooseFolder}
                        hint={
                          draft.action !== 'create'
                            ? undefined
                            : draft.sources?.length
                              ? 'Choose a separate existing folder outside the source folder.'
                              : 'Choose an existing folder for this project.'
                        }
                      />
                    )}
                    {draft.action === 'create' && (
                      <ProjectSources
                        sources={draft.sources ?? []}
                        disabled={busy}
                        change={(sources) => {
                          setError('')
                          setDraft({ ...draft, sources })
                        }}
                        pick={(paths) =>
                          run(async () => {
                            const candidates = await inspectFolder(paths)
                            if (candidates) setDraft({ ...draft, candidates })
                          })
                        }
                      />
                    )}
                  </fieldset>
                </div>
                <div className="file-footer">
                  {error && (
                    <p role="alert" tabIndex={0}>
                      {error}
                    </p>
                  )}
                  <fieldset disabled={busy}>
                    {draft.action === 'edit' && error && draft.folder === undefined && (
                      <div className="desktop-recovery">
                        <button className="ws-btn" type="button" onClick={review}>
                          Review latest
                        </button>
                        <button
                          className="ws-btn"
                          type="button"
                          onClick={() => setDraft({ ...draft, folder: draft.project.folder })}
                        >
                          Locate project
                        </button>
                      </div>
                    )}
                    <div className="ws-actions">
                      {draft.action === 'edit' && draft.folder !== undefined ? (
                        <button
                          type="button"
                          className="ws-btn"
                          onClick={() => {
                            setError('')
                            setDraft({ ...draft, folder: undefined })
                          }}
                        >
                          Back to question
                        </button>
                      ) : (
                        <button type="button" className="ws-btn" onClick={close}>
                          Cancel
                        </button>
                      )}
                      <button
                        className="ws-btn primary"
                        disabled={
                          (draft.action === 'edit' && draft.folder === undefined && !dirty) ||
                          (draft.action === 'create' &&
                            (!draft.title.trim() ||
                              !draft.question.trim() ||
                              !draft.folder.trim() ||
                              draft.sources?.some((s) => !s.title.trim())))
                        }
                      >
                        {submitting && <LoaderCircle aria-hidden className="spin" />}
                        {draft.action === 'edit' && draft.folder !== undefined
                          ? 'Use folder'
                          : submissions[draft.action]}
                      </button>
                    </div>
                  </fieldset>
                </div>
              </form>
            </Modal>
          )
        )}
        {help && (
          <Modal title="Keyboard shortcuts" close={() => showHelp(false)}>
            <dl className="shortcuts">
              {[
                ...commandIds.filter((id) => shortcut(id)).map((id) => [labelOf(id), shortcut(id)]),
                ['Switch views outside editors', '1 – 4'],
                ['Move in tree or graph', '← ↑ ↓ →'],
                ['Open selected item', 'Enter'],
                ['Context menu', 'Shift+F10'],
                [
                  'Send question',
                  enter === 'modifier'
                    ? modifier + 'Enter'
                    : enter === 'multiline'
                      ? 'Enter · multiline ' + modifier + 'Enter'
                      : 'Enter',
                ],
                ['New line in question', 'Shift+Enter'],
                ['Close the top panel or stop a live conversation', 'Esc'],
              ].map(([label, keys]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>
                    <kbd>{keys}</kbd>
                  </dd>
                </div>
              ))}
            </dl>
          </Modal>
        )}
        {updates.dialog}
        {confirmation}
      </div>
    </PresentationHost>
  )
}
