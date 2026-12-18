import { useEffect, useState } from 'react'
import {
  Check,
  FolderClosed,
  FolderOpen,
  Archive,
  FileDown,
  FolderInput,
  RotateCcw,
  SlidersHorizontal,
  HardDrive,
  LoaderCircle,
  Menu,
  Moon,
  PanelLeft,
  Plus,
  Sun,
} from 'lucide-react'
import { Modal } from './Dialogs'
import { ProjectFiles, type FileAction } from './ProjectFiles'
import { AssistedProject } from './AssistedProject'
import { ProviderSettings } from './ProviderSettings'
import { isSimulated } from './model-picker/choices'
import { ProjectViews } from './ProjectViews'
import type { Project as Document, Update } from './model'
import { amend } from './workspace'
import { logo, mark } from './brand'
import { desktop, type Location, type Project, type Simulation } from './platform/desktop'
import './desktop.css'

type Draft =
  | { action: 'create'; title: string; question: string; folder: string; assisted?: boolean }
  | { action: 'edit'; project: Project; question: string; reviewed?: boolean; folder?: string }
  | { action: 'locate'; location: Location; folder: string }

const titles = { create: 'New project', edit: 'Edit question', locate: 'Locate project' }
const submissions = { create: 'Create project', edit: 'Save changes', locate: 'Locate project' }

export function Desktop() {
  const [projects, setProjects] = useState<Location[]>([])
  const [active, setActive] = useState<Project>()
  const [files, setFiles] = useState<FileAction>()
  const [providersOpen, setProvidersOpen] = useState(false)
  const [edits, setEdits] = useState<Document>()
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [latest, setLatest] = useState<Simulation>()
  const [readyAttempt, setReadyAttempt] = useState<string>()
  const [deliveryError, setDeliveryError] = useState('')
  const [stopping, setStopping] = useState(false)
  const [settling, settle] = useState(false)
  const [draft, setDraft] = useState<Draft>()
  const [discard, setDiscard] = useState(false)
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [sidebar, expand] = useState(() => window.innerWidth > 860)
  const [theme, setTheme] = useState(() => localStorage.getItem('research-theme') || 'dark')
  const dirty =
    draft?.action === 'create'
      ? !!(draft.title || draft.question || draft.folder)
      : draft?.action === 'edit' && draft.question !== draft.project.question

  async function run(operation: () => Promise<void>) {
    setBusy(true)
    setError('')
    try {
      await operation()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  function load() {
    void run(async () => setProjects(await desktop.list()))
  }
  useEffect(load, [])
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem('research-theme', theme)
  }, [theme])
  useEffect(() => {
    if (draft || files || providersOpen) return
    function keys(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault()
        expand((open) => !open)
      } else if (e.key === 'Escape' && window.innerWidth <= 860) expand(false)
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  }, [draft, files, providersOpen])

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
  const locked = busy || !!edits || !!error || settling

  // Mixed batches can switch between simulated and external models at each
  // step. Subscribe once per live call, independently of open editors and saves.
  const externalAttempt =
    latest?.state === 'Working' && !isSimulated(latest.attempts[latest.calls - 1].model)
      ? latest.id + ':' + latest.calls
      : undefined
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
        if (project.id === active?.id && project.revision !== active.revision) display(project)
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
    if (attempt !== latest || attempt.state !== 'Working') return
    setStopping(true)
    setDeliveryError('')
    try {
      const stopped = await desktop.stop(attempt.projectId, attempt.id)
      setLatest(stopped)
      setStopping(false)
    } catch (reason) {
      setDeliveryError('Work paused. Could not save the stop. ' + String(reason))
    }
  }
  const menu = !sidebar && (
    <button className="ws-icon" title="Show projects" onClick={() => expand(true)}>
      <Menu />
    </button>
  )
  const status = (
    <span className="saved" role="status">
      {saveError ? (
        'Unsaved changes'
      ) : edits || (busy && draft) ? (
        <>
          <LoaderCircle className="spin" /> Saving
        </>
      ) : dirty ? (
        'Unsaved changes'
      ) : (
        <>
          <Check /> Saved locally
        </>
      )}
    </span>
  )

  function create() {
    setDraft({ action: 'create', title: '', question: '', folder: '' })
  }
  function edit() {
    if (active && !busy) setDraft({ action: 'edit', project: active, question: active.question })
  }
  function dismiss() {
    setDiscard(false)
    setError('')
    setDraft(undefined)
  }
  function close() {
    if (busy) return
    if (dirty) setDiscard(!discard)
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
    if (window.innerWidth <= 860) expand(false)
  }
  function showTree(project: Project) {
    display(project)
    setFiles(undefined)
    dismiss()
    requestAnimationFrame(() => document.querySelector<HTMLElement>('.tree-map')?.focus())
  }
  function open(location: Location) {
    void run(async () => {
      try {
        showTree(await desktop.open(location.id))
      } catch (e) {
        if (active?.id === location.id) setActive(undefined)
        setDraft({ action: 'locate', location, folder: location.folder })
        throw e
      }
    })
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
        showTree(await desktop.create(draft.folder.trim(), draft.title.trim(), draft.question.trim()))
      else if (draft.action === 'locate')
        showTree(await desktop.locate(draft.location.id, draft.folder.trim()))
      else showTree(await desktop.save(draft.project.id, draft.project.revision, draft.question.trim()))
    })
  }

  return (
    <div
      className={'desktop shell ' + (sidebar ? 'expanded' : '')}
      inert={settling}
      data-unsaved={dirty || !!edits}
      data-busy={saving || (!!draft && busy) || settling}
    >
      <div className="sidebar-shade" onClick={() => expand(false)} />
      <aside className="sidebar" inert={!sidebar}>
        <div className="brand">
          <img src={logo(theme)} height="27" alt="r3lemma" />
          <button className="ws-icon" title="Collapse sidebar (Ctrl+B)" onClick={() => expand(false)}>
            <PanelLeft />
          </button>
        </div>
        <button className="side-action" disabled={locked} onClick={create}>
          <Plus /> New project
        </button>
        <button className="side-action" disabled={locked} onClick={() => setFiles('import')}>
          <FolderInput /> Import project
        </button>
        <button className="side-action" disabled={locked} onClick={() => setFiles('restore')}>
          <RotateCcw /> Restore backup
        </button>
        <div className="side-label">
          Projects <span>{projects.length}</span>
        </div>
        <div className="project-list">
          {projects.map((p) => {
            const selected = active?.id === p.id
            const Icon = selected ? FolderOpen : FolderClosed
            return (
              <button
                key={p.id}
                className={'project' + (selected ? ' is-active' : '')}
                aria-current={selected || undefined}
                disabled={locked}
                title={p.title + '\n' + p.folder}
                onClick={() => open(p)}
              >
                <Icon size={16} />
                <span>
                  {p.title}
                  <small>
                    <bdi dir="ltr">{p.folder}</bdi>
                  </small>
                </span>
              </button>
            )
          })}
        </div>
        {active && (
          <div className="desktop-files">
            <button className="side-action" disabled={locked} onClick={() => setFiles('backup')}>
              <Archive /> Back up project
            </button>
            <button className="side-action" disabled={locked} onClick={() => setFiles('export')}>
              <FileDown /> Export JSON
            </button>
          </div>
        )}
        <button className="side-action" disabled={locked} onClick={() => setProvidersOpen(true)}>
          <SlidersHorizontal /> Provider settings
        </button>
        <div className="side-foot ws-row">
          <span className="desktop-storage">
            <HardDrive size={15} /> This computer
          </span>
          <button
            className="ws-icon"
            title="Switch theme"
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
          >
            {theme === 'dark' ? <Sun /> : <Moon />}
          </button>
        </div>
      </aside>
      <main className="workspace">
        {active ? (
          <ProjectViews
            key={active.id}
            activity={{
              latest,
              stop,
              stopping,
              started: setLatest,
              promoted: ({ project, run }) => {
                display(project)
                if (run.id === latest?.id) setLatest(run)
              },
              error: deliveryError,
              retry: () => setDeliveryError(''),
            }}
            project={edits ?? active.document}
            revision={active.revision}
            update={update}
            menu={menu}
            status={status}
            blocked={!!draft || !!files || providersOpen || busy || !!saveError}
            pending={!!edits || busy}
            editQuestion={edit}
          />
        ) : (
          <>
            <header className="appbar">{menu} Local projects</header>
            <div className="desktop-welcome">
              {busy && !draft ? (
                <LoaderCircle className="spin" />
              ) : error && !draft ? (
                <>
                  <h1>Could not load projects</h1>
                  <p role="alert">{error}</p>
                  <button className="ws-btn" onClick={load}>
                    Try again
                  </button>
                </>
              ) : (
                <>
                  <img src={mark(theme)} width="42" height="42" alt="" />
                  <h1>{projects.length ? 'Open a project' : 'Start with a research question'}</h1>
                  <p>
                    {projects.length
                      ? 'Choose a project from the sidebar to return to its tree.'
                      : 'Name your project and choose a local folder.'}
                  </p>
                  {projects.length && !sidebar ? (
                    <button className="ws-btn primary" onClick={() => expand(true)}>
                      <FolderOpen /> View projects
                    </button>
                  ) : (
                    <button className="ws-btn primary" onClick={create}>
                      <Plus /> Create a project
                    </button>
                  )}
                </>
              )}
            </div>
          </>
        )}
      </main>
      {providersOpen && (
        <ProviderSettings
          project={active}
          running={latest?.state === 'Working'}
          close={() => setProvidersOpen(false)}
        />
      )}
      {files && (
        <ProjectFiles mode={files} active={active} opened={showTree} close={() => setFiles(undefined)} />
      )}
      {saveError && active && (
        <Modal title="Unsaved project changes">
          <div className="dialog-stack">
            <p role="alert">{saveError}</p>
            <p>
              Your edits are still in memory. Retry after fixing the problem, or copy your draft before
              reloading.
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
                onClick={async () => {
                  if (!window.confirm('Discard your unsaved edits and reload the project from disk?')) return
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
                }}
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
      {draft?.action === 'create' && draft.assisted ? (
        <AssistedProject
          initial={draft}
          close={dismiss}
          opened={showTree}
          manual={(fields) => setDraft({ action: 'create', ...fields })}
        />
      ) : (
        draft && (
          <Modal title={titles[draft.action]} close={close}>
            {discard ? (
              <div className="dialog-stack">
                <p>Discard your unsaved changes?</p>
                <div className="ws-actions">
                  <button className="ws-btn" onClick={dismiss}>
                    Discard draft
                  </button>
                  <button autoFocus className="ws-btn primary" onClick={() => setDiscard(false)}>
                    Keep editing
                  </button>
                </div>
              </div>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  submit()
                }}
              >
                <fieldset className="dialog-stack" disabled={busy}>
                  {draft.action === 'create' && (
                    <div className="creation-mode">
                      <button className="ws-btn" type="button" aria-pressed="true">
                        Manual
                      </button>
                      <button
                        type="button"
                        className="ws-btn"
                        aria-pressed="false"
                        disabled={latest?.state === 'Working'}
                        title={
                          latest?.state === 'Working' ? 'Finish or stop the active run first.' : undefined
                        }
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
                    </p>
                  )}
                  {draft.action === 'edit' && draft.reviewed && (
                    <>
                      <div className="ws-field">
                        Latest saved question
                        <div className="ws-quote">{draft.project.question}</div>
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
                        rows={4}
                        value={draft.question}
                        onChange={(e) => setDraft({ ...draft, question: e.target.value })}
                      />
                    </div>
                  )}
                  {draft.folder !== undefined && (
                    <div className="ws-field">
                      <label htmlFor="project-folder">Project folder</label>
                      <div className="ws-row">
                        <input
                          id="project-folder"
                          required
                          data-focus
                          value={draft.folder}
                          onChange={(e) => setDraft({ ...draft, folder: e.target.value })}
                        />
                        <button
                          type="button"
                          className="ws-btn"
                          onClick={() =>
                            run(async () => {
                              const folder = await desktop.chooseFolder()
                              if (folder) setDraft({ ...draft, folder })
                            })
                          }
                        >
                          <FolderOpen /> Browse
                        </button>
                      </div>
                      {draft.action === 'create' && (
                        <small>Choose an existing folder for this project.</small>
                      )}
                    </div>
                  )}
                  {error && <p role="alert">{error}</p>}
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
                      disabled={draft.action === 'edit' && draft.folder === undefined && !dirty}
                    >
                      {busy && <LoaderCircle className="spin" />}
                      {draft.action === 'edit' && draft.folder !== undefined
                        ? 'Use folder'
                        : submissions[draft.action]}
                    </button>
                  </div>
                </fieldset>
              </form>
            )}
          </Modal>
        )
      )}
    </div>
  )
}
