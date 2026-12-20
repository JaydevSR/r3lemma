import { useEffect, useState } from 'react'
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
  pending,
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
  const [targets, load] = useState<Targets>()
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
    load(undefined)
    reviewTargets(project, concerns, files, runs).then(
      (t) => {
        if (live) load(t)
      },
      () => {
        if (live) warn('Cannot verify current review targets on this device.')
      },
    )
    return () => {
      live = false
    }
  }, [project, concerns, files, runs])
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
  function steps(items: ReviewStep[]) {
    if (edit) change({ ...edit, finished: false, steps: items })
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
    if (!row || !list || (!skipped && !row.target)) return
    const steps = list.steps.map((s) =>
      s.id === row.step.id ? { ...s, mark: { skipped, stamp: row.target?.stamp ?? '', revision } } : s,
    )
    const next = left.find((r) => r.step.id !== row.step.id)
    save({ ...list, steps, current: next?.step.id, finished: false })
  }
  return (
    <Modal title="Review checklists" close={cancel}>
      <div className="dialog-stack" data-unsaved={!!edit}>
        <p>
          Private to this project on this computer. Progress tracks your place. Scientific decisions, task
          completion and approval stay separate.
        </p>
        {problem && <p role="alert">{problem}</p>}
        {!targets ? (
          <p>Checking references…</p>
        ) : edit ? (
          <>
            <label className="ws-field">
              Checklist name
              <input
                maxLength={80}
                value={edit.name}
                onChange={(e) => change({ ...edit, name: e.target.value })}
              />
            </label>
            {edit.steps.map((s, i) => {
              const choices = targets[s.kind]
              const replace = (next: ReviewStep) => steps(edit.steps.map((t) => (t === s ? next : t)))
              function move(delta: number) {
                const copy = [...edit!.steps]
                copy.splice(i, 1)
                copy.splice(i + delta, 0, s)
                steps(copy)
              }
              return (
                <div key={s.id} className="review-box dialog-stack">
                  <label className="ws-field">
                    Step {i + 1}
                    <select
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
                  {s.kind !== 'files' && (
                    <label className="ws-field">
                      Target {i + 1}
                      <select
                        value={s.target}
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
                    </label>
                  )}
                  <div className="ws-row">
                    <button className="ws-btn" disabled={!i} onClick={() => move(-1)}>
                      Move up
                    </button>
                    <button className="ws-btn" disabled={i === edit.steps.length - 1} onClick={() => move(1)}>
                      Move down
                    </button>
                    <button
                      className="ws-btn"
                      disabled={edit.steps.length === 1}
                      onClick={() => steps(edit.steps.filter((t) => t !== s))}
                    >
                      Remove step
                    </button>
                  </div>
                </div>
              )
            })}
            <div className="ws-row">
              <button className="ws-btn" onClick={() => steps([...edit.steps, stepFor('files', targets)])}>
                Add step
              </button>
              <button className="ws-btn" onClick={() => show(list?.id)}>
                Cancel edits
              </button>
              <button
                className="ws-btn primary"
                disabled={!edit.name.trim() || pending}
                onClick={() => save({ ...edit, name: edit.name.trim() })}
              >
                Save checklist
              </button>
            </div>
            {discard && (
              <div className="ws-row" role="alert">
                Discard checklist edits?
                <button className="ws-btn" onClick={() => ask(false)}>
                  Keep editing
                </button>
                <button className="ws-btn" onClick={close}>
                  Discard edits
                </button>
              </div>
            )}
          </>
        ) : (
          <>
            <div className="ws-row">
              <button className="ws-btn" onClick={() => start()}>
                New checklist
              </button>
              {list && (
                <>
                  <button className="ws-btn" onClick={() => change(list)}>
                    Edit checklist
                  </button>
                  <button className="ws-btn" onClick={() => start(list)}>
                    Duplicate checklist
                  </button>
                  <button className="ws-btn" onClick={() => confirm(!remove)}>
                    Delete checklist
                  </button>
                </>
              )}
            </div>
            {list && row && (
              <>
                <label className="ws-field">
                  Saved checklist
                  <select value={list.id} onChange={(e) => show(e.target.value)}>
                    {saved.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                </label>
                {remove && (
                  <div className="ws-row">
                    Delete this checklist and its progress?
                    <button className="ws-btn" onClick={() => confirm(false)}>
                      Keep checklist
                    </button>
                    <button
                      className="ws-btn"
                      onClick={() => {
                        const error = lists.save(lists.current().filter((l) => l.id !== list.id))
                        if (error) warn(error)
                        else show()
                      }}
                    >
                      Delete progress
                    </button>
                  </div>
                )}
                <strong role="status">
                  {list.finished && !left.length ? 'Finished · ' : ''}Step {rows.indexOf(row) + 1} of{' '}
                  {rows.length} · {rows.filter((r) => r.complete).length} completed ·{' '}
                  {rows.filter((r) => r.skipped).length} skipped · {left.length} remaining
                </strong>
                <div className="checklist-steps dialog-stack">
                  {rows.map(({ step, target, label }) => (
                    <button
                      key={step.id}
                      className="ws-btn"
                      aria-pressed={row.step === step}
                      onClick={() => go(step.id)}
                    >
                      {stepNames[step.kind]} · {label}
                      {target ? ' · ' + target.name : label !== 'Target missing' ? ' · Target missing' : ''}
                      {step.mark ? ' · Revision ' + step.mark.revision : ''}
                    </button>
                  ))}
                </div>
                {!row.target && (
                  <p>Target missing. Edit the checklist to choose another target or skip this step.</p>
                )}
                {row.label === 'Stale' && (
                  <p>The recorded target changed. Open the current target and review it again.</p>
                )}
                <div className="ws-row">
                  <button
                    className="ws-btn primary"
                    disabled={!row.target || pending}
                    onClick={() => {
                      if (row.target && save({ ...list, current: row.step.id }))
                        open(row.step.kind, row.target)
                    }}
                  >
                    Open step
                  </button>
                  <button className="ws-btn" disabled={!row.target || pending} onClick={() => mark(false)}>
                    Mark step complete
                  </button>
                  <button className="ws-btn" disabled={pending} onClick={() => mark(true)}>
                    Skip step
                  </button>
                  <button
                    className="ws-btn"
                    disabled={pending || !!left.length || list.finished}
                    onClick={() => save({ ...list, finished: true })}
                  >
                    Finish checklist
                  </button>
                </div>
              </>
            )}
          </>
        )}
      </div>
    </Modal>
  )
}
