import { usePaneFocus } from '../usePaneFocus'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, ArrowUpRight, Copy, ListChecks, Pencil, Plus, Trash2 } from 'lucide-react'
import { progress } from '../decisions'
import './checklists.css'
import { Modal } from '../Dialogs'
import type { Concern, Files } from '../impact'
import { uid, type Project } from '../model'
import type { Simulation } from '../platform/desktop'
import {
  stepNames,
  kinds,
  lists,
  stepFor,
  reviewState,
  reviewTargets,
  type Checklist,
  type Targets,
  type Target,
  type Kind,
  type ReviewStep,
} from './reviewSteps'

export function ReviewChecklists({
  project,
  concerns,
  files,
  runs,
  revision,
  close,
  open,
  pending: waiting,
}: {
  project: Project
  concerns: Concern[]
  files: Files
  runs: Simulation[]
  revision: number
  close: () => void
  open: (kind: Kind, target: Target) => void
  pending: boolean
}) {
  const source = useMemo(() => ({ project, concerns, files, runs }), [project, concerns, files, runs])
  const [loaded, load] = useState<{ source: typeof source; values: Targets }>()
  const targets = loaded?.values
  const pending = waiting || source !== loaded?.source
  const [problem, warn] = useState('')
  const saved = lists.useValue().filter((l) => l.project === project.id)
  const [id, select] = useState<string | undefined>(saved[0]?.id)
  const list = saved.find((l) => l.id === id) ?? saved[0]
  const [edit, change] = useState<Checklist>()
  const [cursor, go] = useState<string>()
  const [remove, confirm] = useState(false)
  const [discard, ask] = useState(false)
  useEffect(() => {
    let live = true
    reviewTargets(project, concerns, files, runs).then(
      (t) => {
        if (live) load({ source, values: t })
      },
      () => {
        if (live) warn('Cannot verify current review targets on this device.')
      },
    )
    return () => {
      live = false
    }
  }, [source])
  function cancel() {
    if (edit) ask(true)
    else close()
  }
  function show(next?: string) {
    select(next)
    go(undefined)
    change(undefined)
    ask(false)
    confirm(false)
    warn('')
  }
  function save(next: Checklist) {
    const error = lists.save([next, ...lists.current().filter((l) => l.id !== next.id)])
    if (error) {
      warn(error)
      return false
    }
    show(next.id)
    return true
  }
  function start(template?: Checklist) {
    if (!targets) return
    change({
      id: uid(),
      project: project.id,
      finished: false,
      name: template ? template.name.slice(0, 70) + ' copy' : 'Correction review',
      steps: template
        ? template.steps.map((s) => ({ ...s, id: uid(), mark: undefined }))
        : kinds.map((k) => stepFor(k, targets)),
    })
  }
  const rows = list && targets ? list.steps.map((s) => reviewState(s, targets)) : []
  const left = rows.filter((r) => r.remaining)
  const row =
    rows.find((r) => r.step.id === cursor) ??
    left.find((r) => r.step.mark) ??
    left.find((r) => r.step.id === list?.current) ??
    left[0] ??
    rows.at(-1)
  function mark(skipped: boolean) {
    if (pending || !row || !list || (!skipped && !row.target)) return
    const steps = list.steps.map((s) =>
      s.id === row.step.id ? { ...s, mark: { skipped, stamp: row.target?.stamp ?? '', revision } } : s,
    )
    const next = left.find((r) => r.step.id !== row.step.id)
    save({ ...list, steps, current: next?.step.id, finished: false })
  }
  const stats = concerns.map((c) => progress(project, c))
  const outstanding = stats.reduce((sum, c) => sum + c.remaining, 0)
  const unsigned = stats.filter((c) => !c.resolved).length
  const completed = rows.filter((r) => r.complete).length
  const skipped = rows.filter((r) => r.skipped).length
  const panel = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (edit || !targets) return
    const selected = panel.current?.querySelector<HTMLElement>('[aria-pressed=true]')
    selected?.scrollIntoView({ block: 'nearest' })
    if (!panel.current?.contains(document.activeElement))
      (selected ?? panel.current?.querySelector<HTMLElement>('.new-list'))?.focus({ preventScroll: true })
  }, [edit?.id, list?.id, row?.step.id, !!targets])
  return (
    <Modal title="Review checklists" close={cancel}>
      <div className="checklist" ref={panel} data-unsaved={!!edit}>
        <header className="checklist-scope">
          <div>
            <strong>{project.title}</strong>
            <small>On this computer · Revision {revision}</small>
          </div>
          <div>
            <span>
              {outstanding} {outstanding === 1 ? 'decision' : 'decisions'} outstanding · {unsigned}{' '}
              {unsigned === 1 ? 'concern' : 'concerns'} open
            </span>
            <small>Finishing a checklist leaves decisions, tasks and sign-off unchanged.</small>
          </div>
        </header>
        {problem && <p role="alert">{problem}</p>}
        {!targets ? (
          <p role="status">Checking references…</p>
        ) : edit ? (
          <StepEditor
            edit={edit}
            targets={targets}
            change={change}
            submit={save}
            cancel={() => show(list?.id)}
            pending={pending}
          />
        ) : (
          <>
            <div className="checklist-head">
              {list && (
                <label className="ws-field">
                  Saved checklist
                  <select className="ws-input" value={list.id} onChange={(e) => show(e.target.value)}>
                    {saved.map((l, i) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                        {saved.some((other) => other.id !== l.id && other.name === l.name) ? ' · ' + (i + 1) : ''}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <div className="ws-row">
                <button className="ws-btn new-list" onClick={() => start()}>
                  <Plus /> New checklist
                </button>
                {list && (
                  <>
                    <button
                      className="ws-icon"
                      aria-label="Edit checklist"
                      title="Edit checklist"
                      onClick={() => change(list)}
                    >
                      <Pencil />
                    </button>
                    <button
                      className="ws-icon"
                      aria-label="Duplicate checklist"
                      title="Duplicate checklist"
                      onClick={() => start(list)}
                    >
                      <Copy />
                    </button>
                    <button
                      className="ws-icon"
                      aria-label="Delete checklist"
                      title="Delete checklist"
                      onClick={() => confirm(true)}
                    >
                      <Trash2 />
                    </button>
                  </>
                )}
              </div>
            </div>
            {list && row ? (
              <>
                <div className="checklist-coverage">
                  <strong role="status">
                    {list.finished && !left.length ? 'Finished · ' : ''}Step {rows.indexOf(row) + 1} of{' '}
                    {rows.length} · {completed} completed · {skipped} skipped · {left.length} remaining
                  </strong>
                  <progress max={rows.length} value={completed + skipped} aria-label="Steps completed or skipped" />
                </div>
                <div className="checklist-content checklist-steps">
                  {rows.map(({ step, target, label, changedAfterSkip }, i) => (
                    <button
                      key={step.id}
                      aria-pressed={row.step === step}
                      className="checklist-step"
                      onClick={() => {
                        if (save({ ...list, current: step.id })) go(step.id)
                      }}
                    >
                      <span className="step-number" aria-hidden>
                        {i + 1}
                      </span>
                      <span>
                        <strong data-state={label}>
                          {stepNames[step.kind]} · {label}
                        </strong>
                        <span>
                          {target
                            ? target.name
                            : label !== 'Target missing'
                              ? 'Target missing'
                              : 'Choose a replacement or skip this step.'}
                        </span>
                        {changedAfterSkip && <small>The target changed after you skipped it.</small>}
                      </span>
                      {step.mark && <small>Revision {step.mark.revision}</small>}
                    </button>
                  ))}
                </div>
                {(!row.target || row.label === 'Stale') && (
                  <p className="checklist-warning">
                    {!row.target
                      ? 'Target missing. Edit the checklist to choose another target or skip this step.'
                      : 'The recorded target changed. Open the current target and review it again.'}
                  </p>
                )}
                <footer className="checklist-actions">
                  <button
                    className={'ws-btn' + (left.length ? ' primary' : '')}
                    disabled={!row.target || pending}
                    onClick={() => {
                      if (row.target && save({ ...list, current: row.step.id })) open(row.step.kind, row.target)
                    }}
                  >
                    Open step <ArrowUpRight />
                  </button>
                  <button
                    className="ws-btn"
                    disabled={!row.target || pending || row.complete}
                    onClick={() => mark(false)}
                  >
                    Mark step complete
                  </button>
                  <button className="ws-btn quiet" disabled={pending || row.skipped} onClick={() => mark(true)}>
                    Skip step
                  </button>
                  <button
                    className={'ws-btn checklist-finish' + (!left.length && !list.finished ? ' primary' : '')}
                    disabled={pending || !!left.length || list.finished}
                    onClick={() => save({ ...list, finished: true })}
                  >
                    Finish checklist
                  </button>
                </footer>
              </>
            ) : (
              <div className="checklist-content checklist-empty">
                <ListChecks size={28} aria-hidden />
                <h3>Keep your place in a review</h3>
                <p>
                  Choose the file checks, changes and passages to revisit. You can pause after any step and resume
                  here.
                </p>
              </div>
            )}
          </>
        )}
        {discard && (
          <Modal title="Discard checklist edits?" close={() => ask(false)}>
            <div className="dialog-stack">
              <p>The last saved checklist and its progress will remain on this device.</p>
              <div className="ws-row">
                <button data-focus className="ws-btn primary" onClick={() => ask(false)}>
                  Keep editing
                </button>
                <button className="ws-btn danger" onClick={close}>
                  Discard edits
                </button>
              </div>
            </div>
          </Modal>
        )}
        {remove && list && (
          <Modal title="Delete this checklist and its progress?" close={() => confirm(false)}>
            <div className="dialog-stack">
              <p>Remove “{list.name}” from this device. Recorded decisions stay in the project.</p>
              {problem && <p role="alert">{problem}</p>}
              <div className="ws-row">
                <button data-focus className="ws-btn" onClick={() => confirm(false)}>
                  Keep checklist
                </button>
                <button
                  className="ws-btn danger"
                  onClick={() => {
                    const error = lists.save(lists.current().filter((l) => l.id !== list.id))
                    if (error) warn(error)
                    else show()
                  }}
                >
                  Delete progress
                </button>
              </div>
            </div>
          </Modal>
        )}
      </div>
    </Modal>
  )
}

function StepEditor({
  edit,
  targets,
  change,
  cancel,
  submit,
  pending,
}: {
  edit: Checklist
  targets: Targets
  change: (next: Checklist) => void
  cancel: () => void
  submit: (next: Checklist) => void
  pending: boolean
}) {
  const name = useRef<HTMLInputElement>(null)
  const rows = useRef<HTMLDivElement>(null)
  const focusPane = usePaneFocus()
  useLayoutEffect(() => name.current?.focus(), [])
  function steps(items: ReviewStep[], focus?: number) {
    change({ ...edit, finished: false, steps: items })
    if (focus !== undefined)
      focusPane(() => {
        const field = rows.current?.querySelectorAll<HTMLSelectElement>('[data-step]')[focus]
        field?.focus()
        field?.scrollIntoView({ block: 'nearest' })
      })
  }
  return (
    <>
      <div className="checklist-head">
        <label className="ws-field">
          Checklist name
          <input
            className="ws-input"
            ref={name}
            maxLength={80}
            value={edit.name}
            onChange={(e) => change({ ...edit, name: e.target.value })}
          />
        </label>
        <button
          className="ws-btn"
          onClick={() => steps([...edit.steps, stepFor('files', targets)], edit.steps.length)}
        >
          <Plus /> Add step
        </button>
      </div>
      <div className="checklist-content" ref={rows}>
        {edit.steps.map((s, i) => {
          const choices = targets[s.kind]
          const selected = choices.find((t) => t.id === s.target)
          const replace = (next: ReviewStep) => steps(edit.steps.map((t) => (t === s ? next : t)))
          function move(delta: number) {
            const copy = [...edit.steps]
            copy.splice(i, 1)
            copy.splice(i + delta, 0, s)
            steps(copy, i + delta)
          }
          return (
            <div key={s.id} className="checklist-editor" role="group" aria-label={'Step ' + (i + 1)}>
              <label className="ws-field">
                Step {i + 1}
                <select
                  className="ws-input"
                  data-step
                  value={s.kind}
                  onChange={(e) => replace({ ...stepFor(e.target.value as Kind, targets), id: s.id })}
                >
                  {kinds.map((k) => (
                    <option key={k} value={k}>
                      {stepNames[k]}
                    </option>
                  ))}
                </select>
              </label>
              {s.kind === 'files' ? (
                <p>All recorded file versions in this project.</p>
              ) : (
                <label className="ws-field">
                  Target {i + 1}
                  <select
                    className="ws-input"
                    value={s.target}
                    title={selected?.name}
                    onChange={(e) => replace({ ...s, target: e.target.value, mark: undefined })}
                  >
                    {!choices.some((t) => t.id === s.target) && (
                      <option value={s.target}>Target missing · Choose a replacement or skip</option>
                    )}
                    {choices.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                  {(!selected || selected.name.length > 32) && (
                    <small>
                      {selected?.name || 'Target missing · Choose another target or skip this step after saving.'}
                    </small>
                  )}
                </label>
              )}
              <div className="ws-row">
                <button
                  className="ws-icon"
                  aria-label="Move up"
                  title="Move up"
                  disabled={!i}
                  onClick={() => move(-1)}
                >
                  <ArrowUp />
                </button>
                <button
                  className="ws-icon"
                  aria-label="Move down"
                  title="Move down"
                  disabled={i === edit.steps.length - 1}
                  onClick={() => move(1)}
                >
                  <ArrowDown />
                </button>
                <button
                  className="ws-icon"
                  aria-label="Remove step"
                  title="Remove step"
                  disabled={edit.steps.length === 1}
                  onClick={() =>
                    steps(
                      edit.steps.filter((t) => t !== s),
                      Math.min(i, edit.steps.length - 2),
                    )
                  }
                >
                  <Trash2 />
                </button>
              </div>
            </div>
          )
        })}
      </div>
      <footer className="checklist-actions">
        <small>
          {edit.steps.length} {edit.steps.length === 1 ? 'step' : 'steps'} · Changing a target resets its progress.
        </small>
        <button className="ws-btn quiet" onClick={cancel}>
          Cancel edits
        </button>
        <button
          className="ws-btn primary"
          disabled={!edit.name.trim() || pending}
          onClick={() => submit({ ...edit, name: edit.name.trim() })}
        >
          Save checklist
        </button>
      </footer>
    </>
  )
}
