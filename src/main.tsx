import { RichText } from './RichText'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  Check,
  CircleAlert,
  Clock3,
  Download,
  FolderClosed,
  FolderOpen,
  Keyboard,
  Layers,
  LoaderCircle,
  Menu,
  Moon,
  PanelLeft,
  Play,
  Plus,
  Search,
  Sun,
} from 'lucide-react'
import { type Project, type Update } from './model'
import { amend, applyRun, marked, root } from './workspace'
import { logo } from './brand'
import { client, WorkspaceConflict, type Run } from './platform'
import { example } from './example'
import { Notification, SaveProblem } from './BrowserStatus'
import './browser.css'
import { Tree } from './Tree'
import { ViewTabs } from './ViewTabs'
import { Inspector } from './Inspector'
import { Knowledge } from './Knowledge'
import { References } from './ReferenceLibrary'
import { Add, Links, Modal, SearchItems, wrapDialogTab } from './Dialogs'
import { AgentForm, Context, RunStatus } from './AgentForms'
import { preference, browserTheme, applyAppearance } from './preferences'

const smallWindow = matchMedia('(max-width: 860px)')
const views = ['Project tree', 'Knowledge graph', 'References']
const titles = {
  project: 'New project',
  section: 'New section',
  knowledge: 'New knowledge item',
  reference: 'Add reference',
  link: 'Link items',
  batch: 'Review next batch',
  rework: 'Rework from comments',
  context: 'Section context',
  search: 'Find in project',
  run: 'Agent activity',
  help: 'Keyboard shortcuts',
  reload: 'Reload the saved workspace?',
}
type Dialog = { name: keyof typeof titles; id?: string; taskId?: string; editing?: boolean }
function App({ initial }: { initial: Project[] }) {
  const [projects, setProjects] = useState(initial)
  const latest = useRef(initial)
  const [pid, setPid] = useState(() => preference('last-project') || initial[0].id)
  const p = projects.find((a) => a.id === pid) || projects[0]
  const [tab, view] = useState(0)
  const [selected, select] = useState(root(p).id)
  const [other, selectOther] = useState('')
  const [inspect, show] = useState('')
  const [trail, remember] = useState<string[]>([])
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [compact, changeSize] = useState(smallWindow.matches)
  const [pinned, pin] = useState(true)
  const [drawer, slide] = useState(false)
  const sidebar = compact ? drawer : pinned
  const side = useRef<HTMLDivElement>(null)
  const opener = useRef<HTMLButtonElement>(null)
  const expand = compact ? slide : pin
  const [theme, paint] = useState(browserTheme)
  const [run, setRun] = useState<Run | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [conflict, setConflict] = useState(false)
  const [reading, load] = useState(false)
  const [readError, failedRead] = useState('')
  const reloading = useRef(false)
  const [launching, launch] = useState(false)
  const [connection, offline] = useState('')
  const [requestNumber, reconnect] = useState(0)
  const [banner, notify] = useState('')
  const clearNotice = useCallback(() => notify(''), [])
  const notification = (inline = false) =>
    banner && <Notification message={banner} inline={inline} dismiss={clearNotice} />
  const item = p.items.find((n) => n.id === inspect)
  const displayed = dialog?.id ? p.items.find((i) => i.id === dialog.id) : item
  const working = run?.state === 'working'
  const batch = marked(p)
  const rootItem = root(p)
  function focusMap(force = true) {
    requestAnimationFrame(() => {
      if (!force && document.activeElement !== document.body) return
      if (document.querySelector('[role=dialog],dialog[open]')) return
      const target =
        document.querySelector<HTMLElement>('.tree-map, .kg-viewport') ??
        document.querySelector<HTMLElement>('.kg-library .kg-search input')
      target?.focus({ preventScroll: true })
    })
  }
  useEffect(() => {
    if (!item && !dialog && document.activeElement === document.body) focusMap(false)
  }, [tab, p.id, !!item, !!dialog])
  useLayoutEffect(() => {
    function resize() {
      changeSize(smallWindow.matches)
      slide(false)
      if (smallWindow.matches && side.current?.contains(document.activeElement))
        requestAnimationFrame(() => opener.current?.focus())
    }
    smallWindow.addEventListener('change', resize)
    return () => smallWindow.removeEventListener('change', resize)
  }, [])
  useLayoutEffect(() => {
    if (!compact || !drawer) return
    side.current?.querySelector<HTMLElement>('.project[aria-current]')?.focus()
  }, [compact, drawer])
  function hideSidebar() {
    expand(false)
    requestAnimationFrame(() => opener.current?.focus({ preventScroll: true }))
  }
  function modal(name: Dialog['name'], id?: string, taskId?: string) {
    if (compact) slide(false)
    failedRead('')
    setDialog({ name, id, taskId, editing: name === 'reload' && !!document.querySelector('[data-unsaved=true]') })
  }
  const close = () => setDialog(null)
  function commit(data: Project[]) {
    latest.current = data
    setProjects(data)
    if (conflict) return
    setSaving(true)
    client
      .saveWorkspace(data)
      .then(() => {
        if (data === latest.current) {
          setSaving(false)
          setSaveError('')
        }
      })
      .catch((e) => {
        if (data === latest.current) {
          setSaving(false)
          setSaveError(e.message)
          setConflict(e instanceof WorkspaceConflict)
        }
      })
  }
  const update: Update = (fn) =>
    commit(latest.current.map((project) => (project.id === p.id ? amend(project, fn) : project)))
  function choose(project: Project) {
    setPid(project.id)
    select(root(project).id)
    selectOther('')
    show('')
    remember([])
    view(0)
    close()
    try {
      localStorage.setItem('last-project', project.id)
    } catch {
      notify('Could not remember the last project on this device.')
    }
    if (compact) slide(false)
    focusMap()
  }
  function open(id: string) {
    const n = latest.current.find((project) => project.id === p.id)?.items.find((i) => i.id === id)
    if (!n) return
    if (item && inspect !== id) remember((v) => [...v, inspect])
    if (n.kind === 'Section') select(n.id)
    else selectOther(n.id)
    show(id)
    close()
  }
  function dismiss() {
    const prev = trail.at(-1)
    if (prev) {
      remember((t) => t.slice(0, -1))
      show(prev)
      if (p.items.find((i) => i.id === prev)?.kind === 'Section') select(prev)
    } else show('')
  }
  function download(all = false) {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify(all ? { projects: latest.current } : p, null, 2)], { type: 'application/json' }),
    )
    a.download = all ? 'workspace.json' : p.title.replace(/[^A-Za-z0-9._-]+/g, '-') + '.json'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }
  async function reload() {
    if (reloading.current || saving || working || dialog?.editing) return
    reloading.current = true
    load(true)
    failedRead('')
    try {
      const data = await client.loadWorkspace(true)
      latest.current = data
      setProjects(data)
      setConflict(false)
      setSaveError('')
      choose(data.find((project) => project.id === p.id) ?? data[0])
      notify('Loaded the latest saved workspace.')
    } catch (error) {
      failedRead((error as Error).message + ' Your edits are still in this window.')
    } finally {
      load(false)
      reloading.current = false
    }
  }
  const problem = (inline = false) =>
    saveError && (
      <SaveProblem
        inline={inline}
        error={saveError}
        saving={saving}
        conflict={conflict}
        retry={() => commit(latest.current)}
        download={() => download()}
        reload={() => modal('reload')}
      />
    )
  function createExample() {
    const project = example()
    const base = project.title
    for (let i = 2; latest.current.some((other) => other.title === project.title); i++)
      project.title = base + ' · ' + i
    root(project).title = project.title
    commit([...latest.current, project])
    choose(project)
  }
  function receive(r: Run | null) {
    setRun(r)
    if (!r || r.state === 'working') return
    const target = latest.current.find((v) => v.id === r.projectId)
    if (!target || target.lastRunId === r.id) return
    commit(latest.current.map((v) => (v === target ? amend(v, (d) => applyRun(d, r)) : v)))
    const changed = r.results.some(
      (result) => target.items.find((i) => i.id === result.itemId)?.updated !== r.versions[result.itemId],
    )
    notify(
      changed
        ? 'Newer edits kept. Review the unapplied result in History.'
        : r.state === 'done'
          ? 'Results received. Check the node history.'
          : r.error || 'Run stopped.',
    )
  }
  useEffect(() => {
    let live = true
    let timer: number | undefined
    async function poll() {
      try {
        const next = await client.latestRun()
        if (!live || reloading.current) return
        offline('')
        receive(next)
      } catch (error) {
        if (live) offline((error as Error).message)
      } finally {
        if (live && working) timer = window.setTimeout(poll, 1200)
      }
    }
    if (!run) void poll()
    else if (working) timer = window.setTimeout(poll, 1200)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [run?.id, working, requestNumber, conflict])
  function switchTheme() {
    const next = theme === 'dark' ? 'light' : 'dark'
    try {
      localStorage.setItem('research-theme', next)
      applyAppearance(next, false)
      paint(next)
    } catch {
      notify('Could not save this preference on this device. Your previous choice is still active.')
    }
  }
  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if (dialog || item || e.defaultPrevented || e.isComposing || e.keyCode === 229 || e.altKey || e.repeat) return
      if (e.key === 'Escape' && drawer) {
        e.preventDefault()
        hideSidebar()
        return
      }
      if (e.ctrlKey || e.metaKey) {
        if (e.key.toLowerCase() === 'k') {
          e.preventDefault()
          modal('search')
        }
        if (e.key.toLowerCase() === 'b') {
          e.preventDefault()
          if (sidebar) hideSidebar()
          else expand(true)
        }
        return
      }
      if ((e.target as HTMLElement)?.closest('input,textarea,select,[contenteditable=true]')) return
      if (e.key === '?') modal('help')
      if (e.key === '/') {
        e.preventDefault()
        modal('search')
      }
      if (['1', '2', '3'].includes(e.key)) {
        slide(false)
        view(Number(e.key) - 1)
        focusMap()
      }
      if (e.key === 'n' && tab === 0) modal('section', selected)
    }
    function warn(e: BeforeUnloadEvent) {
      if (saving || saveError || launching || document.querySelector('[data-unsaved=true]')) e.preventDefault()
    }
    window.addEventListener('keydown', keys)
    window.addEventListener('beforeunload', warn)
    return () => {
      window.removeEventListener('keydown', keys)
      window.removeEventListener('beforeunload', warn)
    }
  })
  const common = {
    project: p,
    selected: other,
    onSelect: selectOther,
    onOpen: open,
    update,
    onLink: (id?: string) => modal('link', id || other),
    onAdd: () => modal(tab === 1 ? 'knowledge' : 'reference'),
  }
  const count = p.items.filter((i) => i.kind === 'Section').length
  const started = (r: Run) => {
    setRun(r)
    modal('run')
  }
  const resultOpen = (id: string) => {
    const target = projects.find((v) => v.id === run?.projectId)
    if (target && target !== p) {
      choose(target)
      show(id)
    } else open(id)
  }
  return (
    <div className={'shell prototype ' + (sidebar ? 'expanded' : '')}>
      <div className="sidebar-shade" onClick={hideSidebar} aria-hidden />
      <div
        className="sidebar"
        ref={side}
        inert={!sidebar || !!item}
        aria-label="Projects"
        role={drawer ? 'dialog' : 'complementary'}
        aria-modal={drawer || undefined}
        onKeyDown={(event) => {
          if (drawer) wrapDialogTab(event)
        }}
      >
        <div className="brand">
          <img src={logo(theme)} height="27" alt="r3lemma" />
          <button
            className="ws-icon"
            aria-label="Collapse sidebar (Ctrl+B)"
            title="Collapse sidebar (Ctrl+B)"
            onClick={hideSidebar}
          >
            <PanelLeft />
          </button>
        </div>
        <button className="side-action browser-new" onClick={() => modal('project')}>
          <Plus />
          New project
        </button>
        <button className="side-action" onClick={() => modal('search')}>
          <Search />
          Find in project<kbd aria-hidden>Ctrl K</kbd>
        </button>
        <div className="side-label">
          Projects <span>{projects.length}</span>
        </div>
        <div className="project-list" role="group" aria-label="Saved projects">
          {projects.map((j) => {
            const Icon = j.id === p.id ? FolderOpen : FolderClosed
            return (
              <button
                key={j.id}
                className={'project ' + (j.id === p.id ? 'is-active' : '')}
                onClick={() => choose(j)}
                aria-current={j.id === p.id ? 'true' : undefined}
                title={j.title}
              >
                <Icon size={16} aria-hidden />
                <span>
                  <RichText compact>{j.title}</RichText>
                </span>
              </button>
            )
          })}
        </div>
        <div className="side-foot">
          {run && (
            <button className="side-action" onClick={() => modal('run')}>
              <Clock3 />
              Latest run<small>{run.state}</small>
            </button>
          )}
          <button className="side-action" onClick={() => download()}>
            <Download />
            Export project
          </button>
          <button className="side-action" onClick={() => modal('help')}>
            <Keyboard />
            Shortcuts<kbd aria-hidden>?</kbd>
          </button>
          <div className="ws-row">
            <span className="saved" role="status">
              {saveError ? <CircleAlert /> : saving ? <LoaderCircle className="spin" /> : <Check />}
              {saveError ? 'Unsaved' : saving ? 'Saving' : 'Saved locally'}
            </span>
            <button className="ws-icon" title="Switch theme" onClick={switchTheme}>
              {theme === 'dark' ? <Sun /> : <Moon />}
            </button>
          </div>
        </div>
        {drawer && notification()}
      </div>
      <main className="workspace" inert={!!item || drawer}>
        <header className="appbar">
          {!sidebar && (
            <button
              className="ws-icon"
              ref={opener}
              title="Show projects"
              aria-label="Show projects"
              onClick={() => expand(true)}
            >
              <Menu />
            </button>
          )}
          {!sidebar && (
            <div className="project-title" title={p.title}>
              <span>
                <RichText compact>{p.title}</RichText>
              </span>
            </div>
          )}
          <ViewTabs
            titles={views}
            current={tab}
            switchTo={(index) => {
              view(index)
              focusMap()
            }}
          />
          <button
            className={'ws-btn primary batch' + (working ? ' running' : '')}
            aria-label={working ? 'Running · View agent activity' : 'Start batch ' + batch.length + ' marked'}
            onClick={() => modal(working ? 'run' : 'batch')}
          >
            {working ? <LoaderCircle className="spin" /> : <Play />}
            <span>{working ? 'Running' : 'Start batch'}</span> {!working && <b>{batch.length}</b>}
          </button>
        </header>
        {!item && problem()}
        {connection && !item && (
          <div className="save-error browser-error" role="alert">
            <div>{connection} The last run status may be out of date.</div>
            <button className="ws-btn" onClick={() => reconnect((n) => n + 1)}>
              Check connection
            </button>
          </div>
        )}
        {!item && !drawer && !dialog && notification()}
        <div key={p.id + tab} className="view-frame">
          {tab === 0 ? (
            <>
              <div className="tree-topline">
                <div>
                  <div className="overline">
                    <Layers size={13} /> {count} {count === 1 ? 'section' : 'sections'} <span>·</span>{' '}
                    {p.items.filter((i) => i.kind === 'Section' && i.status === 'Complete').length} complete
                  </div>
                  <h1 title={rootItem.objective}>
                    <RichText compact>{rootItem.objective || p.title}</RichText>
                  </h1>
                </div>
              </div>
              <Tree
                project={p}
                selected={selected}
                onSelect={select}
                onOpen={open}
                onAdd={(id) => modal('section', id)}
                blocked={!!item || !!dialog || drawer}
              />
            </>
          ) : tab === 1 ? (
            <Knowledge {...common} />
          ) : (
            <References {...common} inspecting={!!item} />
          )}
        </div>
      </main>
      {item && (
        <Inspector
          key={item.id}
          project={p}
          item={item}
          update={update}
          pending={saving}
          message={!dialog && notification(true)}
          failure={problem(true)}
          onClose={dismiss}
          onOpen={open}
          onRework={() => modal(working ? 'run' : 'rework', item.id)}
          onContext={(id) => modal('context', item.id, id)}
          onLink={() => modal('link', item.id)}
          onAddChild={() => modal('section', item.id)}
        />
      )}
      {dialog && (
        <Modal key={dialog.name} title={titles[dialog.name]} close={reading || launching ? undefined : close}>
          {dialog.name === 'reload' && (
            <div className="dialog-stack">
              <p>
                Loading the saved copy replaces edits in this window across all{' '}
                {projects.length === 1 ? 'project views' : projects.length + ' projects'}. Export a workspace copy
                to keep your current changes.
              </p>
              <button type="button" className="ws-btn" onClick={() => download(true)} disabled={reading}>
                <Download />
                Export workspace
              </button>
              {dialog.editing && (
                <p role="alert">
                  An open edit is missing from this copy. Save or cancel the edit before reloading.
                </p>
              )}
              {working && <p role="status">Wait for the current run to finish before reloading.</p>}
              {readError && <p role="alert">{readError}</p>}
              <div className="ws-actions">
                <button className="ws-btn" data-focus onClick={close} disabled={reading}>
                  Keep editing
                </button>
                <button
                  className="ws-btn danger"
                  onClick={reload}
                  disabled={saving || reading || working || dialog.editing}
                >
                  {reading ? 'Loading…' : 'Discard edits and reload'}
                </button>
              </div>
            </div>
          )}
          {dialog.name === 'project' && (
            <button className="ws-btn quiet browser-example" onClick={createExample}>
              <Layers />
              Open a new finite-size example
            </button>
          )}
          {(['project', 'section', 'knowledge', 'reference'] as const).map((mode) =>
            mode === dialog.name ? (
              <Add
                key={mode}
                p={p}
                mode={mode}
                initial={dialog.id}
                update={update}
                added={(id) => {
                  close()
                  if (mode === 'section') {
                    select(id)
                    view(0)
                  } else selectOther(id)
                  if (item) remember((t) => [...t, item.id])
                  show(id)
                }}
                create={(j) => {
                  commit([...latest.current, j])
                  choose(j)
                }}
              />
            ) : null,
          )}
          {dialog.name === 'link' && <Links p={p} close={close} update={update} initial={dialog.id} />}
          {dialog.name === 'context' && displayed && (
            <Context project={p} item={displayed} taskId={dialog.taskId} update={update} close={close} />
          )}
          {dialog.name === 'search' && <SearchItems p={p} open={open} />}
          {(dialog.name === 'rework' || dialog.name === 'batch') && (
            <AgentForm
              project={p}
              started={started}
              saving={saving}
              problem={saveError}
              retry={conflict ? undefined : () => commit(latest.current)}
              launching={launch}
              target={dialog.name === 'rework' ? displayed : undefined}
              update={update}
              open={open}
            />
          )}
          {dialog.name === 'run' && run && (
            <RunStatus
              run={run}
              project={projects.find((v) => v.id === run.projectId)}
              open={resultOpen}
              connection={connection}
            />
          )}
          {dialog.name === 'help' && (
            <div className="dialog-stack">
              {[
                ['Move to parent or child', '↑ ↓'],
                ['Move between siblings', '← →'],
                ['Open selected item', 'Enter'],
                ['Close the current pane', 'Esc'],
                ['Return to root', 'Home'],
                ['Add a subsection', 'N'],
                ['Zoom or fit tree', '+ − 0'],
                ['Find in project', 'Ctrl K'],
                ['Toggle sidebar', 'Ctrl B'],
                ['Tree, graph, references', '1 2 3'],
              ].map(([label, key]) => (
                <div key={label} className="ws-row">
                  {label}
                  <kbd>{key}</kbd>
                </div>
              ))}
            </div>
          )}
        </Modal>
      )}
    </div>
  )
}
export async function openBrowser() {
  const projects = await client.loadWorkspace()
  if (!projects.length || projects.some((project) => !Array.isArray(project.items) || !root(project)))
    throw new Error('The saved project list is incomplete.')
  return <App initial={projects} />
}
