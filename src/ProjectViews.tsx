import { useEffect, useState, type ReactNode } from 'react'
import { BookOpen, GitFork, Layers, ListChecks, Network, Pencil, Plus, Search } from 'lucide-react'
import { Tree } from './Tree'
import { Inspector } from './Inspector'
import { Knowledge, References } from './Knowledge'
import { Add, Links, Modal } from './Dialogs'
import { ProjectSearch } from './ProjectSearch'
import { WorkReview } from './WorkReview'
import { HistoryButton, RunHistory, type Activity } from './Simulation'
import { Objection } from './DecisionPanel'
import { ReviewInbox, type Reminder } from './ReviewInbox'
import { progress } from './decisions'
import { Impact, useImpact } from './ImpactPanel'
import { AssessmentEditor } from './Assessment'
import { ResultEvidence } from './ResultEvidence'
import { marked, root } from './workspace'
import { HandoffPanel } from './HandoffPanel'
import { SecondOpinion } from './SecondOpinion'
import { desktop, type Simulation, type WorkScope } from './platform/desktop'
import type { Project, Update } from './model'

const views = ['Project tree', 'Knowledge graph', 'References']
const titles = {
  section: 'New section',
  knowledge: 'New knowledge item',
  reference: 'Add reference',
  link: 'Link items',
  search: 'Find in project',
}
type Dialog =
  | { mode: keyof typeof titles; id?: string }
  | { mode: 'work'; scope: WorkScope }
  | { mode: 'runs'; runId?: string; taskId?: string }
type Props = {
  activity: Activity
  project: Project
  revision: number
  update: Update
  editQuestion: () => void
  blocked: boolean
  pending: boolean
  menu: ReactNode
  status: ReactNode
}

export function ProjectViews({
  activity,
  project,
  revision,
  update,
  editQuestion,
  blocked,
  pending,
  menu,
  status,
}: Props) {
  const impact = useImpact(project)
  const top = root(project)
  const count = marked(project).length
  const latest = activity.latest?.projectId === project.id ? activity.latest : undefined
  const alert =
    latest &&
    (activity.error
      ? 'Retry save'
      : ['Failed', 'Needs review'].includes(latest.state)
        ? latest.state
        : undefined)
  const [inbox, showInbox] = useState(false)
  const [focus, remember] = useState('')
  const [reports, report] = useState<Reminder[]>([])
  const [problem, warn] = useState('')
  const reminders = reports.filter((r) => !top.dismissedAnswers?.includes(r.digest))
  const outstanding = impact.list.filter((c) => !progress(project, c).resolved).length + reminders.length
  useEffect(() => {
    let active = true
    if (!pending)
      desktop.reminders(project.id).then(
        (result) => {
          if (active) {
            report(result)
            warn('')
          }
        },
        (e) => {
          if (active) warn(String(e))
        },
      )
    return () => {
      active = false
    }
  }, [project.id, revision, latest, pending])
  const [history, loadHistory] = useState<Simulation[]>([])
  useEffect(() => {
    let live = true
    if (latest?.state === 'Working') return
    desktop.history(project.id).then(
      (result) => {
        if (live) loadHistory(result)
      },
      () => {
        if (live) loadHistory([])
      },
    )
    return () => {
      live = false
    }
  }, [project.id, latest, revision])
  const [tab, view] = useState(0)
  const [section, selectSection] = useState(top.id)
  const [graph, selectGraph] = useState('')
  const [reference, selectReference] = useState('')
  const [trail, visit] = useState<string[]>([])
  const [dialog, setDialog] = useState<Dialog>()
  const item = project.items.find((i) => i.id === trail.at(-1))
  const sections = project.items.filter((i) => i.kind === 'Section')
  const close = () => setDialog(undefined)
  function review(scope: WorkScope) {
    setDialog({ mode: 'work', scope })
  }
  function runs(runId?: string, taskId?: string) {
    setDialog({ mode: 'runs', runId, taskId })
  }
  function open(id: string) {
    visit((previous) => [...previous, id])
    close()
  }
  function openMatch(id: string, snapshot = project) {
    const match = snapshot.items.find((i) => i.id === id)
    if (!match) return
    // Keep the initiating view in place. Escape returns to that view and
    // the corresponding tab remembers the matched record.
    if (match.kind === 'Section') selectSection(id)
    else if (match.kind === 'Reference') selectReference(id)
    else selectGraph(id)
    open(id)
  }
  function dismiss() {
    const previous = project.items.find((i) => i.id === trail.at(-2))
    if (previous?.kind === 'Section' && tab === 0) selectSection(previous.id)
    visit((path) => path.slice(0, -1))
  }
  function search() {
    if (!pending) setDialog({ mode: 'search' })
  }
  function add(id: string) {
    setDialog({ mode: 'section', id })
  }
  useEffect(() => {
    if (item || dialog || blocked || inbox) return
    const frame = requestAnimationFrame(() =>
      document.querySelector<HTMLElement>('.tree-map, .kg-viewport')?.focus({ preventScroll: true }),
    )
    return () => cancelAnimationFrame(frame)
  }, [tab, !!item, !!dialog, blocked, inbox])
  useEffect(() => {
    if (blocked || item || dialog || inbox) return
    function keys(e: KeyboardEvent) {
      if (e.ctrlKey || e.metaKey) {
        if (e.key.toLowerCase() === 'k') {
          e.preventDefault()
          search()
        }
        return
      }
      if ((e.target as HTMLElement)?.closest('input,textarea,select,[contenteditable=true]')) return
      if (e.key === '/') {
        e.preventDefault()
        search()
      }
      if (['1', '2', '3'].includes(e.key)) view(Number(e.key) - 1)
      if (e.key === 'n' && tab === 0) add(section)
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  })
  const common = {
    project,
    update,
    onOpen: open,
    selected: tab === 1 ? graph : reference,
    onSelect: tab === 1 ? selectGraph : selectReference,
    onAdd: () => setDialog({ mode: tab === 1 ? 'knowledge' : 'reference' }),
    onLink: (id?: string) => setDialog({ mode: 'link', id }),
  }
  return (
    <>
      <header className="appbar" inert={!!item}>
        {menu}
        <div className="project-title">
          <span>{project.title}</span>
        </div>
        <nav className="views" aria-label="Views">
          {[GitFork, Network, BookOpen].map((Icon, i) => (
            <button
              key={i}
              title={views[i] + ' (' + (i + 1) + ')'}
              aria-label={views[i]}
              aria-current={tab === i ? 'page' : undefined}
              onClick={() => view(i)}
            >
              <Icon size={15} />
              <span>{views[i]}</span>
            </button>
          ))}
        </nav>
        <button
          className="ws-icon"
          aria-label="Find in project"
          title="Find in project (Ctrl+K)"
          disabled={pending}
          onClick={search}
        >
          <Search />
        </button>
        {status}
        <button
          className="ws-btn"
          title={problem || 'Review inbox'}
          aria-label="Review inbox"
          onClick={() => showInbox(true)}
        >
          Review · {problem ? '?' : outstanding}
        </button>
        <HistoryButton latest={latest} alert={alert} open={() => runs()} />
        <button
          className="ws-btn batch"
          aria-label={`Review batch · ${count}`}
          onClick={() => review({ kind: 'batch' })}
        >
          <ListChecks /> <span>Review batch</span> <b>{count}</b>
        </button>
      </header>
      <div className="view-frame" key={tab} inert={!!item}>
        {tab === 0 ? (
          <>
            <div className="tree-topline">
              <div>
                <div className="overline">
                  <Layers size={13} /> {sections.length} {sections.length === 1 ? 'section' : 'sections'}
                  <span>·</span>
                  {sections.filter((i) => i.status === 'Complete').length} complete
                </div>
                <h1 title={top.objective}>{top.objective || top.title}</h1>
              </div>
              <button className="ws-btn" disabled={pending} onClick={editQuestion}>
                <Pencil /> Edit question
              </button>
              <button className="ws-btn" onClick={() => add(section)}>
                <Plus /> Add section
              </button>
            </div>
            <Tree
              project={project}
              selected={section}
              onSelect={selectSection}
              onOpen={open}
              onAdd={add}
              blocked={blocked || !!item || !!dialog}
            />
          </>
        ) : tab === 1 ? (
          <Knowledge {...common} />
        ) : (
          <References {...common} />
        )}
      </div>
      {inbox && !dialog && !item && (
        <ReviewInbox
          project={project}
          open={openMatch}
          close={() => {
            showInbox(false)
            remember('')
          }}
          runs={runs}
          refresh={impact.refresh}
          pending={pending}
          update={update}
          list={impact.list}
          reminders={reminders}
          focus={focus}
          remember={remember}
          problem={problem}
        />
      )}
      {item && (
        <Inspector
          key={item.id}
          project={project}
          item={item}
          update={update}
          requireRootQuestion
          onRuns={runs}
          sourceEvidence={(follow) => (
            <>
              <Impact
                project={project}
                item={item}
                list={impact.list}
                update={update}
                pending={pending}
                open={follow}
              />
              {['Result', 'Section'].includes(item.kind) && (
                <AssessmentEditor
                  item={item}
                  project={project}
                  update={update}
                  pending={pending}
                  open={follow}
                />
              )}
              {item.kind === 'Result' && <Objection item={item} update={update} pending={pending} />}
              {item.kind === 'Result' && (
                <HandoffPanel
                  key={revision}
                  item={item}
                  project={project}
                  list={impact.list}
                  revision={revision}
                  pending={pending}
                />
              )}
              {item.kind === 'Result' && (
                <SecondOpinion
                  history={history}
                  item={item}
                  pending={pending}
                  update={update}
                  runs={runs}
                  review={review}
                />
              )}
              {item.kind === 'Result' && item.origin && (
                <ResultEvidence
                  key={revision}
                  projectId={project.id}
                  runId={item.origin.runId}
                  taskId={item.origin.taskId}
                  findingId={item.id}
                  open={follow}
                />
              )}
            </>
          )}
          runStatus={alert || (latest?.state === 'Working' ? 'Running…' : undefined)}
          onContext={(taskId) => review({ kind: 'context', itemId: item.id, taskId })}
          onRework={() => review({ kind: 'rework', itemId: item.id })}
          onOpen={open}
          onClose={dismiss}
          onAddChild={() => add(item.id)}
          onLink={() => setDialog({ mode: 'link', id: item.id })}
        />
      )}
      {dialog?.mode === 'runs' ? (
        <RunHistory
          project={project}
          activity={activity}
          runId={dialog.runId}
          taskId={dialog.taskId}
          pending={pending}
          review={review}
          open={openMatch}
          close={close}
        />
      ) : dialog?.mode === 'work' ? (
        <WorkReview
          running={activity.latest?.state === 'Working'}
          started={(run) => {
            activity.started(run)
            if (dialog.scope.kind !== 'rework') runs(run.id)
            else close()
          }}
          project={project}
          revision={revision}
          scope={dialog.scope}
          pending={pending}
          update={update}
          close={close}
        />
      ) : (
        dialog && (
          <Modal key={dialog.mode} title={titles[dialog.mode]} close={close}>
            {dialog.mode === 'search' ? (
              <ProjectSearch id={project.id} open={openMatch} />
            ) : dialog.mode === 'link' ? (
              <Links p={project} initial={dialog.id} update={update} close={close} />
            ) : (
              <Add
                mode={dialog.mode}
                initial={dialog.id}
                p={project}
                update={update}
                added={(id) => {
                  if (dialog.mode === 'section') selectSection(id)
                  else (tab === 1 ? selectGraph : selectReference)(id)
                  open(id)
                }}
              />
            )}
          </Modal>
        )
      )}
    </>
  )
}
