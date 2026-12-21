import { useLayoutEffect, useRef, useState } from 'react'
import { Check, Copy, FolderOpen, LoaderCircle, TriangleAlert } from 'lucide-react'
import { PathField } from './PathField'
import { Modal } from './Dialogs'
import { desktop, type BackupReport, type Preview, type Project } from './platform/desktop'

const labels = {
  import: 'Import project',
  export: 'Export JSON',
  backup: 'Back up project',
  restore: 'Restore backup',
}
export type FileAction = keyof typeof labels

export function RevealLocation({
  id,
  path,
  kind,
}: {
  id: string
  path: string
  kind: 'project' | 'backup' | 'export'
}) {
  const [busy, setBusy] = useState(false)
  const [error, fail] = useState('')
  const [copied, mark] = useState(false)
  async function act(copy: boolean) {
    if (busy) return
    setBusy(true)
    fail('')
    mark(false)
    try {
      if (copy) {
        await navigator.clipboard.writeText(path)
        mark(true)
      } else await desktop.reveal(id, path, kind)
    } catch (reason) {
      fail(copy ? 'Could not copy the path. Select the location above and copy it manually.' : String(reason))
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <div className="ws-quote location-path" tabIndex={0}>
        <bdi dir="ltr">{path}</bdi>
      </div>
      <div className="location-actions" data-busy={busy}>
        <button type="button" className="ws-btn" disabled={busy} onClick={() => act(false)}>
          <FolderOpen aria-hidden /> {kind === 'export' ? 'Show in folder' : 'Open folder'}
        </button>
        <button type="button" className="ws-btn" disabled={busy} onClick={() => act(true)}>
          <Copy aria-hidden /> Copy path
        </button>
        {copied && <span role="status">Path copied</span>}
      </div>
      {error && <p role="alert">{error}</p>}
    </>
  )
}

export type Arrival = { kind: 'import' | 'restore'; source: string } | { kind: 'create'; notes: number }

export const arrived = { import: 'Project imported', restore: 'Backup restored', create: 'Project created' }

export function ProjectReceipt({
  project,
  arrival,
  close,
}: {
  project: Project
  arrival: Arrival
  close: () => void
}) {
  return (
    <Modal title={arrived[arrival.kind]} close={close}>
      <div className="file-task file-report">
        <div className="file-scroll dialog-stack">
          <div className="report-heading">
            <Check aria-hidden /> <strong>{project.title}</strong>
          </div>
          {arrival.kind === 'create' ? (
            <p>
              Saved locally · {arrival.notes} {arrival.notes === 1 ? 'source note' : 'source notes'}
            </p>
          ) : (
            <div className="ws-field">
              {arrival.kind === 'import' ? 'Original JSON' : 'Original backup folder'}
              <bdi dir="ltr" className="location-path">
                {arrival.source}
              </bdi>
            </div>
          )}
          <div className="ws-field">
            {arrival.kind === 'create' ? 'Project folder' : 'Independent project folder'}
            <RevealLocation id={project.id} path={project.folder} kind="project" />
          </div>
          {arrival.kind !== 'create' && (
            <p>The original is unchanged. Check linked files before using them on this computer.</p>
          )}
        </div>
        <div className="file-footer">
          <div className="ws-actions">
            <button className="ws-btn primary" onClick={close}>
              Back to project
            </button>
          </div>
        </div>
      </div>
    </Modal>
  )
}

function FileExceptions({ title, paths }: { title: string; paths: string[] }) {
  if (!paths.length) return null
  return (
    <section className="file-exceptions">
      <h3>
        <TriangleAlert aria-hidden /> {title} ({paths.length})
      </h3>
      <ul>
        {paths.map((path) => (
          <li key={path}>
            <bdi dir="ltr">{path}</bdi>
          </li>
        ))}
      </ul>
    </section>
  )
}

export function ProjectFiles({
  mode,
  active,
  opened,
  close,
}: {
  mode: FileAction
  active?: Project
  opened: (project: Project, arrival: Arrival) => void
  close: () => void
}) {
  const [source, setSource] = useState('')
  const [target, setTarget] = useState('')
  const [options, setOptions] = useState<Preview[]>([])
  const [index, select] = useState(0)
  const [report, setReport] = useState<BackupReport>()
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState('')
  const running = useRef(false)
  const [submitting, setSubmitting] = useState(false)
  const form = useRef<HTMLFormElement>(null)
  const selected = options[index]
  const preview = mode === 'import' && !selected
  const destination = mode === 'export' ? 'New JSON file' : 'Destination folder'
  const original = mode === 'import' ? 'Project or workspace JSON' : 'Backup folder'
  const verb = preview ? 'Preview import' : labels[mode]
  const ready = ((mode !== 'import' && mode !== 'restore') || !!source.trim()) && (preview || !!target.trim())

  async function run(action: () => Promise<void>) {
    if (running.current) return
    running.current = true
    setSubmitting(action === submit)
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      running.current = false
      setSubmitting(false)
      setBusy(false)
    }
  }

  useLayoutEffect(() => {
    if (options.length) form.current?.querySelector('select')?.focus()
  }, [options])

  function changeSource(path: string) {
    setError('')
    setSource(path)
    if (mode === 'import') {
      setOptions([])
      setTarget('')
      select(0)
    }
  }

  async function submit() {
    const path = target.trim()
    const from = source.trim()
    if (preview) {
      const choices = await desktop.preview(from)
      if (!choices.length) throw new Error('No projects found in this file. Choose a different JSON file.')
      setOptions(choices)
      select(0)
    } else if (mode === 'import') {
      opened(await desktop.import(from, selected.digest, path), { kind: mode, source: from })
    } else if (mode === 'restore') {
      opened(await desktop.restore(from, path), { kind: mode, source: from })
    } else if (active) {
      if (mode === 'export') await desktop.export(active.id, path)
      else setReport(await desktop.backup(active.id, path))
      setDone(true)
    }
  }

  return (
    <Modal title={labels[mode]} close={busy ? undefined : close}>
      {done && active ? (
        <div className="file-task file-report">
          <div className="file-scroll dialog-stack" tabIndex={0} autoFocus>
            <div>
              <strong className="report-heading" role="status">
                <Check aria-hidden /> {report ? 'Backup created' : 'Project exported'}
              </strong>
              <p>
                {active.title}
                {report && <> · Managed files copied · {report.files}</>}
              </p>
            </div>
            <div className="ws-field">
              {report ? 'Backup folder' : 'Exported JSON file'}
              <RevealLocation id={active.id} path={target.trim()} kind={report ? 'backup' : 'export'} />
            </div>
            {report && (
              <>
                <FileExceptions title="Missing managed files" paths={report.missing} />
                <FileExceptions title="External files need a separate backup" paths={report.external} />
              </>
            )}
            <div className="ws-field">
              Original project folder
              <bdi dir="ltr" className="location-path">
                {active.folder}
              </bdi>
            </div>
          </div>
          <div className="file-footer">
            <div className="ws-actions">
              <button className="ws-btn primary" onClick={close}>
                Done
              </button>
            </div>
          </div>
        </div>
      ) : (
        <form
          ref={form}
          className="file-task"
          data-busy={busy}
          onSubmit={(e) => {
            e.preventDefault()
            if (ready) void run(submit)
          }}
        >
          <div className="file-scroll">
            <fieldset className="dialog-stack" disabled={busy}>
              {(mode === 'import' || mode === 'restore') && (
                <PathField
                  label={original}
                  value={source}
                  change={changeSource}
                  run={run}
                  busy={busy}
                  focus
                  pick={mode === 'import' ? desktop.chooseSource : desktop.chooseFolder}
                  hint={preview ? 'Choose a JSON file to see its projects before importing.' : undefined}
                />
              )}
              {selected && (
                <div className="ws-field">
                  <label htmlFor="import-selection">Project to import</label>
                  <select
                    id="import-selection"
                    value={index}
                    onChange={(e) => {
                      select(Number(e.target.value))
                      setError('')
                      setTarget('')
                    }}
                  >
                    {options.map((choice, i) => (
                      <option key={i} value={i}>
                        {choice.title}
                        {options.some((o, j) => i !== j && o.title === choice.title) ? ' · ' + (i + 1) : ''}
                      </option>
                    ))}
                  </select>
                  <div className="file-summary">
                    <p>{selected.root}</p>
                    <small>
                      {selected.sections} sections · {selected.evidence} evidence items · {selected.tasks} tasks ·{' '}
                      {selected.links} links
                    </small>
                  </div>
                </div>
              )}
              {(mode === 'export' || mode === 'backup') && active && (
                <div className="ws-field">
                  <strong>{active.title}</strong>
                  <bdi dir="ltr" className="location-path">
                    {active.folder}
                  </bdi>
                  <p>
                    {mode === 'export'
                      ? 'Includes kept project text. JSON omits private conversations, run history and attachment files. Use a backup to preserve those records.'
                      : 'Copies project records, private conversations, run history and managed files. Back up linked external files separately.'}
                  </p>
                </div>
              )}
              {!preview && (
                <PathField
                  label={destination}
                  value={target}
                  change={(path) => {
                    setError('')
                    setTarget(path)
                  }}
                  run={run}
                  busy={busy}
                  focus={mode === 'backup' || mode === 'export'}
                  pick={mode === 'export' ? desktop.chooseExport : desktop.chooseFolder}
                  hint={
                    mode === 'export'
                      ? 'Choose an unused file name.'
                      : mode === 'backup'
                        ? 'Choose a separate empty folder.'
                        : 'Choose an empty folder for this independent copy.'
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
            <div className="ws-actions">
              <button type="button" className="ws-btn" disabled={busy} onClick={close}>
                Cancel
              </button>
              <button className="ws-btn primary" disabled={!ready || busy}>
                {submitting && <LoaderCircle aria-hidden className="spin" />}
                {verb}
              </button>
            </div>
          </div>
        </form>
      )}
    </Modal>
  )
}
