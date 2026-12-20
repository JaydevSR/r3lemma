import { useEffect, useRef, useState, type FormEvent } from 'react'
import { FolderOpen, RefreshCw } from 'lucide-react'
import { desktop, type FileState } from './platform/desktop'
import { now, uid } from './model'
import type { FileVersion, Item, Project } from './model'
import './input-versions.css'

type Edit = (fn: (node: Item, project: Project) => void, description?: string) => void
type State = 'checking' | 'matching' | 'changed' | 'unavailable' | 'unverified'
const labels: Record<State, string> = {
  checking: 'Checking…',
  matching: 'Matches current file',
  changed: 'Changed since recorded',
  unavailable: 'File unavailable',
  unverified: 'Unverified',
}
const short = (digest: string) => digest.slice(0, 12)
const describe = (v: FileVersion) => `${v.path} · SHA-256 ${v.sha256}`
const when = (value: string) =>
  value
    ? new Date(value).toLocaleString(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
      })
    : 'unknown time'
const isInput = (item: Item) => item.kind === 'Data' || item.kind === 'Code'
const message = (reason: unknown) => (reason instanceof Error ? reason.message : String(reason))

// Desktop only. Shows recorded versions on code and data items and the explicit
// per-finding version choices on results. Files are hashed, never executed or sent.
export function InputVersions({ project, item, edit }: { project: Project; item: Item; edit: Edit }) {
  const [files, setFiles] = useState<Map<string, FileState>>()
  const [path, setPath] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [checkNumber, requestCheck] = useState(0)
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const finding = item.kind === 'Result'
  const find = (id: string) => project.items.find((n) => n.id === id)
  const linked = project.links.flatMap((l) =>
    l.from === item.id ? [l.to] : l.to === item.id ? [l.from] : [],
  )
  const pins = item.inputVersions ?? []
  const rows = finding
    ? [
        ...new Set([...linked.filter((id) => find(id) && isInput(find(id)!)), ...pins.map((p) => p.itemId)]),
      ].map((id) => {
        const input = find(id)
        const pin = pins.find((p) => p.itemId === id)
        return {
          id,
          input,
          pin,
          version: input?.versions?.find((v) => v.id === pin?.versionId),
        }
      })
    : []
  const versions = finding ? rows.flatMap((r) => (r.version ? [r.version] : [])) : (item.versions ?? [])
  const key = JSON.stringify([...new Set(versions.map((v) => v.path))].sort())
  useEffect(() => {
    let active = true
    const paths: string[] = JSON.parse(key)
    setError('')
    setFiles(undefined)
    if (paths.length)
      desktop.checkInputs(project.id, paths).then(
        (states) => {
          if (active) setFiles(new Map(states.map((s) => [s.path, s])))
        },
        (reason) => {
          if (!active) return
          setFiles(new Map())
          setError(message(reason))
        },
      )
    return () => {
      active = false
    }
  }, [project.id, key, checkNumber])

  function state(v?: FileVersion): State {
    if (!v) return 'unverified'
    const file = files?.get(v.path)
    if (!file) return files ? 'unverified' : 'checking'
    if (file.state === 'unchecked') return 'unverified'
    if (file.state === 'missing') return 'unavailable'
    return file.sha256 === v.sha256 ? 'matching' : 'changed'
  }

  async function record(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const v: FileVersion = {
        id: uid(),
        ...(await desktop.recordInput(project.id, path.trim())),
      }
      if (!mounted.current) return
      edit(
        (node) => {
          node.versions = [...(node.versions ?? []), v]
        },
        `Recorded file version ${describe(v)}${v.revision ? ' · Git ' + v.revision.slice(0, 10) : ''}.`,
      )
      setPath('')
      requestCheck((n) => n + 1)
    } catch (reason) {
      setError(message(reason))
    } finally {
      setBusy(false)
    }
  }

  function chooseVersion(input: Item, v: FileVersion, previous?: FileVersion) {
    edit(
      (node) => {
        node.inputVersions = [
          ...(node.inputVersions ?? []).filter((p) => p.itemId !== input.id),
          { itemId: input.id, versionId: v.id, pinned: now() },
        ]
      },
      `Input “${input.title}” now uses ${describe(v)} recorded ${when(v.recorded)}. ` +
        (previous
          ? `Previously ${describe(previous)} recorded ${when(previous.recorded)}.`
          : 'Previously no recorded version.'),
    )
  }

  function details(v: FileVersion, s: State) {
    return (
      <>
        <small>
          {v.path} · {v.size} bytes · modified {when(v.modified)} · recorded {when(v.recorded)}
        </small>
        <small>
          SHA-256 <code title={v.sha256}>{short(v.sha256)}</code> ·{' '}
          {v.revision ? (
            <span title={v.revision}>Git {v.revision.slice(0, 10)}</span>
          ) : (
            'No verified Git revision'
          )}
        </small>
        {s === 'unverified' && (
          <small>Not checked on this computer. Record the file again here to check it.</small>
        )}
      </>
    )
  }

  function badge(s: State) {
    return <span className={'iv-state iv-' + s}>{labels[s]}</span>
  }

  const refresh = (
    <button
      type="button"
      className="ins-text"
      onClick={() => {
        requestCheck((n) => n + 1)
        window.dispatchEvent(new Event('check-inputs'))
      }}
    >
      <RefreshCw size={14} /> Check files
    </button>
  )

  if (finding) {
    const flagged = rows.filter(
      (r) => r.pin && ['changed', 'unavailable'].includes(r.version ? state(r.version) : 'unavailable'),
    ).length
    return (
      <section className="ins-block iv" aria-label="Recorded inputs">
        <div className="ins-between">
          <h3>
            Recorded inputs{' '}
            {flagged > 0 && (
              <small className="iv-flag">{flagged === 1 ? '1 needs review' : flagged + ' need review'}</small>
            )}
          </h3>
          {rows.length > 0 && refresh}
        </div>
        {!rows.length && <p className="ins-muted">Link a dataset or calculation to trace this finding.</p>}
        {rows.map(({ id, input, pin, version }) => {
          const s = !pin ? 'unverified' : version ? state(version) : 'unavailable'
          const latest = input?.versions?.at(-1)
          const earlier = input?.versions
            ?.slice(0, -1)
            .reverse()
            .filter((v) => v.id !== pin?.versionId)
          return (
            <article
              key={id}
              className="iv-version"
              data-state={s}
              aria-label={'Input ' + (input?.title ?? id)}
            >
              <div className="ins-between">
                <strong>{input?.title ?? 'Removed input'}</strong>
                {badge(s)}
              </div>
              {version ? (
                details(version, s)
              ) : (
                <small>
                  {pin
                    ? 'The selected version is no longer recorded.'
                    : 'No version selected. A text description is not a verified file or proof that it ran.'}
                </small>
              )}
              {input && latest && latest.id !== pin?.versionId && (
                <button
                  className="ins-text"
                  aria-label={`Use version ${short(latest.sha256)} of ${input.title}`}
                  onClick={() => chooseVersion(input, latest, version)}
                >
                  {pin ? 'Use newer version' : 'Use recorded version'} {short(latest.sha256)}
                </button>
              )}
              {input && !!earlier?.length && (
                <details className="iv-earlier">
                  <summary>Earlier versions</summary>
                  {earlier.map((v) => (
                    <button className="ins-text" key={v.id} onClick={() => chooseVersion(input, v, version)}>
                      Use {short(v.sha256)} · {when(v.recorded)} · {v.path}
                    </button>
                  ))}
                </details>
              )}
            </article>
          )
        })}
        {error && <p role="alert">{error}</p>}
      </section>
    )
  }

  return (
    <section className="ins-block iv" aria-label="File versions">
      <div className="ins-between">
        <h3>File versions</h3>
        {versions.length > 0 && refresh}
      </div>
      {!versions.length && (
        <p className="ins-muted">
          Text description only · unverified. Record a file to trace the exact version a finding used.
        </p>
      )}
      {[...versions].reverse().map((v) => {
        const s = state(v)
        const users = project.items.filter((n) =>
          n.inputVersions?.some((p) => p.itemId === item.id && p.versionId === v.id),
        )
        return (
          <article key={v.id} className="iv-version" data-state={s} aria-label={'Version ' + short(v.sha256)}>
            <div className="ins-between">
              <strong>{v.path.split(/[\\/]/).at(-1)}</strong>
              {badge(s)}
            </div>
            {details(v, s)}
            {users.length > 0 && <small>Used by {users.map((n) => n.title).join(', ')}</small>}
          </article>
        )
      })}
      <form className="iv-record" onSubmit={record}>
        <label htmlFor="iv-path">File to record</label>
        <div className="iv-row">
          <input
            id="iv-path"
            disabled={busy}
            value={path}
            required
            placeholder="managed/data.csv or a full path"
            onChange={(e) => setPath(e.target.value)}
          />
          <button
            type="button"
            className="ins-icon"
            aria-label="Choose file"
            title="Choose file"
            disabled={busy}
            onClick={async () => {
              const picked = await desktop.chooseInput()
              if (picked) setPath(picked)
            }}
          >
            <FolderOpen size={15} />
          </button>
          <button className="ins-button" disabled={busy}>
            {busy ? 'Recording…' : 'Record version'}
          </button>
        </div>
      </form>
      {error && <p role="alert">{error}</p>}
    </section>
  )
}
