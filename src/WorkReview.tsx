import { useEffect, useRef, useState } from 'react'
import { Check, Copy, ListChecks, LockKeyhole, Save, X } from 'lucide-react'
import { Capacity } from './Usage'
import { TaskPolicy } from './Assignments'
import { Modal } from './Dialogs'
import { depthExplanations } from './Inspector'
import { depths, entry, type Depth, type Item, type Project, type Update } from './model'
import {
  desktop,
  type WorkPreview,
  type WorkScope,
  type RunSettings,
  type Simulation,
} from './platform/desktop'
import { Destinations, RunOptions, simulatedRun } from './Simulation'
import { missingDefault } from './model-picker/choices'
import { choiceError, useProviders } from './ProviderChoice'
import { marked, related } from './workspace'
import './work-review.css'

type Props = {
  project: Project
  revision: number
  scope: WorkScope
  update: Update
  pending: boolean
  running: boolean
  started: (run: Simulation) => void
  close: () => void
}

const roles = {
  orchestrator: 'Orchestrator brief',
  worker: 'Worker context',
  rework: 'Rework instructions',
  context: 'Item context',
  conversation: 'Question',
}

function Materials({ project, item, update }: Pick<Props, 'project' | 'update'> & { item: Item }) {
  const available = related(project, item)
  if (!available.length) return null
  const selected = available.filter((i) => item.contextIds?.includes(i.id))
  function toggle(id: string) {
    const ids = selected.map((i) => i.id)
    update((draft) => {
      const current = draft.items.find((i) => i.id === item.id)!
      current.contextIds = ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id]
    })
  }
  return (
    <details className="work-evidence">
      <summary>
        Linked material · {selected.length} of {available.length} included
      </summary>
      <p>
        These choices apply to all tasks and rework on <strong>{item.title}</strong>. Changes save
        automatically.
      </p>
      <div>
        {available.map((other) => (
          <label key={other.id} className="ws-choice">
            <input type="checkbox" checked={selected.includes(other)} onChange={() => toggle(other.id)} />
            {other.title}
            <small>{other.kind}</small>
          </label>
        ))}
      </div>
    </details>
  )
}

function TextPanel({ message, delegate }: { message: WorkPreview['messages'][number]; delegate: boolean }) {
  const label = delegate ? 'Review request' : roles[message.role]
  const text = useRef<HTMLTextAreaElement>(null)
  const [copied, mark] = useState('')
  async function copy() {
    try {
      await navigator.clipboard.writeText(message.text)
      mark('Copied')
    } catch {
      text.current?.focus()
      text.current?.select()
      mark('Press Ctrl+C')
    }
  }
  return (
    <>
      <div className="ws-row work-recipient">
        <strong>{label}</strong>
        <button className="ws-btn" onClick={copy}>
          {copied === 'Copied' ? <Check /> : <Copy />} {copied || 'Copy text'}
        </button>
      </div>
      <textarea ref={text} readOnly aria-label={label} value={message.text} rows={13} />
    </>
  )
}

export function WorkReview({ project, revision, scope, pending, update, close, started, running }: Props) {
  const [preview, show] = useState<WorkPreview>()
  const [error, fail] = useState('')
  const [saving, save] = useState(false)
  const [settings, configure] = useState<RunSettings>()
  const [selection, select] = useState<string>()
  const batch = scope.kind === 'batch' || scope.kind === 'retry' || scope.kind === 'selected'
  const delegate = scope.kind === 'delegate'
  const queue = marked(project).filter(({ task }) => !('taskIds' in scope) || scope.taskIds.includes(task.id))
  const active = queue.find(({ task }) => task.id === selection)
  const target = batch
    ? active?.item
    : delegate
      ? undefined
      : project.items.find((item) => item.id === scope.itemId)
  const title = delegate
    ? 'Delegate review'
    : batch
      ? 'Review batch'
      : scope.kind === 'rework'
        ? 'Preview rework'
        : scope.taskId
          ? 'Task context'
          : 'Linked context'
  const message = preview?.messages.find((m) => !batch || (m.taskId ?? undefined) === active?.task.id)
  const empty = batch && !queue.length
  const options = preview?.settings ?? settings
  const launchable = batch || delegate || scope.kind === 'rework'
  const providers = useProviders(launchable && !empty)
  const simulated = options && simulatedRun(options)
  const manual = batch && options?.mode === 'Manual'
  const choices = options && (manual ? options.workers : [options.model, ...options.workers])
  const hosted = choices?.some((choice) => choice.startsWith('codex:') || choice.startsWith('claude:'))
  const blocked =
    launchable &&
    ((options?.inheritModel && !manual && missingDefault(options.model, providers)) ||
      (options?.inheritWorkers && options.workers.map((w) => missingDefault(w, providers)).find(Boolean)) ||
      choices?.map((choice) => choiceError(choice, providers)).find(Boolean) ||
      (options &&
        new Set(options.workers).size !== options.workers.length &&
        'Choose each worker model only once.') ||
      preview?.blocked)
  const needed = batch ? queue.length + (manual ? 0 : 1) : 1
  const invalid =
    batch && options && (!options.workers.length || options.limit < needed || options.limit > 50)
  const hasInstructions = target?.comments.some((c) => c.kind === 'instruction' && !c.resolved)

  useEffect(() => {
    let obsolete = false
    show(undefined)
    fail('')
    if (pending || empty) return
    // Hide the previous approval immediately. Coalesce typed model IDs before
    // asking the backend to validate the providers and prepare a new preview.
    const timer = window.setTimeout(
      () => {
        desktop.workPreview(project.id, revision, scope, settings).then(
          (result) => {
            if (!obsolete) show(result)
          },
          (reason) => {
            if (!obsolete) fail(String(reason))
          },
        )
      },
      settings && !simulatedRun(settings) ? 180 : 0,
    )
    return () => {
      obsolete = true
      window.clearTimeout(timer)
    }
  }, [project.id, scope, revision, pending, empty, settings])

  async function saveSnapshot() {
    if (!preview || pending || saving || invalid || blocked) return
    save(true)
    fail('')
    try {
      show(await desktop.workPreview(project.id, revision, scope, preview.settings, preview.digest))
    } catch (reason) {
      fail(String(reason))
    } finally {
      save(false)
    }
  }

  async function launch() {
    if (!preview?.current || pending || saving || running || invalid || blocked) return
    save(true)
    fail('')
    try {
      started(await desktop.startSimulation(project.id, scope, preview.digest))
    } catch (reason) {
      fail(String(reason))
    } finally {
      save(false)
    }
  }

  function adjust(id: string, depth?: Depth) {
    select(depth ? id : undefined)
    update((draft) => {
      const row = marked(draft).find(({ task }) => task.id === id)!
      const { task, item } = row
      if (depth) {
        item.history.unshift(
          entry('Changed depth for “' + task.title + '” from ' + task.depth + ' to ' + depth + '.'),
        )
        task.depth = depth
      } else {
        item.history.unshift(entry('Unmarked “' + task.title + '”.'))
        task.selected = false
      }
    })
  }

  return (
    <Modal title={title} close={saving ? undefined : close}>
      <div className="dialog-stack work-review" data-busy={saving}>
        <div className="ws-row work-intro">
          <strong>
            {delegate
              ? 'Original result · ' + scope.runId.slice(0, 6)
              : batch
                ? queue.length + (queue.length === 1 ? ' marked task' : ' marked tasks')
                : target?.title}
          </strong>
          <small>
            <LockKeyhole size={13} />{' '}
            {launchable && simulated ? 'Local simulation · No provider calls' : 'Preview only · Nothing sent'}
          </small>
        </div>
        {scope.kind === 'retry' && (
          <p>
            Retry from run {scope.runId.slice(0, 6)}. Review the current inputs. Other marked tasks will stay
            in the queue.
          </p>
        )}
        {empty ? (
          <p>
            Open a task and choose <strong>Mark for next batch</strong> to review it here. Completed tasks
            stay out of the batch.
          </p>
        ) : (
          <>
            {launchable && options && (
              <fieldset disabled={saving}>
                <div className="ws-row">
                  <small>{preview?.origins.join(' · ') || 'Explicit selection'}</small>
                  {(!options.inheritModel || (batch && !options.inheritWorkers)) && (
                    <button
                      className="ws-btn"
                      onClick={() => {
                        show(undefined)
                        configure({
                          ...options,
                          inheritModel: true,
                          inheritWorkers: true,
                          scenario: 'normal',
                        })
                      }}
                    >
                      Use defaults
                    </button>
                  )}
                </div>
                {batch && (
                  <div className="ws-row">
                    <select
                      aria-label="Assignment mode"
                      value={options.mode}
                      onChange={(e) => {
                        show(undefined)
                        configure({ ...options, mode: e.target.value as RunSettings['mode'] })
                      }}
                    >
                      <option>Supervised</option>
                      <option>Manual</option>
                      <option>Automatic</option>
                    </select>
                    <small>
                      {manual
                        ? 'Assign each task directly. No planner call.'
                        : options.mode === 'Supervised'
                          ? 'Only the planner starts. Approve its assignments before workers run.'
                          : 'Starting approves the planner and all eligible workers without another pause.'}
                    </small>
                  </div>
                )}
                <RunOptions
                  batch={batch}
                  delegate={delegate}
                  settings={options}
                  providers={providers}
                  needed={needed}
                  change={(s) => {
                    show(undefined)
                    configure(s)
                  }}
                />
              </fieldset>
            )}
            {launchable && options && !simulated && (
              <Destinations settings={options} batch={batch} delegate={delegate} />
            )}
            {blocked && <p role="alert">{blocked}</p>}
            {invalid && (
              <p role="alert">
                Select at least one worker and allow {needed} calls{manual ? '' : ' including planning'}, up
                to 50.
              </p>
            )}
            <fieldset className={batch ? 'work-grid' : ''} disabled={saving}>
              {batch && (
                <div className="work-queue">
                  <button className="work-brief" aria-pressed={!active} onClick={() => select(undefined)}>
                    <ListChecks size={17} /> {manual ? 'Assignment summary' : 'Orchestrator brief'}
                  </button>
                  {queue.map(({ item, task }) => (
                    <div className="work-task" data-selected={task.id === active?.task.id} key={task.id}>
                      <button
                        className="work-select"
                        onClick={() => select(task.id)}
                        aria-label={'Review ' + task.title}
                        aria-pressed={task.id === active?.task.id}
                      >
                        <small>{item.title}</small>
                        <strong>{task.title}</strong>
                      </button>
                      <div className="ws-row">
                        <select
                          aria-label={'Depth for ' + task.title}
                          value={task.depth}
                          onChange={(event) => adjust(task.id, event.target.value as Depth)}
                        >
                          {depths.map((depth) => (
                            <option key={depth}>{depth}</option>
                          ))}
                        </select>
                        {scope.kind === 'batch' && (
                          <button
                            className="ws-icon"
                            title="Remove from batch"
                            aria-label={'Remove ' + task.title + ' from batch'}
                            onClick={() => adjust(task.id)}
                          >
                            <X />
                          </button>
                        )}
                      </div>
                      {options && (
                        <TaskPolicy
                          id={task.id}
                          title={task.title}
                          settings={options}
                          change={(s) => {
                            show(undefined)
                            configure(s)
                          }}
                        />
                      )}
                      {task.id === active?.task.id && <small>{depthExplanations[task.depth]}</small>}
                    </div>
                  ))}
                </div>
              )}
              <div className="dialog-stack work-material">
                {target && <Materials project={project} item={target} update={update} />}
                {batch && !target && (
                  <p>Choose a task to review its worker’s text and select linked material.</p>
                )}
                {scope.kind === 'rework' && !hasInstructions && (
                  <p>
                    Add an open instruction to request a revision. Information is already part of guidance.
                  </p>
                )}
                {message && options && launchable && (
                  <Capacity
                    text={message.text}
                    providers={providers}
                    models={
                      batch && message.taskId
                        ? options.pins[message.taskId]
                          ? [options.pins[message.taskId]]
                          : options.workers
                        : manual
                          ? []
                          : [options.model]
                    }
                  />
                )}
                {pending || (!preview && !error) ? (
                  <p role="status" className="work-pending">
                    {pending ? 'Waiting for changes to save…' : 'Preparing preview…'}
                  </p>
                ) : (
                  message && (
                    <TextPanel
                      key={preview?.digest + (message.taskId ?? '')}
                      message={message}
                      delegate={delegate}
                    />
                  )
                )}
              </div>
            </fieldset>
            {error && <p role="alert">{error}</p>}
            {preview && !pending && (
              <div className="ws-row work-save">
                {preview.current ? (
                  <>
                    <span role="status">
                      <Check size={16} /> Preview saved · {new Date(preview.savedAt!).toLocaleString()}
                      {launchable && !simulated && (
                        <strong className="provider-confirm">
                          {hosted ? 'Allows hosted calls' : 'Local server only'}
                        </strong>
                      )}
                    </span>
                    {launchable && (
                      <button
                        className="ws-btn primary"
                        onClick={launch}
                        disabled={
                          saving ||
                          running ||
                          !!invalid ||
                          !!blocked ||
                          (scope.kind === 'rework' && !hasInstructions)
                        }
                      >
                        {running
                          ? 'Run in progress'
                          : delegate
                            ? 'Start review'
                            : batch
                              ? 'Start batch'
                              : 'Run rework'}
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    {preview.savedAt ? (
                      <span role="status" className="work-stale">
                        Inputs changed since the saved preview. Review the updated text.
                      </span>
                    ) : (
                      <small>
                        {delegate
                          ? 'The review stays in Runs. Your project stays unchanged.'
                          : batch
                            ? 'Save the brief and all worker previews together.'
                            : 'Save this preview in this project.'}
                      </small>
                    )}
                    <button
                      className="ws-btn primary"
                      disabled={saving || !!invalid || !!blocked}
                      onClick={saveSnapshot}
                    >
                      <Save />{' '}
                      {saving ? 'Saving…' : preview.savedAt ? 'Refresh saved preview' : 'Save preview'}
                    </button>
                  </>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  )
}
