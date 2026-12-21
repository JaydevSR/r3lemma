import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, Check, Copy, ListChecks, LockKeyhole, RefreshCw, Save, X } from 'lucide-react'
import { Capacity } from './Usage'
import { eligible, TaskPolicy } from './Assignments'
import { Modal } from './Dialogs'
import { depthExplanations } from './Inspector'
import { depths, entry, type Depth, type Item, type Project, type Update } from './model'
import { type Project as Snapshot, type WorkPreview, type WorkScope, type Simulation } from './platform/desktop'
import { Destinations, RunOptions, simulatedRun } from './Simulation'
import { missingDefault } from './model-picker/choices'
import { choiceError, destination, useProviders } from './ProviderChoice'
import { marked, related } from './workspace'
import { useWorkPreview } from './useWorkPreview'
import { displayTime } from './displayTime'
import './work-review.css'

type Props = {
  project: Project
  revision: number
  scope: WorkScope
  update: Update
  pending: boolean
  running: boolean
  display: (snapshot: Snapshot) => void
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
type Message = WorkPreview['messages'][number]

function Materials({
  project,
  item,
  update,
  message,
}: Pick<Props, 'project' | 'update'> & { item: Item; message?: Message }) {
  const available = related(project, item)
  const chosen = item.contextIds ?? []
  const hidden = chosen.filter((id) => !available.some((other) => other.id === id))
  if (!available.length && !hidden.length) return null
  const selected = available.filter((i) => chosen.includes(i.id))
  function toggle(id: string) {
    update((draft) => {
      const current = draft.items.find((i) => i.id === item.id)!
      const ids = selected.map((other) => other.id)
      current.contextIds = ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id]
    })
  }
  return (
    <details className="work-evidence">
      <summary>
        Linked material · {selected.length} of {available.length} included
      </summary>
      <div className="ws-disclosure">
        <p>
          Changes save for all tasks and rework on <strong>{item.title}</strong>. Only selected, available project
          text is included.
        </p>
        {hidden.map((id) => (
          <small key={id} className="work-caution">
            {project.items.find((i) => i.id === id)?.title || 'Missing material'} · Link unavailable · Excluded
          </small>
        ))}
        {available.map((other) => (
          <label key={other.id} className="ws-choice">
            <input type="checkbox" checked={selected.includes(other)} onChange={() => toggle(other.id)} />
            <span>{other.title}</span>
            <small>
              {other.kind} ·{' '}
              {message ? (message.evidenceIds.includes(other.id) ? 'Included' : 'Excluded') : 'Checking…'}
            </small>
          </label>
        ))}
      </div>
    </details>
  )
}

function TextPanel({ message, delegate, manual }: { message: Message; delegate: boolean; manual: boolean }) {
  const label = delegate
    ? 'Review request'
    : manual && message.role === 'orchestrator'
      ? 'Assignment summary'
      : roles[message.role]
  const text = useRef<HTMLTextAreaElement>(null)
  const [copied, mark] = useState('')
  useEffect(() => {
    if (!copied) return
    const id = window.setTimeout(() => mark(''), 2000)
    return () => clearTimeout(id)
  }, [copied])
  async function copy() {
    try {
      await navigator.clipboard.writeText(message.text)
      if (text.current) mark('Copied')
    } catch {
      text.current?.focus()
      text.current?.select()
      mark('Press Ctrl+C')
    }
  }
  return (
    <section className="work-text">
      <div className="work-recipient">
        <strong>{label}</strong>
        <small>{new TextEncoder().encode(message.text).length.toLocaleString()} bytes · UTF-8</small>
        <button className="ws-btn quiet compact" onClick={copy}>
          {copied === 'Copied' ? <Check /> : <Copy />} {copied || 'Copy text'}
        </button>
      </div>
      {manual && message.role === 'orchestrator' && (
        <small>
          Local summary only. Manual assignment skips the planner and sends only the selected worker requests.
        </small>
      )}
      <textarea ref={text} readOnly aria-label={label} value={message.text} rows={10} spellCheck={false} />
    </section>
  )
}

function RevisionList({ message, project }: { message: Message; project: Project }) {
  const find = (id: string) => project.items.find((i) => i.id === id)
  return message.sources.length ? (
    <details className="work-sources">
      <summary>Recorded sources · {message.sources.length}</summary>
      <div className="ws-disclosure">
        {message.sources.map(({ id, revision }, i) => {
          const item = find(id)
          const link = project.links.find((l) => l.id === id)
          return (
            <div key={id + '-' + i}>
              <strong>
                {item?.title ||
                  (link
                    ? [find(link.from)?.title, link.label, find(link.to)?.title].join(' → ')
                    : 'Earlier source')}
              </strong>
              <small title={revision}>{displayTime(revision)}</small>
            </div>
          )
        })}
      </div>
    </details>
  ) : null
}

export function WorkReview({ project, revision, scope, pending, update, close, started, running, display }: Props) {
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
  const empty = batch && !queue.length
  const { preview, options, operation, error, preparing, change, retry, submit } = useWorkPreview(
    project.id,
    revision,
    scope,
    pending || empty,
    started,
    display,
  )
  const saving = !!operation
  const message = preview?.messages.find((m) => !batch || (m.taskId ?? undefined) === active?.task.id)
  const totalBytes = useMemo(
    () => preview?.messages.reduce((n, m) => n + new TextEncoder().encode(m.text).length, 0) ?? 0,
    [preview?.messages],
  )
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
  const invalid = batch && options && (!options.workers.length || options.limit < needed || options.limit > 50)
  const hasInstructions = target?.comments.some((c) => c.kind === 'instruction' && !c.resolved)

  const recipient =
    options &&
    (batch && active
      ? options.pins[active.task.id]
        ? [options.pins[active.task.id]]
        : eligible(options, active.task.id)
      : manual
        ? []
        : [options.model])
  const destinationLabel =
    options && launchable
      ? batch && active
        ? [
            options.localOnly.includes(active.task.id) ? 'Local only' : '',
            options.pins[active.task.id] ? 'Assigned' : manual ? 'Choose a worker' : 'Eligible',
            recipient?.map(destination).join(', ') || 'No eligible worker',
          ]
            .filter(Boolean)
            .join(' · ')
        : manual
          ? 'No planner call'
          : destination(options.model)
      : ''
  const plan =
    scope.kind === 'retry'
      ? 'Retry · ' + scope.runId.slice(0, 8)
      : scope.kind === 'selected'
        ? 'Selected tasks'
        : delegate
          ? 'Original result · ' + scope.runId.slice(0, 8)
          : scope.kind === 'rework'
            ? 'Revision request'
            : batch
              ? 'Next batch'
              : 'Context'
  const warning =
    error ||
    (invalid
      ? 'Select at least one worker and allow ' +
        needed +
        ' calls' +
        (manual ? '' : ' including planning') +
        ', up to 50.'
      : blocked) ||
    (scope.kind === 'rework' && !hasInstructions
      ? 'Add an open instruction to request a revision. Information is already part of guidance.'
      : '')
  const canStart = !!preview?.current && launchable && !running && !saving && !pending && !warning
  const detail = useRef<HTMLDivElement>(null)
  const messageBox = useRef<HTMLDivElement>(null)
  const toolbar = useRef<HTMLElement>(null)
  function inspect(id?: string) {
    select(id)
    requestAnimationFrame(() => {
      if (detail.current && messageBox.current) {
        const panel = detail.current
        const rect = messageBox.current.getBoundingClientRect()
        const bounds = panel.getBoundingClientRect()
        if (rect.top < bounds.top || rect.bottom > bounds.bottom) panel.scrollTop += rect.top - bounds.top - 8
      }
    })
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

  function focusSummary() {
    detail.current?.scrollTo({ top: 0 })
    detail.current?.focus({ preventScroll: true })
  }
  useEffect(() => {
    if (!preview?.current || operation) return
    if (document.activeElement === document.body) toolbar.current?.focus({ preventScroll: true })
  }, [preview?.current, operation])
  const scopeDescription =
    scope.kind === 'context' && scope.taskId ? target?.tasks.find((t) => t.id === scope.taskId)?.title : undefined
  return (
    <Modal title={title} close={saving ? undefined : close}>
      <div className="dialog-stack work-review" data-busy={saving} data-batch={batch} data-empty={empty}>
        <header className="work-intro" ref={toolbar} tabIndex={-1}>
          <div className="work-scope">
            <strong>
              {batch
                ? queue.length + (queue.length === 1 ? ' marked task' : ' marked tasks')
                : scopeDescription || target?.title || plan}
            </strong>
            <small>{delegate ? project.title : plan + ' · ' + project.title}</small>
          </div>
          <div className="work-intent">
            <small>
              <LockKeyhole size={13} aria-hidden />{' '}
              {launchable && simulated ? 'Local simulation · No provider calls' : 'Preview only · Nothing sent'}
            </small>
            {!!destinationLabel && (
              <span tabIndex={0} title={destinationLabel}>
                {destinationLabel}
              </span>
            )}
          </div>
        </header>
        {empty ? (
          <section className="work-empty">
            <ListChecks size={24} aria-hidden />
            <strong>
              {scope.kind === 'batch' ? 'Nothing marked for this batch' : 'No unfinished tasks in this selection'}
            </strong>
            <p>
              Open a task and choose <strong>Mark for next batch</strong> to review it here. Completed tasks stay
              out of the batch.
            </p>
            <button type="button" className="ws-btn" data-focus onClick={close}>
              Back to project
            </button>
          </section>
        ) : (
          <>
            <fieldset className={batch ? 'work-grid work-layout' : 'work-layout'} disabled={saving}>
              {batch && (
                <div className="work-queue" role="group" aria-label="Marked tasks">
                  <button
                    className="work-brief"
                    type="button"
                    aria-pressed={!active}
                    data-focus
                    onClick={() => inspect()}
                  >
                    <ListChecks size={16} /> {manual ? 'Assignment summary' : 'Orchestrator brief'}
                  </button>
                  {queue.map(({ item, task }, i) => (
                    <div className="work-task" data-selected={task.id === active?.task.id} key={task.id}>
                      <div className="work-task-head">
                        <div className="work-task-name">
                          <small>
                            {i + 1} · {item.title}
                          </small>
                          <button
                            className="work-select"
                            onClick={() => inspect(task.id)}
                            aria-label={'Review ' + task.title}
                            aria-description={'Task ' + (i + 1) + ' of ' + queue.length + ' · ' + item.title}
                            aria-pressed={task.id === active?.task.id}
                          >
                            <strong>{task.title}</strong>
                          </button>
                        </div>
                        {scope.kind === 'batch' && (
                          <button
                            className="ws-icon compact"
                            title="Remove from batch"
                            aria-label={'Remove ' + task.title + ' from batch'}
                            onClick={() => adjust(task.id)}
                          >
                            <X />
                          </button>
                        )}
                      </div>
                      <label className="work-depth">
                        Depth
                        <select
                          aria-label={'Depth for ' + task.title}
                          value={task.depth}
                          onChange={(e) => adjust(task.id, e.target.value as Depth)}
                        >
                          {depths.map((depth) => (
                            <option key={depth}>{depth}</option>
                          ))}
                        </select>
                      </label>
                      {options && (
                        <TaskPolicy
                          id={task.id}
                          title={task.title}
                          settings={options}
                          change={(s) => {
                            select(task.id)
                            change(s)
                          }}
                        />
                      )}
                      {task.id === active?.task.id && <small>{depthExplanations[task.depth]}</small>}
                    </div>
                  ))}
                </div>
              )}
              <div
                className="work-material"
                ref={detail}
                tabIndex={0}
                role="region"
                aria-label="Request and destination"
              >
                {scope.kind === 'retry' && (
                  <p>
                    Retry from run {scope.runId.slice(0, 6)}. Review the current inputs. Other marked tasks will
                    stay in the queue.
                  </p>
                )}
                {launchable && options && (
                  <div className="work-settings">
                    {batch && (
                      <div className="work-mode">
                        <label className="ws-field">
                          Assignment mode
                          <select
                            aria-label="Assignment mode"
                            value={options.mode}
                            onChange={(e) => change({ ...options, mode: e.target.value as typeof options.mode })}
                          >
                            <option>Supervised</option>
                            <option>Manual</option>
                            <option>Automatic</option>
                          </select>
                        </label>
                        <div className="work-explain">
                          <strong>
                            {needed} of {options.limit} calls · Enforced
                          </strong>
                          <small>
                            {manual
                              ? 'Assign each task directly. No planner call.'
                              : options.mode === 'Supervised'
                                ? 'Only the planner starts. Approve its assignments before workers run.'
                                : 'Starting approves the planner and all eligible workers without another pause.'}
                          </small>
                        </div>
                      </div>
                    )}
                    <RunOptions
                      batch={batch}
                      delegate={delegate}
                      settings={options}
                      providers={providers}
                      needed={needed}
                      change={change}
                    />
                    <div className="work-defaults">
                      <small className="work-origins">
                        {preview
                          ? [
                              ...preview.origins.filter((o) => !manual || !o.startsWith('Model ·')),
                              !options.inheritModel && !manual ? 'Model · Explicit selection' : '',
                              batch && !options.inheritWorkers ? 'Workers · Explicit selection' : '',
                            ]
                              .filter(Boolean)
                              .map((origin) => (
                                <span key={origin}>{origin.charAt(0).toUpperCase() + origin.slice(1)}</span>
                              ))
                          : 'Checking choices…'}
                      </small>
                      {(!options.inheritModel || (batch && !options.inheritWorkers)) && (
                        <button
                          type="button"
                          className="ws-btn quiet compact"
                          onClick={() =>
                            change({ ...options, inheritModel: true, inheritWorkers: true, scenario: 'normal' })
                          }
                        >
                          Use defaults
                        </button>
                      )}
                    </div>
                  </div>
                )}
                {launchable && options && !simulated && (
                  <Destinations settings={options} batch={batch} delegate={delegate} />
                )}
                <div className="work-document" ref={messageBox}>
                  {active && (
                    <div className="work-paper-heading">
                      <strong>{active.task.title}</strong>
                      <small>
                        {active.item.title} · {active.task.depth}
                      </small>
                    </div>
                  )}
                  {target && (
                    <Materials key={target.id} project={project} item={target} update={update} message={message} />
                  )}
                  {batch && !target && <p>Choose a task to review its worker’s text and select linked material.</p>}
                  {message && options && launchable && (
                    <Capacity text={message.text} providers={providers} models={recipient ?? []} />
                  )}
                  {message && (
                    <TextPanel
                      key={preview?.digest + (message.taskId ?? '')}
                      message={message}
                      delegate={delegate}
                      manual={manual}
                    />
                  )}
                  {message && <RevisionList message={message} project={project} />}
                  {!message && (preparing || pending) && (
                    <div role="status" className="work-pending">
                      {pending ? 'Waiting for changes to save…' : 'Preparing preview…'}
                    </div>
                  )}
                </div>
              </div>
            </fieldset>
            <footer className="work-save">
              <div className="work-receipt" tabIndex={0}>
                {warning && <p role="alert">{warning}</p>}
                {preview?.current ? (
                  <span role="status">
                    <Check size={16} aria-hidden /> Preview saved · {displayTime(preview.savedAt!)} ·{' '}
                    {preview.digest.slice(0, 10)}
                    {launchable && !simulated && (
                      <strong className="provider-confirm">
                        {hosted ? 'Allows hosted calls' : 'Local server only'}
                      </strong>
                    )}
                  </span>
                ) : preview?.savedAt ? (
                  <span role="status" className="work-stale">
                    Inputs changed since the saved preview. Review the updated text.
                  </span>
                ) : preview && !warning ? (
                  <small>
                    {delegate
                      ? 'The review stays in Runs. Your project stays unchanged.'
                      : batch
                        ? 'Save the brief and all worker previews together.'
                        : 'Save this preview in this project.'}
                  </small>
                ) : null}
                {preview && (
                  <small className="work-identity">
                    Project revision {revision} · {preview.messages.length - (manual ? 1 : 0)}{' '}
                    {preview.messages.length - (manual ? 1 : 0) === 1 ? 'request' : 'requests'} ·{' '}
                    {totalBytes.toLocaleString()} bytes{manual ? ' including local summary' : ''}
                  </small>
                )}
              </div>
              <div className="work-actions">
                {error && (
                  <button className="ws-btn" onClick={retry} disabled={saving || pending}>
                    <RefreshCw />
                    {operation === 'reload' ? 'Preparing…' : 'Prepare again'}
                  </button>
                )}
                {!preview?.current && !error && (
                  <button type="button" className="ws-btn quiet" onClick={close} disabled={saving}>
                    Cancel
                  </button>
                )}
                {preview?.current && (
                  <button
                    type="button"
                    className="ws-btn quiet"
                    onClick={launchable ? focusSummary : close}
                    disabled={saving}
                  >
                    {launchable ? 'Review scope' : 'Done'}
                  </button>
                )}
                {preview?.current && launchable && (
                  <button
                    type="button"
                    className="ws-btn primary"
                    disabled={!canStart}
                    onKeyDown={(event) => {
                      if (event.repeat || event.nativeEvent.isComposing || event.keyCode === 229)
                        event.preventDefault()
                    }}
                    onClick={(event) => {
                      if (canStart && event.detail <= 1) void submit('start')
                    }}
                  >
                    {operation === 'start'
                      ? 'Starting…'
                      : running
                        ? 'Run in progress'
                        : delegate
                          ? 'Start review'
                          : batch
                            ? 'Start batch'
                            : 'Run rework'}{' '}
                    <ArrowRight />
                  </button>
                )}
                {preview && !preview.current && (
                  <button
                    type="button"
                    className="ws-btn primary"
                    onClick={() => {
                      if (!saving && !invalid && !blocked) void submit('save')
                    }}
                    disabled={saving || !!invalid || !!blocked}
                  >
                    <Save />{' '}
                    {operation === 'save' ? 'Saving…' : preview.savedAt ? 'Refresh saved preview' : 'Save preview'}
                  </button>
                )}
              </div>
            </footer>
          </>
        )}
      </div>
    </Modal>
  )
}
