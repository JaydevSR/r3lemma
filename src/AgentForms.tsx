import { useEffect, useState } from 'react'
import { Check, Copy, Plus, Play, Square, Sparkles, X, LoaderCircle } from 'lucide-react'
import { depths, entry, type Depth, type Project, type Item, type Update } from './model'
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
  const [copied, mark] = useState(false)
  const task = n.tasks.find((t) => t.id === taskId)
  const text = [
    buildContext(p, n, picked),
    ...(task ? ['', 'Task — ' + task.title, task.details, 'Depth — ' + task.depth] : []),
  ].join('\n')
  function persist() {
    update((d) => {
      const a = d.items.find((i) => i.id === n.id)!
      a.contextIds = picked
      a.history.unshift(entry('Updated linked context for ' + a.title))
    })
    close()
  }
  return (
    <div className="dialog-stack">
      <p>
        Root question, branch objectives and guidance follow this section. Choose which linked items to
        include in agent requests.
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
      <textarea id="preview-text" readOnly aria-label="Context preview" rows={10} value={text} />
      <div className="ws-actions">
        <button
          className="ws-btn"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(text)
              mark(true)
              setTimeout(() => mark(false), 1700)
            } catch {
              ;(document.getElementById('preview-text') as HTMLTextAreaElement).select()
            }
          }}
        >
          {copied ? <Check /> : <Copy />} {copied ? 'Copied' : 'Copy text'}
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
      <select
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
      <input
        aria-label={label + ' model'}
        placeholder="Model ID · CLI default"
        value={value.model}
        onChange={(e) => change({ ...value, model: e.target.value })}
      />
    </div>
  )
}
export function AgentForm({
  project: p,
  target,
  update,
  started,
  open,
}: {
  project: Project
  target?: Item
  update: Update
  started: (r: Run) => void
  open: (id: string) => void
}) {
  const [providers, setProviders] = useState<Provider[]>([])
  const [model, setModel] = useState<ModelChoice>({ provider: '', model: '' })
  const [workers, setWorkers] = useState<ModelChoice[]>([])
  const [instructions, setInstructions] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const tasks = marked(p)
  const needed = target ? 1 : 1 + tasks.length
  const [cap, setCap] = useState(needed)
  const notes = target?.comments.filter((c) => c.kind === 'instruction' && !c.resolved)
  const valid =
    !!model.provider &&
    (target ? !!notes?.length : !!tasks.length && workers.length > 0 && workers.every((w) => !!w.provider)) &&
    cap >= needed &&
    cap <= 50
  useEffect(() => {
    client
      .listProviders()
      .then((ps) => {
        setProviders(ps)
        const provider = ps.find((o) => o.available)?.id
        if (provider) {
          const selected = { provider, model: '' }
          setModel(selected)
          setWorkers([selected])
        } else
          setError('Install and sign in to a local Codex or Claude Code CLI, then restart the workspace.')
      })
      .catch((e) => setError(e.message))
  }, [])
  if (!target && !tasks.length)
    return (
      <div className="dialog-stack">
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
  return (
    <form
      className="dialog-stack"
      onSubmit={async (e) => {
        e.preventDefault()
        if (!valid || busy) return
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
        }
      }}
    >
      {target ? (
        <>
          <p>
            Apply open instructions to <b>{target.title}</b>. Prior wording will remain in History.
            Information comments are already in guidance.
          </p>
          {notes?.map((c) => (
            <div key={c.id} className="ws-quote">
              <small>
                {c.anchor}
                {c.quote ? ' · “' + c.quote + '”' : ''}
              </small>
              <div>{c.body}</div>
            </div>
          ))}
          {!!notes?.length && (
            <small>
              Rework can edit the title, objective, current understanding, guidance and task wording. You
              control links, source details, status and task depth.
            </small>
          )}
          {!notes?.length && <p>Add an instruction comment before reworking this item.</p>}
        </>
      ) : (
        <>
          <p>
            {tasks.length} marked {tasks.length === 1 ? 'task' : 'tasks'} in {p.title}. One orchestrator
            assigns each task to an allowed worker and picks the order.
          </p>
          {tasks.map(({ item, task }) => (
            <div className="batch-line" key={task.id}>
              <div>
                <small>{item.title}</small>
                <div>{task.title}</div>
              </div>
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
              <button
                type="button"
                className="ws-icon"
                title="Remove from batch"
                onClick={() =>
                  update((d) => {
                    d.items.find((i) => i.id === item.id)!.tasks.find((t) => t.id === task.id)!.selected =
                      false
                  })
                }
              >
                <X />
              </button>
            </div>
          ))}
        </>
      )}
      <details className="context-details">
        <summary>Review the context being sent</summary>
        {(target ? [target] : [...new Set(tasks.map((t) => t.item))]).map((i) => (
          <pre key={i.id}>
            {buildContext(p, i)}
            {'\n'}
            {i.tasks
              .filter((t) => target || (t.selected && !t.done))
              .map((t) => [t.title, t.depth, t.details].join(' · '))
              .join('\n')}
          </pre>
        ))}
      </details>
      <b>{target ? 'Rework agent' : 'Orchestrator'}</b>
      <Picker
        options={providers}
        value={model}
        label={target ? 'Rework' : 'Orchestrator'}
        change={setModel}
      />
      {!target && (
        <>
          <div className="ws-row">
            <b>Worker models</b>
            <button type="button" className="ws-btn" onClick={() => setWorkers([...workers, { ...model }])}>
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
                  className="ws-icon"
                  type="button"
                  onClick={() => setWorkers(workers.filter((_, i) => i !== k))}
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
              {needed} required, including the orchestrator. Credit and quota preferences below are advisory.
              A CLI call may use multiple provider requests.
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
        {target ? 'to your chosen provider.' : ''} Text only. Uses your local CLI sign-in and may consume
        credits.
      </p>
      {error && <p role="alert">{error}</p>}
      <div className="ws-actions">
        <button className="ws-btn primary" type="submit" disabled={!valid || busy}>
          {busy ? <LoaderCircle className="spin" /> : target ? <Sparkles /> : <Play />}
          {target ? 'Run rework' : 'Start batch'}
        </button>
      </div>
    </form>
  )
}

export function RunStatus({
  run,
  project,
  open,
}: {
  run: Run
  project?: Project
  open: (id: string) => void
}) {
  const [error, setError] = useState('')
  return (
    <div className="dialog-stack">
      <div className="ws-row">
        <b>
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
      {run.logs.map((line, i) => (
        <div key={i} className="ws-quote">
          {line}
        </div>
      ))}
      {run.results.map((r, i) => {
        const item = project?.items.find((n) => n.id === r.itemId)
        const task = item?.tasks.find((t) => t.id === r.taskId)
        return (
          <div key={i}>
            <div>
              <b>{task?.title || item?.title}</b>
            </div>
            <small>{[project?.title, task && item?.title, r.model].filter(Boolean).join(' · ')}</small>
            <p className="result-text">{r.summary || r.title || 'Revision returned'}</p>
            {r.reviewNote && <p className="ws-info">{r.reviewNote}</p>}
            <button className="ws-btn" onClick={() => open(r.itemId)}>
              View item
            </button>
          </div>
        )
      })}
      {run.error && <p role="alert">{run.error}</p>}
      {error && <p role="alert">{error}</p>}
      {run.state === 'working' && (
        <button className="ws-btn" onClick={() => client.cancelRun(run.id).catch((e) => setError(e.message))}>
          <Square /> Stop run
        </button>
      )}
    </div>
  )
}
