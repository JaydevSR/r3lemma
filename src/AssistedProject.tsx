import { usePaneFocus } from './usePaneFocus'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, LoaderCircle, Plus, X } from 'lucide-react'
import { Capacity } from './Usage'
import { Modal } from './Dialogs'
import { PathField } from './PathField'
import { DraftEditor, type DraftPosition } from './DraftEditor'
import { missingDefault } from './model-picker/choices'
import { ProviderChoice, choiceError, destination, isSimulated, useProviders } from './ProviderChoice'
import {
  desktop,
  type DraftPreview,
  type Excerpt,
  type Outline,
  type Project,
  type ProjectSource,
  type FileChoice,
} from './platform/desktop'
import type { Candidate } from './conversation/types'
import { FileSelection } from './conversation/BringWork'
import { projectNotes, inspectFolder } from './ProjectSources'
import {
  BriefFiles,
  FileSummary,
  projectMaterial,
  typedMaterial,
  complete,
  unsavedLinks,
  type TextChoice,
} from './AssistedFiles'
import './assisted-project.css'

type Fields = { title: string; question: string; folder: string; sources?: ProjectSource[] }
type Version = {
  id: string
  model: string
  outline: Outline
  sources: Excerpt[]
  notes: TextChoice[]
  files: FileChoice[]
  position: DraftPosition
  edited?: boolean
  request: string
}
type Props = {
  initial: Fields
  opened: (project: Project, origin: { kind: 'create'; notes: number }) => void
  close: () => void
  manual: (fields: Fields) => void
}

const simulator = 'Sim Initializer'

export function AssistedProject({ initial, opened, close, manual }: Props) {
  const [title, setTitle] = useState(initial.title)
  const [question, setQuestion] = useState(initial.question)
  const [folder, setFolder] = useState(initial.folder)
  const [contribution, setContribution] = useState('')
  const [constraints, setConstraints] = useState('')
  const [excerpts, setExcerpts] = useState<TextChoice[]>([])
  const [files, changeFiles] = useState<FileChoice[]>(
    () => initial.sources?.map((source) => ({ source, include: false, keep: true })) ?? [],
  )
  const [rows, list] = useState<Candidate[]>()
  const [confirmed, confirm] = useState<Version>()
  const manualFields = { title, question, folder, sources: files.filter((f) => f.keep).map((f) => f.source) }
  const [chosen, setModel] = useState<string>()
  const [inherited, inherit] = useState<string>()
  useEffect(() => {
    desktop.defaults().then(
      ({ personal }) => inherit(personal.initialization || personal.default || 'Simulation'),
      (e) => fail(String(e)),
    )
  }, [])
  const model = chosen || (inherited === 'Simulation' ? simulator : inherited) || simulator
  const [scenario, setScenario] = useState('normal')
  const [preview, setPreview] = useState<DraftPreview>()
  const [versions, setVersions] = useState<Version[]>([])
  const [index, select] = useState(0)
  const [view, setView] = useState<'brief' | 'preview' | 'edit' | 'install'>('brief')
  const [message, announce] = useState('')
  const [stopping, stop] = useState(false)
  const task = useRef<HTMLDivElement>(null)
  const addExcerpt = useRef<HTMLButtonElement>(null)
  const focusPane = usePaneFocus()
  const operation = useRef(false)
  useLayoutEffect(() => {
    const target = task.current?.querySelector<HTMLElement>('[data-step-focus]')
    target?.focus({ preventScroll: true })
  }, [view])
  const [error, fail] = useState('')
  const [busy, setBusy] = useState(false)
  const [running, setRunning] = useState(false)
  const [calls, setCalls] = useState(0)
  const [leave, setLeave] = useState<'close' | 'manual' | 'discard'>()
  const pending = useRef<string | undefined>(undefined)
  const installed = useProviders()
  const tokens = useRef(new Set<string>())
  const current = versions[index]
  const conflicts = current ? unsavedLinks(current.files, current.notes, current.outline) : []
  const needsConfirmation =
    !!current &&
    (current.files.length > 0 || current.notes.some((n) => n.keep || n.included)) &&
    current !== confirmed
  const root = current?.outline.sections.find((s) => s.parentId === null)
  const reviewing = view === 'edit' || view === 'install'
  const objective = reviewing ? root?.purpose : question
  const step = ['brief', 'preview', 'edit', 'install'].indexOf(view)
  const incoming =
    (reviewing && current ? current.files : files).filter((f) => f.include).length +
    (reviewing && current ? current.notes : excerpts).filter((n) => n.included && complete(n)).length
  const kept =
    reviewing && current
      ? current.sources.length
      : files.filter((f) => f.keep).length + excerpts.filter((n) => n.keep && complete(n)).length
  const invalid =
    excerpts.some((n) => (n.keep || n.included) && !complete(n)) ||
    files.some((f) => (f.include || f.keep) && !f.source.title.trim())
  const blocked =
    !chosen && !inherited
      ? 'Loading defaults…'
      : (!chosen && missingDefault(model, installed)) || choiceError(model, installed)
  const dirty = Boolean(
    title ||
      question ||
      folder ||
      contribution ||
      constraints ||
      excerpts.length ||
      versions.length ||
      files.length,
  )
  function release(id: string) {
    tokens.current.delete(id)
    void desktop.discardDraft(id).catch(() => {})
  }
  useEffect(() => {
    const active = tokens.current
    return () => {
      for (const id of active) release(id)
    }
  }, [])

  function back() {
    if (running || operation.current) return
    if (preview) release(preview.id)
    confirm(undefined)
    announce('')
    fail('')
    setPreview(undefined)
    setView('brief')
  }
  function editExcerpt(id: string, patch: Partial<TextChoice>) {
    setExcerpts(excerpts.map((s) => (s.id === id ? { ...s, ...patch } : s)))
  }

  async function run(action: () => Promise<void>) {
    if (running || operation.current) return
    operation.current = true
    setBusy(true)
    fail('')
    announce('')
    try {
      await action()
    } catch (reason) {
      fail(reason instanceof Error ? reason.message : String(reason))
    } finally {
      operation.current = false
      setBusy(false)
    }
  }
  function pick(paths?: string[]) {
    if (view === 'brief') void run(async () => list(await inspectFolder(paths)))
  }
  function revise(outline: Outline, position: DraftPosition) {
    setVersions((all) =>
      all.map((v, i) => (i === index ? { ...v, outline, position, edited: v.edited || v.outline !== outline } : v)),
    )
    confirm(undefined)
    fail('')
  }

  function review() {
    if (view !== 'brief' || blocked || invalid || !title.trim() || !question.trim()) return
    void run(async () => {
      const request = await desktop.previewDraft(
        {
          title: title.trim(),
          question: question.trim(),
          contribution,
          constraints,
          sources: [],
          textSources: excerpts
            .filter((n) => n.included || n.keep)
            .map((n) => ({ source: typedMaterial(n), include: n.included, keep: n.keep })),
          fileSources: files.filter((f) => f.keep || f.include),
          inherit: !chosen,
        },
        model,
        scenario,
      )
      tokens.current.add(request.id)
      setPreview(request)
      setView('preview')
    })
  }

  async function generate() {
    if (!preview || pending.current || running || busy || view !== 'preview' || leave) return
    const { id } = preview
    pending.current = id
    setRunning(true)
    fail('')
    try {
      const result = await desktop.generateDraft(id)
      if (result.launched) setCalls((n) => n + 1)
      if (pending.current !== id) return
      if ('message' in result) throw new Error(result.message)
      const available = [
        ...excerpts.filter((e) => e.keep).map(typedMaterial),
        ...files.filter((f) => f.keep).map(projectMaterial),
      ]
      setVersions([
        ...versions,
        {
          id,
          outline: result.outline,
          sources: available,
          model: preview.model,
          files,
          notes: excerpts,
          position: {},
          request: preview.text,
        },
      ])
      select(versions.length)
      setView('edit')
    } catch (reason) {
      if (pending.current === id) fail(String(reason))
      release(id)
      setView('brief')
    } finally {
      if (pending.current !== id) {
        setView('brief')
        announce('Generation canceled. Your brief was kept.')
      }
      stop(false)
      pending.current = undefined
      setPreview(undefined)
      setRunning(false)
    }
  }

  function cancel() {
    if (!pending.current) return
    const id = pending.current
    pending.current = undefined
    stop(true)
    release(id)
  }

  function approve() {
    if (!current || view !== 'install' || !folder.trim() || conflicts.length || needsConfirmation || leave) return
    void run(async () => {
      const project = await desktop.approveDraft(current.id, folder.trim(), current.outline)
      opened(project, { kind: 'create', notes: current.sources.length })
    })
  }
  function discard() {
    release(current.id)
    setVersions(versions.filter((v) => v !== current))
    select(0)
    setLeave(undefined)
    back()
  }
  function dismiss() {
    if (running || operation.current) return
    if (leave) setLeave(undefined)
    else if (view === 'install') {
      confirm(undefined)
      fail('')
      setView('edit')
    } else if (view === 'preview') back()
    else if (dirty) setLeave('close')
    else close()
  }

  if (rows)
    return (
      <FileSelection
        rows={rows}
        forProject
        close={() => list(undefined)}
        attach={(picked) => {
          changeFiles([
            ...files,
            ...projectNotes(
              picked,
              files.map((f) => f.source),
            ).map((source) => ({ source, include: false, keep: true })),
          ])
          list(undefined)
        }}
      />
    )

  const location = (
    <PathField
      label="Project folder"
      value={folder}
      optional={view === 'brief'}
      change={(value) => {
        if (value !== folder) confirm(undefined)
        setFolder(value)
        fail('')
      }}
      pick={desktop.chooseFolder}
      run={run}
      busy={busy}
      hint={
        view === 'brief'
          ? 'Optional until approval. Kept off the request.'
          : 'Choose an existing folder outside any selected source folder.'
      }
    />
  )

  const heading = ['New project', 'Review initialization request', 'Review project draft', 'Approve project'][step]
  const edited = current?.edited
  const sections = current?.outline.sections.length ?? 0
  const tasks = current?.outline.sections.reduce((n, s) => n + s.tasks.length, 0) ?? 0
  const size = sections + (sections === 1 ? ' section' : ' sections')
  const summary = reviewing
    ? size + ' · ' + kept + (kept === 1 ? ' kept source' : ' kept sources')
    : (view === 'preview' ? 'One launch · ' : '') + destination(preview?.model ?? model)
  return (
    <>
      <Modal title={heading} close={busy || running ? undefined : dismiss}>
        <div
          ref={task}
          className={'assisted step-' + view}
          data-draft-calls={calls}
          data-busy={busy || running}
          data-unsaved={dirty}
        >
          <header className="setup-context" tabIndex={-1} data-step-focus={view !== 'brief' || undefined}>
            <ol aria-label="Project setup steps">
              {['Brief', 'Request', 'Outline', 'Install'].map((name, i) => (
                <li key={name} aria-current={i === step ? 'step' : undefined} data-past={i < step || undefined}>
                  <span aria-hidden>{i < step ? <Check size={14} /> : i + 1}</span> {name}
                </li>
              ))}
            </ol>
            <div className="setup-objective">
              <span title={objective}>{objective?.trim() || 'New research question'}</span>
              <small>
                {incoming} {reviewing ? 'sent' : 'to send'} · {kept} to keep
              </small>
            </div>
          </header>
          <div className="setup-scroll dialog-stack" key={view}>
            {view === 'brief' && (
              <fieldset disabled={busy} className="dialog-stack setup-brief">
                <div className="ws-row">
                  <div className="creation-mode" role="group" aria-label="Project setup">
                    <button
                      className="ws-btn"
                      aria-pressed="false"
                      onClick={() =>
                        contribution ||
                        constraints ||
                        excerpts.length ||
                        versions.length ||
                        files.some((f) => !f.keep || f.include)
                          ? setLeave('manual')
                          : manual(manualFields)
                      }
                    >
                      Manual
                    </button>
                    <button className="ws-btn" aria-pressed="true">
                      Assisted
                    </button>
                  </div>
                  {!!versions.length && (
                    <button
                      className="ws-btn"
                      onClick={() => {
                        fail('')
                        setView('edit')
                      }}
                    >
                      Return to draft
                    </button>
                  )}
                </div>
                <div className="brief-inputs">
                  <label className="ws-field">
                    Project name
                    <input
                      data-focus
                      data-step-focus
                      value={title}
                      maxLength={200}
                      onChange={(e) => setTitle(e.target.value)}
                    />
                  </label>
                  {location}
                  <label className="ws-field brief-question">
                    Research question
                    <textarea rows={2} value={question} onChange={(e) => setQuestion(e.target.value)} />
                  </label>
                  <label className="ws-field">
                    Desired contribution
                    <textarea value={contribution} onChange={(e) => setContribution(e.target.value)} />
                  </label>
                  <label className="ws-field">
                    Constraints
                    <textarea value={constraints} onChange={(e) => setConstraints(e.target.value)} />
                  </label>
                </div>
                <div className="ws-row">
                  <h3>
                    Typed excerpts <span>· {excerpts.length || 'Optional'}</span>
                  </h3>
                  <button
                    className="ws-btn"
                    ref={addExcerpt}
                    onClick={() => {
                      setExcerpts([
                        ...excerpts,
                        {
                          id: crypto.randomUUID(),
                          title: '',
                          text: '',
                          kind: 'Note',
                          included: false,
                          keep: false,
                        },
                      ])
                      focusPane(() =>
                        task.current?.querySelectorAll<HTMLInputElement>('[data-note]')[excerpts.length]?.focus(),
                      )
                    }}
                  >
                    <Plus /> Add excerpt
                  </button>
                </div>
                {excerpts.map((s, i) => {
                  const name = 'Excerpt ' + (i + 1)
                  return (
                    <div key={s.id} className="brief-excerpt dialog-stack">
                      <div className="ws-row brief-permission">
                        <label className="ws-choice">
                          <input
                            type="checkbox"
                            checked={s.keep}
                            aria-label={'Keep excerpt ' + (i + 1) + ' in project'}
                            onChange={(e) => editExcerpt(s.id, { keep: e.target.checked })}
                          />
                          Keep in project
                        </label>
                        <label className="ws-choice">
                          <input
                            type="checkbox"
                            checked={s.included}
                            aria-label={'Include excerpt ' + (i + 1)}
                            onChange={(e) => editExcerpt(s.id, { included: e.target.checked })}
                          />
                          Send for this outline
                        </label>
                        <button
                          className="ws-icon"
                          aria-label={'Remove excerpt ' + (i + 1)}
                          title={'Remove excerpt ' + (i + 1)}
                          onClick={() => {
                            setExcerpts(excerpts.filter((e) => e.id !== s.id))
                            focusPane(() => {
                              const rows = task.current?.querySelectorAll<HTMLInputElement>('[data-note]')
                              const next = rows?.[i] ?? rows?.[i - 1] ?? addExcerpt.current
                              next?.focus()
                            })
                          }}
                        >
                          <X />
                        </button>
                      </div>
                      <div className="brief-inputs">
                        <label className="ws-field">
                          {name} title
                          <input
                            data-note
                            value={s.title}
                            onChange={(e) => editExcerpt(s.id, { title: e.target.value })}
                          />
                        </label>
                        <label className="ws-field">
                          {name} type
                          <select
                            value={s.kind}
                            onChange={(e) => editExcerpt(s.id, { kind: e.target.value as Excerpt['kind'] })}
                          >
                            <option>Note</option>
                            <option>Reference</option>
                          </select>
                        </label>
                        <label className="ws-field brief-question">
                          {name} text
                          <textarea value={s.text} onChange={(e) => editExcerpt(s.id, { text: e.target.value })} />
                        </label>
                      </div>
                      {(s.included || s.keep) && !complete(s) && (
                        <small>Add a title and text, or clear both choices.</small>
                      )}
                      {s.included && !s.keep && (
                        <small>The outline can still quote sent text. Check the proposal before approval.</small>
                      )}
                    </div>
                  )
                })}
                <BriefFiles files={files} change={changeFiles} pick={pick} disabled={busy || !!leave} />
                <div className="brief-model">
                  <span>Draft model · {chosen ? 'Selected' : 'Personal default'}</span>
                  {chosen && (
                    <button
                      type="button"
                      className="ws-btn"
                      onClick={() => {
                        setModel(undefined)
                        setScenario('normal')
                      }}
                    >
                      Use default
                    </button>
                  )}
                  <ProviderChoice
                    label="Draft"
                    origin={chosen ? 'Selected for this draft' : 'Personal default'}
                    value={model}
                    simulated={[simulator]}
                    providers={installed}
                    onChange={(v) => {
                      setModel(v)
                      setScenario('normal')
                    }}
                  />
                  {isSimulated(model) && (
                    <select
                      className="sim-scenario"
                      aria-label="Simulated response"
                      value={scenario}
                      onChange={(e) => setScenario(e.target.value)}
                    >
                      <option value="normal">Normal reply</option>
                      <option value="delayed">Delayed reply (8 seconds)</option>
                      <option value="cycle">Cycle in tree</option>
                      <option value="missing">Unknown source</option>
                    </select>
                  )}
                </div>
                {blocked && <p role="alert">{blocked}</p>}
              </fieldset>
            )}
            {view === 'preview' && preview && (
              <>
                <div className="request-purpose">
                  <strong>{destination(preview.model)} · One launch</strong>
                  <p>
                    {isSimulated(preview.model)
                      ? 'Local simulation. No external request.'
                      : preview.model.startsWith('local:')
                        ? 'Only this loopback server receives the request. Use a server you trust.'
                        : 'This hosted request can consume credits. Model access is unverified.'}{' '}
                    The request includes text only. Approval to create the project comes later.
                  </p>
                  <Capacity text={preview.text} models={[preview.model]} providers={installed} />
                </div>
                <FileSummary files={files} notes={excerpts} />
                <label className="ws-field">
                  Initialization request
                  <textarea className="request-verbatim" readOnly rows={13} value={preview.text} />
                </label>
              </>
            )}
            {view === 'edit' && current && (
              <>
                <div className="proposal-head">
                  <strong>
                    Proposed outline <span>· Unverified</span>
                  </strong>
                  {versions.length > 1 && (
                    <label className="ws-field brief-version">
                      Draft version
                      <select
                        value={index}
                        onChange={(e) => {
                          confirm(undefined)
                          select(Number(e.target.value))
                          fail('')
                        }}
                      >
                        {versions.map((v, i) => (
                          <option key={v.id} value={i}>
                            Version {i + 1}
                            {v.edited ? ' · Edited' : ''}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <details className="proposal-sources">
                    <summary>Original request for this version</summary>
                    <div className="dialog-stack">
                      <strong>{destination(current.model)}</strong>
                      <FileSummary files={current.files} notes={current.notes} outline={current.outline} />
                      <textarea
                        rows={7}
                        className="request-verbatim"
                        readOnly
                        aria-label="Original initialization request"
                        value={current.request}
                      />
                    </div>
                  </details>
                </div>
                {!!conflicts.length && (
                  <div role="alert" className="proposal-conflict">
                    <span>
                      The outline links to {conflicts.length}{' '}
                      {current.files.some((f) => conflicts.includes(f.source.excerpt.id)) ? 'file ' : ''}excerpt
                      {conflicts.length > 1 ? 's' : ''} excluded from the project. Remove these links or generate
                      another version.
                    </span>
                    <button
                      className="ws-btn"
                      onClick={() =>
                        revise(
                          {
                            sections: current.outline.sections.map((s) => ({
                              ...s,
                              sourceIds: s.sourceIds.filter((id) => !conflicts.includes(id)),
                            })),
                          },
                          {
                            ...current.position,
                            undo: {
                              outline: current.outline,
                              selected: current.position.selected ?? root!.id,
                              label: 'link removal',
                            },
                          },
                        )
                      }
                    >
                      Remove excluded links
                    </button>
                  </div>
                )}
                <DraftEditor
                  key={current.id}
                  position={current.position}
                  sources={current.sources}
                  outline={current.outline}
                  change={revise}
                />
              </>
            )}
            {view === 'install' && current && root && (
              <fieldset disabled={busy} className="dialog-stack approval-review">
                <div className="install-summary">
                  <small>
                    Version {index + 1}
                    {edited ? ' · Edited' : ''} · {destination(current.model)}
                  </small>
                  <h3>{root.title}</h3>
                  <p>{root.purpose}</p>
                  <p>
                    {size} · {tasks} {tasks === 1 ? 'unmarked task' : 'unmarked tasks'}. Claims and hypotheses
                    remain unverified.
                  </p>
                </div>
                {location}
                <FileSummary files={current.files} notes={current.notes} outline={current.outline} />
                {(current.files.length > 0 || current.notes.some((n) => n.keep || n.included)) && (
                  <label className="ws-choice approve-notes">
                    <input
                      type="checkbox"
                      checked={confirmed === current}
                      disabled={!folder.trim() || !!conflicts.length}
                      onChange={(e) => confirm(e.target.checked ? current : undefined)}
                    />
                    I reviewed the outline and which sources will be saved
                  </label>
                )}
                <p>
                  Approval saves this version locally and discards the alternatives. It starts no tasks and makes no
                  further model request.
                </p>
              </fieldset>
            )}
          </div>
          <footer className="setup-footer">
            {error && (
              <p role="alert" tabIndex={0}>
                {error}
                {view === 'install' && ' Your draft is still here.'}
              </p>
            )}
            {message && <p role="status">{message}</p>}
            <div className="brief-actions">
              <div className="setup-consequence">
                <strong title={view === 'install' ? folder : summary}>
                  {view === 'install' ? <bdi dir="ltr">{folder.trim() || 'Choose a project folder'}</bdi> : summary}
                </strong>
                <small aria-live="polite">
                  {calls} {calls === 1 ? 'launch' : 'launches'} ·{' '}
                  {stopping
                    ? 'Canceling…'
                    : running
                      ? 'Generating…'
                      : view === 'install'
                        ? 'Save locally only'
                        : 'No project saved yet'}
                </small>
              </div>
              {running ? (
                <button className="ws-btn" disabled={stopping} onClick={cancel}>
                  <LoaderCircle aria-hidden className="spin" /> Cancel generation
                </button>
              ) : (
                <>
                  {view === 'edit' && current && (
                    <button
                      className="ws-btn danger quiet"
                      disabled={busy}
                      onClick={() => (current.edited ? setLeave('discard') : discard())}
                    >
                      Discard draft
                    </button>
                  )}
                  {view === 'brief' && (
                    <button className="ws-btn" disabled={busy} onClick={dismiss}>
                      Cancel
                    </button>
                  )}
                  {(view === 'preview' || view === 'edit') && (
                    <button className="ws-btn" disabled={busy} onClick={back}>
                      <ArrowLeft aria-hidden /> Back to brief
                    </button>
                  )}
                  {view === 'install' && (
                    <button className="ws-btn" disabled={busy} onClick={dismiss}>
                      <ArrowLeft aria-hidden /> Back to draft
                    </button>
                  )}
                  {view === 'brief' && (
                    <button
                      className="ws-btn primary"
                      disabled={busy || !!blocked || invalid || !title.trim() || !question.trim()}
                      onClick={review}
                    >
                      Preview request <ArrowRight aria-hidden />
                    </button>
                  )}
                  {view === 'preview' && (
                    <button className="ws-btn primary" disabled={busy} onClick={generate}>
                      {versions.length ? 'Regenerate draft' : 'Generate draft'}
                    </button>
                  )}
                  {view === 'edit' && current && (
                    <button
                      className="ws-btn primary"
                      disabled={busy || !!conflicts.length}
                      onClick={() => {
                        fail('')
                        confirm(undefined)
                        setView('install')
                      }}
                    >
                      Review installation <ArrowRight aria-hidden />
                    </button>
                  )}
                  {view === 'install' && current && (
                    <button
                      className="ws-btn primary"
                      disabled={busy || !folder.trim() || !!needsConfirmation || !!conflicts.length}
                      onClick={approve}
                    >
                      Approve project
                    </button>
                  )}
                </>
              )}
            </div>
          </footer>
        </div>
      </Modal>
      {leave && (
        <Modal
          title={
            leave === 'manual'
              ? 'Return to manual creation?'
              : leave === 'discard'
                ? 'Discard this version?'
                : 'Discard this brief?'
          }
          close={() => setLeave(undefined)}
        >
          <div className="dialog-stack">
            <p>
              {leave === 'close'
                ? 'The brief and all draft versions will be lost.'
                : leave === 'manual'
                  ? 'Keep the name, question, folder and files marked Keep in project. All other material and draft versions will be lost.'
                  : 'All edits to this version will be lost. The brief and other versions will remain.'}
            </p>
            <div className="ws-actions">
              <button
                className="ws-btn danger"
                onClick={() =>
                  leave === 'close' ? close() : leave === 'discard' ? discard() : manual(manualFields)
                }
              >
                {leave === 'close' ? 'Discard all' : leave === 'discard' ? 'Discard version' : 'Continue manually'}
              </button>
              <button className="ws-btn primary" data-focus onClick={() => setLeave(undefined)}>
                Keep editing
              </button>
            </div>
          </div>
        </Modal>
      )}
    </>
  )
}
