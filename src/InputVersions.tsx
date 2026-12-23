import { useEffect, useRef, useState, type FormEvent } from 'react'
import { RefreshCw } from 'lucide-react'
import { desktop } from './platform/desktop'
import { graph } from './impact'
import { useFileChecks } from './useFileChecks'
import { PathField } from './PathField'
import { fileLabel, now, uid } from './model'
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
const describe = (v: FileVersion) => `${fileLabel(v.path)} · SHA-256 ${v.sha256}`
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
  const [path, setPath] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const finding = item.kind === 'Result'
  const find = (id: string) => project.items.find((n) => n.id === id)
  const linked = project.links.flatMap((l) => (l.from === item.id ? [l.to] : l.to === item.id ? [l.from] : []))
  const pins = item.inputVersions ?? []
  const rows = finding
    ? [...new Set([...linked.filter((id) => find(id) && isInput(find(id)!)), ...pins.map((p) => p.itemId)])].map(
        (id) => {
          const input = find(id)
          const pin = pins.find((p) => p.itemId === id)
          return {
            id,
            input,
            pin,
            version: input?.versions?.find((v) => v.id === pin?.versionId),
          }
        },
      )
    : []
  const versions = finding ? rows.flatMap((r) => (r.version ? [r.version] : [])) : (item.versions ?? [])
  const { files, checking, error: checkError, restored } = useFileChecks(project.id, versions)

  function state(v?: FileVersion): State {
    if (!v) return 'unverified'
    if (checking) return 'checking'
    const file = files.get(v.path)
    if (!file) return 'unverified'
    if (file.state === 'unchecked') return 'unverified'
    if (file.state === 'missing') return 'unavailable'
    if (!file.sha256) return 'unverified'
    return file.sha256 === v.sha256 ? 'matching' : 'changed'
  }

  async function record(event: FormEvent) {
    event.preventDefault()
    if (busy || !path.trim()) return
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
    } catch (reason) {
      setError(message(reason))
    } finally {
      setBusy(false)
    }
  }

  async function attachmentCheck(v: FileVersion, reconnect: boolean) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const local = reconnect ? await desktop.chooseInput() : null
      if (!mounted.current || (reconnect && !local)) return
      await desktop.setAttachmentCheck(project.id, item.id, v.path, local)
      window.dispatchEvent(new Event('check-inputs'))
    } catch (reason) {
      if (mounted.current) setError(message(reason))
    } finally {
      if (mounted.current) setBusy(false)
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
    const current = files.get(v.path)
    return (
      <>
        <small>
          {fileLabel(v.path)} · {v.size} bytes · modified {when(v.modified)} · recorded {when(v.recorded)}
        </small>
        <small>
          SHA-256 <code title={v.sha256}>{short(v.sha256)}</code> ·{' '}
          {v.revision ? <span title={v.revision}>Git {v.revision.slice(0, 10)}</span> : 'No verified Git revision'}
        </small>
        {s === 'matching' && restored?.has(v.id) && (
          <small className="iv-restored">Recorded bytes restored since an earlier check.</small>
        )}
        <details className="iv-digests">
          <summary>Compare file identifiers</summary>
          <div className="iv-hash">
            <div>
              <small>{finding ? 'Pinned version' : 'Recorded version'} · SHA-256</small>
              <code>{v.sha256}</code>
            </div>
            <div>
              <small>Current file · SHA-256</small>
              <code>{s === 'matching' || s === 'changed' ? current?.sha256 : labels[s]}</code>
            </div>
          </div>
          {v.revision && (
            <small>
              Recorded Git revision <code>{v.revision}</code>
            </small>
          )}
          <p>Only identifiers and file details were recorded. Historical file contents are unavailable.</p>
        </details>
        {v.path.startsWith('attached/') ? (
          finding ? (
            <small>Manage checks for this attachment on the Data item.</small>
          ) : !checking && (
            <div className="dialog-stack">
              {(s === 'unverified' || s === 'unavailable') && (
                <>
                  <small>
                    Choose the original file to check it against the saved checksum. Only this device remembers
                    the path. The excerpt stays unchanged.
                  </small>
                  <button type="button" className="ins-text" disabled={busy} onClick={() => attachmentCheck(v, true)}>
                    Reconnect file
                  </button>
                </>
              )}
              {s !== 'unverified' && (
                <>
                  <small>Stopping checks forgets this attachment’s local path and keeps the excerpt and checksum.</small>
                  <button type="button" className="ins-text" disabled={busy} onClick={() => attachmentCheck(v, false)}>
                    Stop checking this file
                  </button>
                </>
              )}
            </div>
          )
        ) : s === 'unverified' && (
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
      disabled={busy || checking}
      onClick={() => {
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
            <article key={id} className="iv-version" data-state={s} aria-label={'Input ' + (input?.title ?? id)}>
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
                  disabled={checking}
                  aria-label={`Use version ${short(latest.sha256)} of ${input.title}`}
                  title={pin ? 'Use the latest recorded version' : 'Use this recorded version'}
                  onClick={() => chooseVersion(input, latest, version)}
                >
                  Use version {short(latest.sha256)}
                </button>
              )}
              {input && !!earlier?.length && (
                <details className="iv-earlier">
                  <summary>Earlier versions</summary>
                  {earlier.map((v) => (
                    <button
                      className="ins-text"
                      disabled={checking}
                      key={v.id}
                      onClick={() => chooseVersion(input, v, version)}
                    >
                      Use {short(v.sha256)} · {when(v.recorded)} · {fileLabel(v.path)}
                    </button>
                  ))}
                </details>
              )}
            </article>
          )
        })}
        {(error || checkError) && <p role="alert">{error || checkError}</p>}
      </section>
    )
  }

  const uses = new Map<string, Set<string>>()
  for (const { source, target, pin } of graph(project)) {
    if (source !== item.id || !pin) continue
    const targets = uses.get(pin.versionId) ?? new Set<string>()
    targets.add(target)
    uses.set(pin.versionId, targets)
  }
  return (
    <section className="ins-block iv" aria-label="File versions">
      <div className="ins-between">
        <h3>File versions</h3>
        {versions.length > 0 && refresh}
      </div>
      {!versions.length && (
        <p className="ins-muted">
          Text description only · unverified. Record a version to check the file behind a passage or finding.
        </p>
      )}
      {[...versions].reverse().map((v) => {
        const s = state(v)
        const users = project.items.filter((n) => uses.get(v.id)?.has(n.id))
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
      <form className="iv-record dialog-stack" onSubmit={record} data-busy={busy}>
        <fieldset disabled={busy}>
          <PathField
            label="File to record"
            value={path}
            change={setPath}
            busy={busy}
            pick={desktop.chooseInput}
            hint="Choose a local file or enter a project path. Only its details and checksum are saved."
            run={async (pick) => {
              setBusy(true)
              setError('')
              try {
                await pick()
              } catch (reason) {
                setError(message(reason))
              } finally {
                setBusy(false)
              }
            }}
          />
          <button className="ws-btn" disabled={busy || !path.trim()}>
            Record version
          </button>
        </fieldset>
      </form>
      {(error || checkError) && <p role="alert">{error || checkError}</p>}
    </section>
  )
}
