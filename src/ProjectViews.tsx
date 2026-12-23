import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { CircleDashed, Layers, ListChecks, Pencil, Search } from 'lucide-react'
import { readLine } from './conversation/readingPosition'
import { Conversation } from './conversation/Conversation'
import { initialView, useRememberView } from './desktop/layout'
import { Topics } from './conversation/Topics'
import { discussionHits, Timeline } from './conversation/Resume'
import type { Jump, Session } from './conversation/types'
import { RichText } from './RichText'
import { sourceText } from './sourceRange'
import { readPassage } from './conversation/quote'
import { draftQuote } from './passageReview'
import type { Project as Snapshot } from './platform/desktop'
import { Tree } from './Tree'
import { ViewTabs } from './ViewTabs'
import { Inspector } from './Inspector'
import { Knowledge } from './Knowledge'
import { References } from './ReferenceLibrary'
import { Add, Links, Modal } from './Dialogs'
import { ProjectSearch } from './ProjectSearch'
import { WorkReview } from './WorkReview'
import { HistoryButton, type Activity } from './Simulation'
import { RunHistory } from './RunHistory'
import { Objection } from './DecisionPanel'
import { ReviewInbox, type Reminder, type InboxMemory } from './ReviewInbox'
import { progress } from './decisions'
import { Impact, useImpact, type ReviewStop } from './ImpactPanel'
import { AssessmentEditor } from './Assessment'
import { ResultEvidence } from './ResultEvidence'
import { marked, root } from './workspace'
import { HandoffPanel } from './HandoffPanel'
import { Manuscript } from './Manuscript'
import { SecondOpinion } from './SecondOpinion'
import { CompareAnswers } from './conversation/CompareAnswers'
import { ReviewChecklists } from './desktop/ReviewChecklists'
import type { Kind as ReviewKind } from './desktop/reviewSteps'
import { desktop, type Simulation, type WorkScope } from './platform/desktop'
import type { Project, Update } from './model'
import {
  modalOpen,
  keyHint,
  sectionMenu,
  useCommands,
  views,
  commandChoices,
  type ActionChoice,
} from './desktop/menus'

const titles = {
  section: 'New section',
  knowledge: 'New knowledge item',
  reference: 'Add reference',
  link: 'Link items',
  search: 'Find in project',
}
type Dialog =
  | { mode: keyof typeof titles; id?: string; actions?: ActionChoice[] }
  | { mode: 'work'; scope: WorkScope }
  | { mode: 'compare' }
  | { mode: 'checklists' }
  | { mode: 'runs'; runId?: string; taskId?: string; usage?: boolean }
type Props = {
  session: Session
  snapshot: Snapshot
  activity: Activity
  project: Project
  revision: number
  update: Update
  editQuestion: () => void
  askDiscard: (proceed: () => void) => void
  blocked: boolean
  pending: boolean
  menu: ReactNode
}

export function ProjectViews({
  session,
  snapshot,
  activity,
  project,
  revision,
  update,
  editQuestion,
  askDiscard,
  blocked,
  pending,
  menu,
}: Props) {
  const impact = useImpact(project)
  const top = root(project)
  // The local conversation title can contain private text. Keep the saved
  // document and exports neutral until the researcher renames the project.
  const projectLabel = project.title === snapshot.document.title ? snapshot.title : project.title
  const tree = useMemo(() => projectLabel === top.title ? project : {
    items: project.items.map((item) => item === top ? { ...top, title: projectLabel } : item),
  }, [project, top, projectLabel])
  const count = marked(project).length
  const latest = activity.latest?.projectId === project.id ? activity.latest : undefined
  const alert =
    latest &&
    (activity.error ? 'Retry save' : ['Failed', 'Needs review'].includes(latest.state) ? latest.state : undefined)
  const [inbox, showInbox] = useState(false)
  const inboxMemory = useRef<InboxMemory>({})
  useEffect(() => {
    if (!inbox) inboxMemory.current = {}
  }, [inbox])
  const [checklistReturn, returnToList] = useState<ReviewKind>()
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
  const [initial] = useState(() => initialView(snapshot))
  const [tab, view] = useState(initial.tab)
  const [jump, requestTurn] = useState<Jump>()
  const returnFromItem = useRef<Jump | undefined>(undefined)
  type Position = Jump & { tab: number; thread: string }
  const searchOrigin = useRef<Position | undefined>(undefined)
  const [returnTo, rememberView] = useState<Position>()
  function searchTurn(turnId: string, quote: string) {
    rememberView(searchOrigin.current)
    go(turnId, quote)
  }
  function back() {
    if (!returnTo) return
    session.visits.returned(project.id)
    session.memory.selected.set(project.id, returnTo.thread)
    if (returnTo.tab === 3) requestTurn(returnTo)
    view(returnTo.tab)
    rememberView(undefined)
  }
  function go(turnId: string, quote = '', anchor?: Jump['anchor'], question = false, runId?: string) {
    const target = snapshot.journal.turns.find((t) => t.id === turnId)
    if (!target) return
    session.memory.selected.set(project.id, target.threadId)
    returnFromItem.current = undefined
    visit([])
    close()
    showInbox(false)
    requestTurn({ turnId, quote, anchor, question, runId })
    view(3)
  }
  const [section, selectSection] = useState((initial.tab === 0 && initial.target) || top.id)
  const [graph, selectGraph] = useState((initial.tab === 1 && initial.target) || '')
  const [reference, selectReference] = useState((initial.tab === 2 && initial.target) || '')
  const here = session.visits.current
  const lastThread =
    here?.project === project.id && here.view === 3 ? here.thread : session.memory.selected.get(project.id)
  const positionError = useRememberView(project.id, tab, [section, graph, reference, lastThread][tab] || undefined)
  const [trail, visit] = useState<string[]>([])
  const reviewTrail = useRef(new Map<number, ReviewStop>())
  const reviewPosition = {
    returning: reviewTrail.current.get(trail.length),
    rememberStop: (stop: ReviewStop) => reviewTrail.current.set(trail.length, stop),
  }
  const [dialog, setDialog] = useState<Dialog>()
  const item = project.items.find((i) => i.id === trail.at(-1))
  useEffect(() => {
    if (checklistReturn && !item && !inbox && !dialog && !pending && !blocked) {
      returnToList(undefined)
      setDialog({ mode: 'checklists' })
    }
  }, [checklistReturn, item, inbox, dialog, pending, blocked])
  useEffect(() => {
    if (session.resume || (tab === 3 && !item)) return
    const thread = tab === 3 ? session.memory.selected.get(project.id) : undefined
    session.visits.visit({
      project: project.id,
      view: tab,
      item: item?.id,
      thread,
      label: item?.title ?? views[tab],
    })
  }, [project.id, tab, item?.id, session.resume])
  const sections = project.items.filter((i) => i.kind === 'Section')
  const close = () => setDialog(undefined)
  function review(scope: WorkScope) {
    setDialog({ mode: 'work', scope })
  }
  const runReturn = useRef<{ id: string; task?: string } | undefined>(undefined)
  function runs(runId?: string, taskId?: string) {
    const returning = !runId ? runReturn.current : undefined
    runReturn.current = undefined
    setDialog({ mode: 'runs', runId: runId ?? returning?.id, taskId: taskId ?? returning?.task })
  }
  useEffect(() => {
    const target = session.resume
    if (!target || target.project !== project.id) return
    if ('run' in target) {
      runs(target.run)
      session.arrived()
    } else if ('visit' in target) {
      const v = target.visit
      view(v.view)
      visit(v.item ? [v.item] : [])
      rememberView(undefined)
      returnFromItem.current = undefined
      if (v.view === 3 && !v.item)
        requestTurn({
          ...v.jump,
          thread: v.thread ?? '',
          turnId: v.jump?.turnId ?? '',
          quote: v.jump?.quote ?? '',
        })
      session.arrived()
    } else view(3)
  }, [project.id, session.resume])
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
    reviewTrail.current.delete(trail.length)
    if (item && session.visits.current?.item === item.id) session.visits.returned(project.id)
    const previous = project.items.find((i) => i.id === trail.at(-2))
    if (previous?.kind === 'Section' && tab === 0) selectSection(previous.id)
    visit((path) => path.slice(0, -1))
    if (trail.length === 1 && returnFromItem.current) {
      requestTurn(returnFromItem.current)
      returnFromItem.current = undefined
    }
  }
  function openFromConversation(id: string, origin?: Jump) {
    const list = document.querySelector<HTMLElement>('.discussion-log')
    returnFromItem.current = origin && {
      ...origin,
      offset: origin.offset ?? list?.scrollTop,
      line: origin.line ?? (list ? readLine(list) : undefined),
    }
    if (returnFromItem.current) session.visits.capture(returnFromItem.current)
    openMatch(id)
  }
  function search() {
    if (pending) return
    // Capture focus and the range before the modal takes both of them.
    const selection = window.getSelection()
    const selected = selection?.anchorNode?.parentElement?.closest<HTMLElement>('.turn')
    const turn = selected ?? document.querySelector<HTMLElement>('.turn:focus-within')
    const answer = selection?.anchorNode?.parentElement?.closest<HTMLElement>('.answer')
    const passage = answer && readPassage(answer, sourceText(answer), answer.dataset.run || null)
    const log = document.querySelector<HTMLElement>('.discussion-log')
    searchOrigin.current = {
      tab,
      thread: session.memory.selected.get(project.id) ?? snapshot.journal.turns.at(-1)?.threadId ?? '',
      turnId: turn?.dataset.turn ?? '',
      quote: passage?.quote ?? '',
      anchor: passage?.anchor,
      offset: log?.scrollTop,
      line: log ? readLine(log) : undefined,
    }
    if (tab === 3 && searchOrigin.current.turnId) session.visits.capture(searchOrigin.current)
    setDialog({ mode: 'search', actions: commandChoices() })
  }
  function add(id: string) {
    setDialog({ mode: 'section', id })
  }
  useEffect(() => {
    if (item || dialog || blocked || inbox) return
    const frame = requestAnimationFrame(() => {
      if (modalOpen() || (document.activeElement !== document.body && !document.activeElement?.closest('.views')))
        return
      document.querySelector<HTMLElement>('.tree-map, .kg-viewport')?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [tab, !!item, !!dialog, blocked, inbox])
  const canNavigate = !blocked && !pending && !item && !dialog && !inbox
  useCommands({
    search: { run: canNavigate ? search : undefined },
    addSection: { run: canNavigate && tab === 0 ? () => add(section) : undefined, target: section },
    review: {
      run: canNavigate ? () => showInbox(true) : undefined,
      target: project.id,
      title: project.title,
    },
    runs: { run: canNavigate ? () => runs() : undefined, target: project.id, title: project.title },
    usage: {
      run: canNavigate ? () => setDialog({ mode: 'runs', usage: true }) : undefined,
      target: project.id,
      title: project.title,
    },
    compareAnswers: {
      run: canNavigate ? () => setDialog({ mode: 'compare' }) : undefined,
      target: project.id,
      title: project.title,
    },
    checklists: {
      run: canNavigate ? () => setDialog({ mode: 'checklists' }) : undefined,
      target: project.id,
      title: project.title,
    },
    ...Object.fromEntries(
      views.map((name, i) => [
        name,
        {
          run: canNavigate ? () => view(i) : undefined,
          checked: tab === i,
        },
      ]),
    ),
  })
  useEffect(() => {
    if (blocked || item || dialog || inbox) return
    function keys(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        e.isComposing ||
        e.keyCode === 229 ||
        modalOpen() ||
        !canNavigate
      )
        return
      if ((e.target as HTMLElement)?.closest('input,textarea,select,[contenteditable=true]')) return
      if (e.key === '/') {
        e.preventDefault()
        search()
      }
      if (['1', '2', '3', '4'].includes(e.key)) view(Number(e.key) - 1)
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
        <ViewTabs titles={views} current={tab} disabled={!canNavigate} switchTo={view} />
        {menu && (
          <button
            className="ws-icon"
            aria-label="Find in project"
            {...keyHint('search')}
            disabled={!canNavigate}
            onClick={search}
          >
            <Search />
          </button>
        )}
        <span className="review-link" data-pending={!!outstanding || !!problem}>
          <button
            className="ws-btn quiet compact"
            title={problem || 'Review inbox'}
            aria-label="Review inbox"
            aria-description={problem || outstanding + ' outstanding'}
            onClick={() => showInbox(true)}
          >
            <CircleDashed aria-hidden /> Review
          </button>
          <span aria-hidden>{problem ? '?' : outstanding}</span>
        </span>
        <HistoryButton latest={latest} alert={alert} open={() => runs()} />
        <button
          className="ws-btn quiet compact batch"
          title="Review batch"
          aria-label={`Review batch · ${count}`}
          onClick={() => review({ kind: 'batch' })}
        >
          <ListChecks /> <span>Review batch</span> <b>{count}</b>
        </button>
      </header>
      <div className="view-frame" key={tab} inert={!!item}>
        {positionError && <small role="alert">{positionError}</small>}
        {tab === 3 ? (
          <Conversation
            project={snapshot}
            session={session}
            history={history}
            blocked={blocked || pending || !!item || !!dialog || inbox}
            navigation={{
              jump,
              go,
              back: returnTo ? back : undefined,
              arrived: () => requestTurn(undefined),
              section,
              open: openFromConversation,
              review,
              runs,
              concerns: impact.list,
              fileChecks: impact.files,
              inbox: (key) => {
                remember(key)
                showInbox(true)
              },
            }}
          />
        ) : tab === 0 ? (
          <>
            <div className="tree-topline">
              <div>
                <div className="overline">
                  <Layers size={13} /> {sections.length} {sections.length === 1 ? 'section' : 'sections'}
                  <span>·</span>
                  {sections.filter((i) => i.status === 'Complete').length} complete
                </div>
                <h1 title={top.objective}>
                  <RichText compact>{top.objective || top.title}</RichText>
                </h1>
              </div>
              <button className="ws-btn" disabled={pending} onClick={editQuestion}>
                <Pencil /> Edit question
              </button>
            </div>
            <Topics project={snapshot} session={session} blocked={blocked || pending} open={openMatch} go={go} />
            <Tree
              project={tree}
              selected={section}
              onSelect={selectSection}
              onOpen={open}
              onAdd={add}
              onSectionMenu={(e, id) => {
                if (!canNavigate) return
                sectionMenu(
                  e,
                  () => {
                    selectSection(id)
                    open(id)
                  },
                  () => add(id),
                )
              }}
              blocked={blocked || !!item || !!dialog}
            />
          </>
        ) : tab === 1 ? (
          <Knowledge {...common} />
        ) : (
          <References {...common} inspecting={!!item} />
        )}
      </div>
      {inbox && !dialog && !item && (
        <ReviewInbox
          projectLabel={projectLabel}
          {...reviewPosition}
          memory={inboxMemory.current}
          start={checklistReturn}
          checklists={() => {
            remember('')
            reviewTrail.current.delete(0)
            showInbox(false)
            returnToList(undefined)
            setDialog({ mode: 'checklists' })
          }}
          project={project}
          revision={revision}
          open={openMatch}
          close={() => {
            showInbox(false)
            remember('')
            reviewTrail.current.delete(0)
          }}
          runs={runs}
          refresh={impact.refresh}
          fileCoverage={impact.coverage}
          pending={pending || impact.checking}
          update={update}
          list={impact.list}
          reminders={reminders}
          focus={focus}
          remember={remember}
          problem={problem || impact.error || ''}
        />
      )}
      {item && (
        <Inspector
          projectLabel={projectLabel}
          key={item.id}
          project={project}
          item={item}
          update={update}
          requireRootQuestion
          pending={pending}
          askDiscard={askDiscard}
          onRuns={runs}
          sourceEvidence={(follow) => (
            <>
              {item.kind === 'Section' && item.summary.trim() && (
                <Manuscript key={revision} item={item} projectId={project.id} revision={revision} pending={pending} />
              )}
              {item.passages?.length || item.kind === 'Result' ? (
                <Timeline item={item} project={snapshot} go={go} />
              ) : null}
              {item.passages?.filter((p) => draftQuote(item, p)).map((p) => (
                <div key={p.id} className="kept">
                  <div>
                    <RichText>{draftQuote(item, p)}</RichText>
                  </div>
                  {snapshot.journal.turns.some((t) => t.id === p.turnId) ? (
                    <button
                      className="ws-btn"
                      onClick={() =>
                        go(
                          p.turnId,
                          p.quote,
                          session.memory.keptOrigins.get(project.id + '/' + p.id),
                          false,
                          p.runId,
                        )
                      }
                    >
                      Original answer
                    </button>
                  ) : (
                    <small>Private conversation history unavailable in this project.</small>
                  )}
                </div>
              ))}
              <Impact
                {...reviewPosition}
                project={project}
                item={item}
                list={impact.list}
                update={update}
                pending={pending || impact.checking}
                open={follow}
              />
              {['Result', 'Section'].includes(item.kind) && (
                <AssessmentEditor item={item} project={project} update={update} pending={pending} open={follow} />
              )}
              {item.kind === 'Result' && <Objection item={item} update={update} pending={pending} />}
              {item.kind === 'Result' && (
                <HandoffPanel
                  key={revision}
                  item={item}
                  project={project}
                  list={impact.list}
                  revision={revision}
                  pending={pending || impact.checking}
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
                  revision={revision}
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
          onDelete={item.id === top.id ? undefined : () => session.remove({ kind: 'item', id: item.id })}
          onAddChild={() => add(item.id)}
          onLink={() => setDialog({ mode: 'link', id: item.id })}
        />
      )}
      {dialog?.mode === 'checklists' ? (
        <ReviewChecklists
          project={project}
          concerns={impact.list}
          files={impact.files}
          runs={history}
          revision={revision}
          close={close}
          pending={pending || impact.checking}
          open={(kind, target) => {
            returnToList(kind)
            if (kind === 'inspect') openMatch(target.action)
            else if (kind === 'challenge' && target.task)
              review({ kind: 'delegate', runId: target.action, taskId: target.task })
            else {
              remember(kind === 'compare' ? target.action : '')
              close()
              showInbox(true)
            }
          }}
        />
      ) : dialog?.mode === 'compare' ? (
        <CompareAnswers project={snapshot} runs={history} open={runs} go={go} close={close} />
      ) : dialog?.mode === 'runs' ? (
        <RunHistory
          compare={() => setDialog({ mode: 'compare' })}
          key={project.id}
          usage={dialog.usage}
          pasted={snapshot.journal.turns.filter((t) => t.externalAnswer != null).length}
          go={(id, run) => go(id, '', undefined, false, run)}
          project={project}
          activity={activity}
          runId={dialog.runId}
          taskId={dialog.taskId}
          pending={pending}
          review={review}
          open={(id, from, document) => {
            runReturn.current = from
            openMatch(id, document)
          }}
          close={close}
        />
      ) : dialog?.mode === 'work' ? (
        <WorkReview
          display={session.display}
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
              <ProjectSearch
                actions={dialog.actions}
                unavailable={session.navigationProblem}
                current={[section, graph, reference, searchOrigin.current?.turnId || here?.jump?.turnId][tab]}
                available={(id, turn) =>
                  turn ? snapshot.journal.turns.some((t) => t.id === id) : project.items.some((i) => i.id === id)
                }
                close={close}
                id={project.id}
                open={openMatch}
                discussions={(query) => discussionHits(snapshot, history, query)}
                go={searchTurn}
              />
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
