import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, FolderOpen, LoaderCircle, Plus, X } from 'lucide-react'
import { Capacity } from './Usage'
import { Modal } from './Dialogs'
import { DraftEditor } from './DraftEditor'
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
import { asSource, inspectFolder } from './ProjectSources'
import { BriefFiles, FileSummary, projectMaterial, unsavedLinks } from './AssistedFiles'
import './assisted-project.css'

type Fields = { title: string; question: string; folder: string; sources?: ProjectSource[] }
type ExcerptInput = Excerpt & { included: boolean }
type Version = {
  id: string
  model: string
  outline: Outline
  sources: Excerpt[]
  files: FileChoice[]
  request: string
}
type Props = {
  initial: Fields
  opened: (project: Project) => void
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
  const [excerpts, setExcerpts] = useState<ExcerptInput[]>([])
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
  const [view, setView] = useState<'brief' | 'preview' | 'edit'>('brief')
  const [error, fail] = useState('')
  const [busy, setBusy] = useState(false)
  const [running, setRunning] = useState(false)
  const [calls, setCalls] = useState(0)
  const [leave, setLeave] = useState<'close' | 'manual'>()
  const pending = useRef<string | undefined>(undefined)
  const installed = useProviders()
  const tokens = useRef(new Set<string>())
  const saving = useRef(false)
  const current = versions[index]
  const conflicts = current ? unsavedLinks(current.files, current.outline) : []
  const needsConfirmation = current?.files.length && current !== confirmed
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
  const sources = excerpts
    .filter((s) => s.included && s.title.trim() && s.text.trim())
    .map(({ id, title, text, kind }) => ({ id, title, text, kind }))
  const omitted = excerpts.filter((s) => !sources.some((e) => e.id === s.id))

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
    if (preview) release(preview.id)
    fail('')
    setPreview(undefined)
    setView('brief')
  }
  function editExcerpt(id: string, patch: Partial<ExcerptInput>) {
    setExcerpts(excerpts.map((s) => (s.id === id ? { ...s, ...patch } : s)))
  }

  async function pick(paths?: string[]) {
    if (busy || running || view !== 'brief') return
    setBusy(true)
    fail('')
    try {
      list(await inspectFolder(paths))
    } catch (e) {
      fail(String(e))
    } finally {
      setBusy(false)
    }
  }
  function revise(outline: Outline) {
    setVersions(versions.map((v, i) => (i === index ? { ...v, outline } : v)))
    fail('')
  }

  async function review() {
    if (blocked || busy) return
    setBusy(true)
    fail('')
    try {
      const request = await desktop.previewDraft(
        {
          title: title.trim(),
          question: question.trim(),
          contribution,
          constraints,
          sources,
          fileSources: files.filter((f) => f.keep || f.include),
          inherit: !chosen,
        },
        model,
        scenario,
      )
      tokens.current.add(request.id)
      setPreview(request)
      setView('preview')
    } catch (reason) {
      fail(String(reason))
    } finally {
      setBusy(false)
    }
  }

  async function generate() {
    if (!preview || pending.current || running) return
    const { id } = preview
    pending.current = id
    setRunning(true)
    fail('')
    try {
      const result = await desktop.generateDraft(id)
      if (result.launched) setCalls((n) => n + 1)
      if (pending.current !== id) return
      if ('message' in result) throw new Error(result.message)
      const available = [...sources, ...files.filter((f) => f.keep).map(projectMaterial)]
      setVersions([
        ...versions,
        {
          id,
          outline: result.outline,
          sources: available,
          model: preview.model,
          files,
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
      if (pending.current !== id) setView('brief')
      pending.current = undefined
      setPreview(undefined)
      setRunning(false)
    }
  }

  function cancel() {
    if (!pending.current) return
    const id = pending.current
    pending.current = undefined
    release(id)
  }

  async function approve() {
    if (!current || saving.current || conflicts.length || needsConfirmation) return
    saving.current = true
    setBusy(true)
    fail('')
    try {
      opened(await desktop.approveDraft(current.id, folder.trim(), current.outline))
    } catch (reason) {
      fail(String(reason))
    } finally {
      saving.current = false
      setBusy(false)
    }
  }

  if (rows)
    return (
      <FileSelection
        rows={rows}
        forProject
        close={() => list(undefined)}
        attach={(picked) => {
          changeFiles([...files, ...picked.map((p) => ({ source: asSource(p), include: false, keep: true }))])
          list(undefined)
        }}
      />
    )

  const location = (
    <div className="ws-field">
      <label htmlFor="assisted-folder">Project folder</label>
      <div className="ws-row">
        <input id="assisted-folder" value={folder} onChange={(e) => setFolder(e.target.value)} />
        <button
          className="ws-btn"
          type="button"
          onClick={async () => {
            setBusy(true)
            try {
              const selected = await desktop.chooseFolder()
              if (selected) setFolder(selected)
            } catch (reason) {
              fail(String(reason))
            } finally {
              setBusy(false)
            }
          }}
        >
          <FolderOpen /> Browse
        </button>
      </div>
    </div>
  )

  return (
    <Modal
      title={
        view === 'edit'
          ? 'Review project draft'
          : view === 'preview'
            ? 'Review initialization request'
            : 'New project'
      }
      close={
        busy || running
          ? undefined
          : () => (leave ? setLeave(undefined) : dirty ? setLeave('close') : close())
      }
    >
      <div className="dialog-stack assisted" data-draft-calls={calls} data-busy={busy} data-unsaved={dirty}>
        {leave ? (
          <>
            <p>
              {leave === 'close'
                ? 'Discard this brief and all draft versions?'
                : 'Return to manual creation? Keep the name, question, folder and files marked Keep in project. Discard the rest of the brief and versions.'}
            </p>
            <div className="ws-actions">
              <button className="ws-btn" onClick={() => (leave === 'close' ? close() : manual(manualFields))}>
                {leave === 'close' ? 'Discard all' : 'Continue manually'}
              </button>
              <button className="ws-btn primary" onClick={() => setLeave(undefined)}>
                Keep editing
              </button>
            </div>
          </>
        ) : (
          <>
            {view === 'brief' && (
              <fieldset disabled={busy} className="dialog-stack">
                <div className="ws-row">
                  <div className="creation-mode">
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
                  <strong>
                    Supporting excerpts · {sources.length + files.filter((f) => f.include).length} included
                  </strong>
                  <button
                    className="ws-btn"
                    onClick={() =>
                      setExcerpts([
                        ...excerpts,
                        { id: crypto.randomUUID(), title: '', text: '', kind: 'Note', included: false },
                      ])
                    }
                  >
                    <Plus /> Add excerpt
                  </button>
                </div>
                {excerpts.map((s, i) => {
                  const name = 'Excerpt ' + (i + 1)
                  return (
                    <div key={s.id} className="brief-excerpt">
                      <div className="ws-row">
                        <label className="ws-choice">
                          <input
                            type="checkbox"
                            checked={s.included}
                            onChange={(e) => editExcerpt(s.id, { included: e.target.checked })}
                          />
                          Include excerpt {i + 1}
                        </label>
                        <button
                          className="ws-icon"
                          aria-label={'Remove excerpt ' + (i + 1)}
                          title={'Remove excerpt ' + (i + 1)}
                          onClick={() => setExcerpts(excerpts.filter((e) => e.id !== s.id))}
                        >
                          <X />
                        </button>
                      </div>
                      <div className="brief-inputs">
                        <label className="ws-field">
                          {name} title
                          <input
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
                          <textarea
                            value={s.text}
                            onChange={(e) => editExcerpt(s.id, { text: e.target.value })}
                          />
                        </label>
                      </div>
                    </div>
                  )
                })}
                <BriefFiles files={files} change={changeFiles} pick={pick} disabled={busy || !!leave} />
                <div className="sim-editor">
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
                <Capacity text={preview.text} models={[preview.model]} providers={installed} />
                <strong>{destination(preview.model)} · One launch</strong>
                <p>
                  {isSimulated(preview.model)
                    ? 'Local simulation. No external request.'
                    : preview.model.startsWith('local:')
                      ? 'Only this loopback server receives the request. Use a server you trust.'
                      : 'This hosted request can consume credits. Model access is unverified.'}{' '}
                  Text only. No tools or files.
                </p>
                <label className="ws-field">
                  Initialization request
                  <textarea readOnly rows={15} value={preview.text} />
                </label>
                <FileSummary files={files} />
              </>
            )}
            {view !== 'edit' && !!omitted.length && (
              <div className="brief-omitted">
                <strong>Omitted from the request</strong>
                {omitted.map((s) => (
                  <div key={s.id}>
                    {s.title || 'Untitled excerpt'} · {s.included ? 'Missing title or text' : 'Not selected'}
                  </div>
                ))}
              </div>
            )}
            {view === 'edit' && current && (
              <fieldset className="dialog-stack" disabled={busy}>
                <div className="ws-row">
                  <strong>{destination(current.model)} · Proposed outline</strong>
                  {versions.length > 1 && (
                    <label className="ws-field brief-version">
                      Draft version
                      <select
                        value={index}
                        onChange={(e) => {
                          select(Number(e.target.value))
                          fail('')
                        }}
                      >
                        {versions.map((v, i) => (
                          <option key={v.id} value={i}>
                            Version {i + 1}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>
                <details>
                  <summary>Original request for this version</summary>
                  <textarea
                    rows={8}
                    readOnly
                    aria-label="Original initialization request"
                    value={current.request}
                  />
                </details>
                <FileSummary files={current.files} outline={current.outline} />
                <small>
                  Proposed claims and hypotheses are unverified. Check the evidence and edit the outline
                  before approving.
                </small>
                {!!conflicts.length && (
                  <div role="alert">
                    The outline links to {conflicts.length} file excerpt(s) excluded from the project. Remove
                    these links or regenerate with different file choices.
                    <button
                      className="ws-btn"
                      onClick={() =>
                        revise({
                          sections: current.outline.sections.map((s) => ({
                            ...s,
                            sourceIds: s.sourceIds.filter((id) => !conflicts.includes(id)),
                          })),
                        })
                      }
                    >
                      Remove excluded links
                    </button>
                  </div>
                )}
                <DraftEditor
                  key={current.id}
                  sources={current.sources}
                  outline={current.outline}
                  change={revise}
                />
                {location}
                {!!current.files.length && (
                  <label className="ws-choice">
                    <input
                      type="checkbox"
                      checked={confirmed === current}
                      disabled={!!conflicts.length}
                      onChange={(e) => confirm(e.target.checked ? current : undefined)}
                    />
                    I reviewed the outline and which file notes will be saved
                  </label>
                )}
              </fieldset>
            )}
            {error && <p role="alert">{error}</p>}
            <div className="ws-actions brief-actions">
              <small aria-live="polite">
                {calls} {calls === 1 ? 'launch' : 'launches'} ·{' '}
                {running ? 'Generating…' : 'No project saved yet'}
              </small>
              {running ? (
                <button className="ws-btn" onClick={cancel}>
                  <LoaderCircle className="spin" /> Cancel generation
                </button>
              ) : (
                <>
                  {view !== 'brief' && (
                    <button className="ws-btn" disabled={busy} onClick={back}>
                      <ArrowLeft /> Back to brief
                    </button>
                  )}
                  {view === 'brief' && (
                    <button
                      className="ws-btn primary"
                      disabled={busy || !!blocked || !title.trim() || !question.trim()}
                      onClick={review}
                    >
                      Preview request <ArrowRight />
                    </button>
                  )}
                  {view === 'preview' && (
                    <button className="ws-btn primary" onClick={generate}>
                      {versions.length ? 'Regenerate draft' : 'Generate draft'}
                    </button>
                  )}
                  {view === 'edit' && current && (
                    <>
                      <button
                        className="ws-btn"
                        disabled={busy}
                        onClick={() => {
                          release(current.id)
                          setVersions(versions.filter((v) => v !== current))
                          select(0)
                          back()
                        }}
                      >
                        Discard draft
                      </button>
                      <button
                        className="ws-btn primary"
                        disabled={busy || !folder.trim() || !!needsConfirmation || !!conflicts.length}
                        onClick={approve}
                      >
                        Approve project
                      </button>
                    </>
                  )}
                </>
              )}
            </div>
          </>
        )}
      </div>
    </Modal>
  )
}
