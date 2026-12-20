import { useState } from 'react'
import { Check, Copy, FolderOpen, LoaderCircle } from 'lucide-react'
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
      <div className="ws-quote">
        <bdi dir="ltr">{path}</bdi>
      </div>
      <div className="location-actions">
        <button type="button" className="ws-btn" disabled={busy} onClick={() => act(false)}>
          <FolderOpen /> {kind === 'export' ? 'Show in folder' : 'Open folder'}
        </button>
        <button type="button" className="ws-btn" disabled={busy} onClick={() => act(true)}>
          <Copy /> Copy path
        </button>
        {copied && <span role="status">Path copied</span>}
      </div>
      {error && <p role="alert">{error}</p>}
    </>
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
  opened: (project: Project) => void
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
  const selected = options[index]
  const preview = mode === 'import' && !selected

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setBusy(false)
    }
  }
  function pathField(
    label: string,
    value: string,
    set: (value: string) => void,
    pick: () => Promise<string | null>,
    focus = false,
  ) {
    return (
      <div className="ws-field">
        <label htmlFor={label.replaceAll(' ', '-')}>{label}</label>
        <div className="ws-row">
          <input
            id={label.replaceAll(' ', '-')}
            data-focus={focus || undefined}
            required
            value={value}
            onChange={(e) => set(e.target.value)}
          />
          <button
            type="button"
            className="ws-btn"
            aria-label={'Browse for ' + label}
            onClick={() =>
              run(async () => {
                const path = await pick()
                if (path) set(path)
              })
            }
          >
            <FolderOpen /> Browse
          </button>
        </div>
      </div>
    )
  }
  async function submit() {
    const path = target.trim()
    if (preview) {
      setOptions(await desktop.preview(source.trim()))
      select(0)
    } else if (mode === 'import') {
      opened(await desktop.import(source.trim(), selected.digest, path))
    } else if (mode === 'restore') {
      opened(await desktop.restore(source.trim(), path))
    } else if (active) {
      if (mode === 'export') await desktop.export(active.id, path)
      else setReport(await desktop.backup(active.id, path))
      setDone(true)
    }
  }
  return (
    <Modal
      title={labels[mode]}
      close={() => {
        if (!busy) close()
      }}
    >
      {done ? (
        <div className="dialog-stack file-report">
          <strong role="status">
            <Check /> {report ? 'Backup created' : 'Project exported'}
          </strong>
          {active && (
            <RevealLocation id={active.id} path={target.trim()} kind={report ? 'backup' : 'export'} />
          )}
          {report && (
            <>
              <span>Managed files copied · {report.files}</span>
              {report.external.length > 0 && (
                <div>
                  External files need a separate backup.
                  <ul>
                    {report.external.map((path) => (
                      <li key={path}>{path}</li>
                    ))}
                  </ul>
                </div>
              )}
              {report.missing.length > 0 && (
                <div>
                  Missing managed files
                  <ul>
                    {report.missing.map((path) => (
                      <li key={path}>{path}</li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
          <div className="ws-actions">
            <button className="ws-btn primary" onClick={close}>
              Done
            </button>
          </div>
        </div>
      ) : (
        <form
          data-busy={busy}
          onSubmit={(e) => {
            e.preventDefault()
            if (!busy) void run(submit)
          }}
        >
          <fieldset className="dialog-stack" disabled={busy}>
            {mode === 'import' &&
              pathField(
                'Project or workspace JSON',
                source,
                (path) => {
                  setSource(path)
                  setOptions([])
                },
                desktop.chooseSource,
                true,
              )}
            {mode === 'restore' && pathField('Backup folder', source, setSource, desktop.chooseFolder, true)}
            {selected && (
              <>
                <label className="ws-field">
                  Project to import
                  <select value={index} onChange={(e) => select(Number(e.target.value))}>
                    {options.map((choice, i) => (
                      <option key={i} value={i}>
                        {choice.title}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="ws-quote">{selected.root}</div>
                <small>
                  {selected.sections} sections · {selected.evidence} evidence items · {selected.tasks} tasks ·{' '}
                  {selected.links} links
                </small>
              </>
            )}
            {mode === 'export' || mode === 'backup' ? (
              <p>
                <strong>{active?.title}</strong>
                <br />
                {mode === 'export'
                  ? 'Includes kept project text. JSON omits private conversations, run history and attachment files. Use a backup to preserve those records.'
                  : 'Copy project records, private conversations, run history and managed files to a separate empty folder.'}
              </p>
            ) : (
              !preview && <small>Choose an empty folder for this independent copy.</small>
            )}
            {!preview &&
              (mode === 'export'
                ? pathField('New JSON file', target, setTarget, desktop.chooseExport, true)
                : pathField(
                    'Destination folder',
                    target,
                    setTarget,
                    desktop.chooseFolder,
                    mode === 'backup',
                  ))}
            {error && <p role="alert">{error}</p>}
            <div className="ws-actions">
              <button type="button" className="ws-btn" onClick={close}>
                Cancel
              </button>
              <button className="ws-btn primary">
                {busy && <LoaderCircle className="spin" />}
                {preview ? 'Preview import' : labels[mode]}
              </button>
            </div>
          </fieldset>
        </form>
      )}
    </Modal>
  )
}
