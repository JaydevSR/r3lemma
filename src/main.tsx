import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { invoke, isTauri } from '@tauri-apps/api/core'
import {
  BookOpen,
  Check,
  ChevronRight,
  CircleAlert,
  Clock3,
  Download,
  FolderClosed,
  FolderOpen,
  GitFork,
  Keyboard,
  Layers,
  LoaderCircle,
  Menu,
  Moon,
  Network,
  PanelLeft,
  Play,
  Plus,
  Search,
  Sun,
  X,
} from 'lucide-react'
import { type Project, type Update } from './model'
import { amend, applyRun, marked, root } from './workspace'
import { logo } from './brand'
import { client, type Run } from './platform'
import { Tree } from './Tree'
import { Inspector } from './Inspector'
import { Knowledge, References } from './Knowledge'
import { Add, Links, Modal, SearchItems } from './Dialogs'
import { AgentForm, Context, RunStatus } from './AgentForms'
import './app.css'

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
}
type Dialog = { name: keyof typeof titles; id?: string; taskId?: string }
function App({ initial }: { initial: Project[] }) {
  const [projects, setProjects] = useState(initial)
  const latest = useRef(initial)
  const [pid, setPid] = useState(() => localStorage.getItem('last-project') || initial[0].id)
  const p = projects.find((a) => a.id === pid) || projects[0]
  const [tab, view] = useState(0)
  const [selected, select] = useState(root(p).id)
  const [other, selectOther] = useState('')
  const [inspect, show] = useState('')
  const [trail, remember] = useState<string[]>([])
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [sidebar, expand] = useState(() => window.innerWidth > 860)
  const [theme, paint] = useState(() => localStorage.getItem('research-theme') || 'dark')
  const [run, setRun] = useState<Run | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [banner, notify] = useState('')
  const item = p.items.find((n) => n.id === inspect)
  const displayed = dialog?.id ? p.items.find((i) => i.id === dialog.id) : item
  const working = run?.state === 'working'
  const batch = marked(p)
  const rootItem = root(p)
  function focusMap() {
    requestAnimationFrame(() => {
      if (!document.querySelector('[role=dialog],dialog[open]'))
        document.querySelector<HTMLElement>('.tree-map, .kg-viewport')?.focus({ preventScroll: true })
    })
  }
  useEffect(() => {
    if (!item && !dialog) focusMap()
  }, [tab, p.id, !!item, !!dialog])
  function modal(name: Dialog['name'], id?: string, taskId?: string) {
    setDialog({ name, id, taskId })
  }
  const close = () => setDialog(null)
  function commit(data: Project[]) {
    latest.current = data
    setProjects(data)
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
        setSaving(false)
        setSaveError(e.message)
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
    localStorage.setItem('last-project', project.id)
    if (window.innerWidth <= 860) expand(false)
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
  function download() {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([JSON.stringify(p, null, 2)], { type: 'application/json' }))
    a.download = p.title.replace(/[^A-Za-z0-9._-]+/g, '-') + '.json'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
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
    const poll = () =>
      client
        .latestRun()
        .then((r) => {
          if (live) receive(r)
        })
        .catch(() => {
          if (live) notify('Cannot reach local service.')
        })
    if (!run) poll()
    const timer = working ? window.setInterval(poll, 1200) : undefined
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [run?.id, working])
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem('research-theme', theme)
  }, [theme])
  useEffect(() => {
    if (!banner) return
    const id = setTimeout(() => notify(''), 5500)
    return () => clearTimeout(id)
  }, [banner])
  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if (dialog || item) return
      if (e.key === 'Escape' && window.innerWidth <= 860) {
        expand(false)
        return
      }
      if (e.ctrlKey || e.metaKey) {
        if (e.key.toLowerCase() === 'k') {
          e.preventDefault()
          modal('search')
        }
        if (e.key.toLowerCase() === 'b') {
          e.preventDefault()
          expand((x) => !x)
        }
        return
      }
      if ((e.target as HTMLElement)?.closest('input,textarea,select,[contenteditable=true]')) return
      if (e.key === '?') modal('help')
      if (e.key === '/') {
        e.preventDefault()
        modal('search')
      }
      if (['1', '2', '3'].includes(e.key)) view(Number(e.key) - 1)
      if (e.key === 'n' && tab === 0) modal('section', selected)
    }
    function warn(e: BeforeUnloadEvent) {
      if (saving || saveError) e.preventDefault()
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
    <div className={'shell ' + (sidebar ? 'expanded' : '')}>
      <div className="sidebar-shade" onClick={() => expand(false)} />
      <aside className="sidebar" inert={!sidebar || !!item}>
        <div className="brand">
          <img src={logo(theme)} height="27" alt="r3lemma" />
          <button className="ws-icon" title="Collapse sidebar (Ctrl+B)" onClick={() => expand(false)}>
            <PanelLeft />
          </button>
        </div>
        <button className="side-action" onClick={() => modal('project')}>
          <Plus />
          New project
        </button>
        <button className="side-action" onClick={() => modal('search')}>
          <Search />
          Find in project<kbd>Ctrl K</kbd>
        </button>
        <div className="side-label">
          Projects <span>{projects.length}</span>
        </div>
        <div className="project-list">
          {projects.map((j) => {
            const Icon = j.id === p.id ? FolderOpen : FolderClosed
            return (
              <button
                key={j.id}
                className={'project ' + (j.id === p.id ? 'is-active' : '')}
                onClick={() => choose(j)}
              >
                <Icon size={16} color={j.color} />
                <span>{j.title}</span>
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
          <button className="side-action" onClick={download}>
            <Download />
            Export project
          </button>
          <button className="side-action" onClick={() => modal('help')}>
            <Keyboard />
            Shortcuts<kbd>?</kbd>
          </button>
          <div className="ws-row">
            <span className="saved">
              {saveError ? <CircleAlert /> : saving ? <LoaderCircle className="spin" /> : <Check />}
              {saveError ? 'Unsaved' : saving ? 'Saving' : 'Saved locally'}
            </span>
            <button
              className="ws-icon"
              title="Switch theme"
              onClick={() => paint(theme === 'dark' ? 'light' : 'dark')}
            >
              {theme === 'dark' ? <Sun /> : <Moon />}
            </button>
          </div>
        </div>
      </aside>
      <main className="workspace" inert={!!item}>
        <header className="appbar">
          {!sidebar && (
            <button className="ws-icon" title="Show projects" onClick={() => expand(true)}>
              <Menu />
            </button>
          )}
          <div className="project-title">
            <span>{p.title}</span>
            <ChevronRight size={14} />
          </div>
          <nav className="views" aria-label="Views">
            {[GitFork, Network, BookOpen].map((Icon, i) => (
              <button
                key={i}
                title={views[i] + ' (' + (i + 1) + ')'}
                aria-label={views[i]}
                aria-current={tab === i ? 'page' : undefined}
                onClick={() => {
                  view(i)
                  focusMap()
                }}
              >
                <Icon size={15} />
                <span>{views[i]}</span>
              </button>
            ))}
          </nav>
          <button
            className={'ws-btn primary batch' + (working ? ' running' : '')}
            onClick={() => modal(working ? 'run' : 'batch')}
          >
            {working ? <LoaderCircle className="spin" /> : <Play />}
            <span>{working ? 'Running' : 'Start batch'}</span>
            {!working && <b>{batch.length}</b>}
          </button>
        </header>
        {saveError && (
          <div className="save-error" role="alert">
            {saveError}
            <button onClick={download}>Export</button>
            <button onClick={() => commit(latest.current)}>Retry</button>
          </div>
        )}
        <div key={p.id + tab} className="view-frame">
          {tab === 0 ? (
            <>
              <div className="tree-topline">
                <div>
                  <div className="overline">
                    <Layers size={13} /> {count} {count === 1 ? 'section' : 'sections'} <span>·</span>{' '}
                    {p.items.filter((i) => i.kind === 'Section' && i.status === 'Complete').length} complete
                  </div>
                  <h1 title={rootItem.objective}>{rootItem.objective || p.title}</h1>
                </div>
                <button
                  className="ws-btn"
                  onClick={() => modal('section', selected)}
                  title="Add a child of the selected section (N)"
                >
                  <Plus />
                  Add section
                </button>
              </div>
              <Tree
                project={p}
                selected={selected}
                onSelect={select}
                onOpen={open}
                onAdd={(id) => modal('section', id)}
                blocked={!!item || !!dialog}
              />
            </>
          ) : tab === 1 ? (
            <Knowledge {...common} />
          ) : (
            <References {...common} />
          )}
        </div>
      </main>
      {item && (
        <Inspector
          key={item.id}
          project={p}
          item={item}
          update={update}
          onClose={dismiss}
          onOpen={open}
          onRework={() => modal(working ? 'run' : 'rework', item.id)}
          onContext={(id) => modal('context', item.id, id)}
          onLink={() => modal('link', item.id)}
          onAddChild={() => modal('section', item.id)}
        />
      )}
      {dialog && (
        <Modal key={dialog.name} title={titles[dialog.name]} close={close}>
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
              target={dialog.name === 'rework' ? displayed : undefined}
              update={update}
              open={open}
            />
          )}
          {dialog.name === 'run' && run && (
            <RunStatus run={run} project={projects.find((v) => v.id === run.projectId)} open={resultOpen} />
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
      {banner && (
        <div className="toast" role="status">
          {banner}
          <button className="ws-icon" onClick={() => notify('')}>
            <X />
          </button>
        </div>
      )}
    </div>
  )
}
const mount = createRoot(document.getElementById('root')!)
async function start() {
  if (isTauri()) {
    try {
      const { Desktop } = await import('./Desktop')
      const { installDesktopMenus } = await import('./desktop/menus')
      await installDesktopMenus().catch((error) => console.error('Desktop menus unavailable', error))
      mount.render(<Desktop />)
    } finally {
      // Size the client area after the native menu is installed, before first show.
      await invoke('show_workspace')
    }
  } else {
    mount.render(<App initial={await client.loadWorkspace()} />)
  }
}
start().catch((e) =>
  mount.render(
    <div className="startup">
      Could not load the workspace. {String(e)}{' '}
      <button className="ws-btn" onClick={() => location.reload()}>
        Try again
      </button>
    </div>,
  ),
)
