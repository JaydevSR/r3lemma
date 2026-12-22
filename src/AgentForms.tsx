import { RichText } from './RichText'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Check, Copy, Plus, Play, Square, Sparkles, X, LoaderCircle } from 'lucide-react'
import { depths, entry, type Depth, type Project, type Item, type Update } from './model'
import { displayTime } from './displayTime'
import { related, buildContext, contextIds, marked } from './workspace'
import { client, type Provider, type Run, type ModelChoice } from './platform'

export function Context({
  project: p,
  item: n,
  taskId,
  update,
  close,
}: {
  project: Project
  item: Item
  taskId?: string
  update: Update
  close: () => void
}) {
  const [picked, setPicked] = useState(contextIds(p, n))
  const [copied, mark] = useState('')
  const [manual, report] = useState(false)
  const preview = useRef<HTMLTextAreaElement>(null)
  const task = n.tasks.find((t) => t.id === taskId)
  const text = [
    buildContext(p, n, picked),
    ...(task ? ['', 'Task — ' + task.title, task.details, 'Depth — ' + task.depth] : []),
  ].join('\n')
  useEffect(() => {
    report(false)
    mark('')
  }, [text])
  useEffect(() => {
    if (!copied) return
    const id = window.setTimeout(() => mark(''), 1700)
    return () => clearTimeout(id)
  }, [copied])
  function persist() {
    update((d) => {
      const a = d.items.find((i) => i.id === n.id)!
      a.contextIds = picked
      a.history.unshift(entry('Updated linked context for ' + a.title))
    })
    close()
  }
  return (
    <div className="dialog-stack browser-form">
      <div className="dialog-stack browser-fields">
        <strong>
          {n.title}
          {task ? ' · ' + task.title : ''}
        </strong>
        <p>
          Root question, branch objectives and guidance follow this section. Choose which linked items to include in
          agent requests.
        </p>
        {related(p, n).map((i) => (
          <label key={i.id} className="ws-choice">
            <input
              type="checkbox"
              checked={picked.includes(i.id)}
              onChange={() =>
                setPicked(picked.includes(i.id) ? picked.filter((id) => id !== i.id) : [...picked, i.id])
              }
            />
            {i.title}
            <small>{i.kind}</small>
          </label>
        ))}
        <textarea ref={preview} id="preview-text" readOnly aria-label="Context preview" rows={10} value={text} />
        {manual && <p role="status">Copy the selected text with your keyboard or the selection menu.</p>}
      </div>
      <div className="ws-actions browser-footer">
        <button
          className="ws-btn"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(text)
              if (preview.current?.value !== text) return
              report(false)
              mark(text)
            } catch {
              if (preview.current?.value !== text) return
              preview.current.focus()
              preview.current.select()
              mark('')
              report(true)
            }
          }}
        >
          {copied === text ? <Check /> : <Copy />} {copied === text ? 'Copied' : 'Copy text'}
        </button>
        <button className="ws-btn primary" onClick={persist}>
          Save section context
        </button>
      </div>
    </div>
  )
}
function Picker({
  options,
  value,
  change,
  label,
}: {
  options: Provider[]
  value: ModelChoice
  change: (v: ModelChoice) => void
  label: string
}) {
  return (
    <div className="model-line">
      <label className="ws-field">
        {label} provider
        <select
          disabled={!options.some((p) => p.available)}
          aria-label={label + ' provider'}
          value={value.provider}
          onChange={(e) => change({ provider: e.target.value, model: '' })}
        >
          {!options.some((p) => p.available) && <option value="">No CLI found</option>}
          {options.map((p) => (
            <option key={p.id} disabled={!p.available} value={p.id}>
              {p.name}
              {!p.available ? ' (unavailable)' : ''}
            </option>
          ))}
        </select>
      </label>
      <label className="ws-field">
        {label} model
        <input
          disabled={!value.provider}
          aria-label={label + ' model'}
          placeholder="Model ID · CLI default"
          value={value.model}
          onChange={(e) => change({ ...value, model: e.target.value })}
        />
      </label>
    </div>
  )
}
export function AgentForm({
  project: p,
  target,
  update,
  started,
  open,
  saving,
  problem,
  retry,
  launching,
}: {
  project: Project
  saving: boolean
  problem: string
  retry?: () => void
  launching: (value: boolean) => void
  target?: Item
  update: Update
  started: (r: Run) => void
  open: (id: string) => void
}) {
  const [loading, discover] = useState(true)
  const [attempt, again] = useState(0)
  const request = useRef(false)
  const [providers, setProviders] = useState<Provider[]>([])
  const [model, setModel] = useState<ModelChoice>({ provider: '', model: '' })
  const [workers, setWorkers] = useState<ModelChoice[]>([])
  const [instructions, setInstructions] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const tasks = marked(p)
  const editor = useRef<HTMLFieldSetElement>(null)
  const empty = useRef<HTMLDivElement>(null)
  const nextRow = useRef<{ group: 'worker' | 'batch'; index: number } | null>(null)
  useLayoutEffect(() => {
    const row = nextRow.current
    if (!row) return
    nextRow.current = null
    const rows = editor.current?.querySelectorAll<HTMLSelectElement>('.' + row.group + '-line select')
    const next =
      rows?.[Math.min(row.index, rows.length - 1)] ??
      empty.current?.querySelector('button') ??
      empty.current?.closest('dialog')?.querySelector<HTMLButtonElement>('.dialog-top button')
    next?.focus()
  }, [tasks.length, workers.length])
  const needed = target ? 1 : 1 + tasks.length
  const [cap, setCap] = useState(needed)
  const notes = target?.comments.filter((c) => c.kind === 'instruction' && !c.resolved)
  const valid =
    !saving &&
    !problem &&
    !loading &&
    Number.isInteger(cap) &&
    !!model.provider &&
    (target ? !!notes?.length : !!tasks.length && workers.length > 0 && workers.every((w) => !!w.provider)) &&
    cap >= needed &&
    cap <= 50
  useEffect(() => {
    if (!target && !tasks.length) return
    let active = true
    discover(true)
    setError('')
    client
      .listProviders()
      .then((ps) => {
        if (!active) return
        setProviders(ps)
        const provider = ps.find((o) => o.available)?.id
        if (provider) {
          const selected = { provider, model: '' }
          setModel(selected)
          setWorkers([selected])
        } else setError('Install and sign in to a local Codex or Claude Code CLI, then restart the workspace.')
      })
      .catch((e) => {
        if (active) setError(e.message)
      })
      .finally(() => {
        if (active) discover(false)
      })
    return () => {
      active = false
    }
  }, [attempt])
  if (!target && !tasks.length)
    return (
      <div className="dialog-stack" ref={empty}>
        <p>No tasks marked for {p.title}. Open a task, choose a depth and mark it for the next batch.</p>
        {p.items
          .filter((i) => i.tasks.some((t) => !t.done))
          .map((i) => (
            <button key={i.id} className="ws-row" onClick={() => open(i.id)}>
              {i.title}
              <small>{i.tasks.filter((t) => !t.done).length} open</small>
            </button>
          ))}
      </div>
    )
  async function start() {
    if (!valid || request.current) return
    request.current = true
    launching(true)
    setBusy(true)
    setError('')
    try {
      started(
        await client.startRun({
          projectId: p.id,
          projectUpdatedAt: p.updated,
          model,
          instructions,
          maxCalls: cap,
          ...(target ? { type: 'rework', itemId: target.id } : { type: 'batch', workers }),
        }),
      )
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    } finally {
      request.current = false
      launching(false)
    }
  }
  return (
    <form className="dialog-stack browser-form" onSubmit={(event) => event.preventDefault()}>
      <fieldset
        ref={editor}
        disabled={busy}
        className="dialog-stack browser-fields"
        onFocus={({ target, currentTarget }) => {
          // A partially visible field can receive focus behind the fixed launch row.
          const area = currentTarget.getBoundingClientRect()
          const field = target.getBoundingClientRect()
          if (field.top < area.top + 4 || field.bottom > area.bottom - 4)
            target.scrollIntoView({ block: 'nearest', inline: 'nearest' })
        }}
      >
        {target ? (
          <>
            <p>
              Apply open instructions to <b>{target.title}</b>. Prior wording will remain in History. Information
              comments are already in guidance.
            </p>
            {notes?.map((c) => (
              <div key={c.id} className="ws-quote">
                <small>
                  {c.anchor}
                  {c.quote ? ' · “' + c.quote + '”' : ''}
                </small>
                <div>
                  <RichText>{c.body}</RichText>
                </div>
              </div>
            ))}
            {!!notes?.length && (
              <small>
                Rework can edit the title, objective, current understanding, guidance and task wording. You control
                links, source details, status and task depth.
              </small>
            )}
            {!notes?.length && <p>Add an instruction comment before reworking this item.</p>}
          </>
        ) : (
          <>
            <p>
              {tasks.length} marked {tasks.length === 1 ? 'task' : 'tasks'} in {p.title}. One orchestrator assigns
              each task to an allowed worker and picks the order.
            </p>
            <div className="browser-tasks">
              {tasks.map(({ item, task }, index) => (
                <div className="batch-line" key={task.id}>
                  <div>
                    <small>{item.title}</small>
                    <div>{task.title}</div>
                  </div>
                  <label className="ws-field">
                    Depth
                    <select
                      aria-label={'Depth for ' + task.title}
                      value={task.depth}
                      onChange={(e) =>
                        update((d) => {
                          d.items.find((i) => i.id === item.id)!.tasks.find((t) => t.id === task.id)!.depth = e
                            .target.value as Depth
                        })
                      }
                    >
                      {depths.map((depth) => (
                        <option key={depth}>{depth}</option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    className="ws-icon"
                    aria-label={'Remove ' + task.title + ' from batch'}
                    title="Remove from batch"
                    onClick={() => {
                      nextRow.current = { group: 'batch', index }
                      update((d) => {
                        d.items.find((i) => i.id === item.id)!.tasks.find((t) => t.id === task.id)!.selected = false
                      })
                    }}
                  >
                    <X />
                  </button>
                </div>
              ))}
            </div>
          </>
        )}
        <details className="context-details">
          <summary>Review the context being sent</summary>
          {(target ? [target] : [...new Set(tasks.map((t) => t.item))]).map((i) => (
            <pre key={i.id} role="region" tabIndex={0} aria-label={'Context for ' + i.title}>
              {buildContext(p, i)}
              {'\n'}
              {i.tasks
                .filter((t) => target || (t.selected && !t.done))
                .map((t) => [t.title, t.depth, t.details].join(' · '))
                .join('\n')}
            </pre>
          ))}
        </details>
        {loading && <p role="status">Checking available providers…</p>}
        <Picker options={providers} value={model} label={target ? 'Rework' : 'Orchestrator'} change={setModel} />
        {!target && (
          <>
            <div className="ws-row">
              <strong>Worker models</strong>
              <button
                type="button"
                className="ws-btn"
                disabled={!model.provider}
                onClick={() => {
                  nextRow.current = { group: 'worker', index: workers.length }
                  setWorkers([...workers, { ...model }])
                }}
              >
                <Plus /> Add model
              </button>
            </div>
            {workers.map((w, k) => (
              <div key={k} className="worker-line">
                <Picker
                  options={providers}
                  value={w}
                  change={(s) => setWorkers(workers.map((v, i) => (i === k ? s : v)))}
                  label={'Worker ' + (k + 1)}
                />
                {workers.length > 1 && (
                  <button
                    title="Remove worker"
                    aria-label={'Remove worker ' + (k + 1)}
                    className="ws-icon"
                    type="button"
                    onClick={() => {
                      nextRow.current = { group: 'worker', index: k }
                      setWorkers(workers.filter((_, i) => i !== k))
                    }}
                  >
                    <X />
                  </button>
                )}
              </div>
            ))}
            <label className="ws-field">
              Maximum agent calls
              <input
                type="number"
                min={needed}
                max={50}
                required
                value={cap || ''}
                onChange={(e) => setCap(Number(e.target.value))}
              />
              <small>
                {needed} required, including the orchestrator. Credit and quota preferences below are advisory. A
                CLI call may use multiple provider requests.
              </small>
            </label>
          </>
        )}
        <label className="ws-field">
          {target ? 'Additional instructions' : 'Orchestrator instructions'}
          <textarea
            rows={3}
            value={instructions}
            placeholder={
              target ? 'Keep the existing notation…' : 'Model preferences, credit usage, quota priorities…'
            }
            onChange={(e) => setInstructions(e.target.value)}
          />
        </label>
        <p className="ws-info">
          {target
            ? 'One call sends this item, its tasks, instructions and context'
            : 'The orchestrator receives task descriptions. Each worker receives its task and section context.'}{' '}
          {target ? 'to your chosen provider.' : ''} Text only. Uses your local CLI sign-in and may consume credits.
        </p>
      </fieldset>
      <div className="browser-footer">
        {problem && (
          <div role="alert">
            <span>{problem}</span>
            {retry ? ' Save changes before starting.' : ' Close this review to export or reload.'}
            {retry && (
              <button className="ws-btn" type="button" disabled={saving} onClick={retry}>
                Retry save
              </button>
            )}
          </div>
        )}
        {error && (
          <div role="alert">
            {error}
            {!model.provider && (
              <button type="button" className="ws-btn" disabled={loading} onClick={() => again((n) => n + 1)}>
                Check again
              </button>
            )}
          </div>
        )}
        <div className="ws-actions">
          <small role="status">
            {busy
              ? 'Starting…'
              : saving
                ? 'Saving changes…'
                : needed === 1
                  ? '1 agent call'
                  : needed + ' agent calls · Limit ' + (cap || 'unset')}
          </small>
          <button className="ws-btn primary" type="button" onClick={start} disabled={!valid || busy}>
            {busy ? <LoaderCircle className="spin" /> : target ? <Sparkles /> : <Play />}
            {target ? 'Run rework' : 'Start batch'}
          </button>
        </div>
      </div>
    </form>
  )
}

export function RunStatus({
  run,
  project,
  open,
  connection,
}: {
  run: Run
  connection: string
  project?: Project
  open: (id: string) => void
}) {
  const [error, setError] = useState('')
  const [stopping, stop] = useState(false)
  return (
    <div className="dialog-stack browser-form">
      <div className="dialog-stack browser-fields">
        <div className="ws-row">
          <b role="status">
            {run.type === 'batch' ? 'Task batch' : 'Comment rework'} · {run.state}
          </b>
          {run.state === 'working' ? (
            <LoaderCircle className="spin" />
          ) : (
            <small>
              {run.calls} {run.calls === 1 ? 'agent call' : 'agent calls'}
            </small>
          )}
        </div>
        <small>{[project?.title, displayTime(run.created)].filter(Boolean).join(' · ')}</small>
        {run.logs.map((line, i) => (
          <div key={i} className="ws-quote">
            {line}
          </div>
        ))}
        {run.results.map((r, i) => {
          const item = project?.items.find((n) => n.id === r.itemId)
          const task = item?.tasks.find((t) => t.id === r.taskId)
          return (
            <div key={i} className="browser-result">
              <div>
                <b>{task?.title || item?.title || 'Item unavailable'}</b>
              </div>
              <small>{[project?.title, task && item?.title, r.model].filter(Boolean).join(' · ')}</small>
              <div className="result-text">
                <RichText>{r.summary || r.title || 'Revision returned'}</RichText>
              </div>
              {r.reviewNote && <p className="ws-info">{r.reviewNote}</p>}
              <button className="ws-btn" disabled={!item} onClick={() => open(r.itemId)}>
                View item
              </button>
            </div>
          )
        })}
        {run.error && <p role="alert">{run.error}</p>}
      </div>
      {(connection || run.state === 'working') && (
        <div className="browser-footer">
          {error && <p role="alert">{error}</p>}
          {connection && <p role="alert">{connection} Run status may be out of date.</p>}
          {run.state === 'working' && (
            <div className="ws-actions">
              <small role="status">{stopping ? 'Stopping…' : 'Close to keep working while this runs.'}</small>
              <button
                className="ws-btn danger"
                disabled={stopping}
                onClick={() => {
                  setError('')
                  stop(true)
                  client.cancelRun(run.id).catch((e) => {
                    setError(e.message)
                    stop(false)
                  })
                }}
              >
                <Square /> Stop run
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
