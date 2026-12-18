import type { Project, Update } from './model'
import { Modal } from './Dialogs'
import { Decisions } from './DecisionPanel'
import { Routes } from './ImpactPanel'
import { progress } from './decisions'
import { root } from './workspace'
import type { Concern } from './impact'

export type Reminder = {
  run: string
  task: string
  title: string
  finding?: string
  digest: string
  changes: string[]
}
type Props = {
  problem: string
  project: Project
  update: Update
  pending: boolean
  list: Concern[]
  reminders: Reminder[]
  open: (id: string) => void
  runs: (id: string, task?: string) => void
  close: () => void
  refresh: () => void
  focus: string
  remember: (key: string) => void
}
export function ReviewInbox({
  problem,
  project,
  update,
  pending,
  list,
  reminders,
  open,
  runs,
  close,
  refresh,
  focus,
  remember,
}: Props) {
  const rows = list.map((c) => ({ c, ...progress(project, c) }))
  const unresolved = rows.filter((r) => !r.resolved)
  const resolved = rows.filter((r) => r.resolved)
  const count = unresolved.length + reminders.length
  function row({ c, targets, remaining }: (typeof rows)[number]) {
    const results = targets.filter((t) => t.item.kind === 'Result').length
    return (
      <details
        className="review-box"
        key={c.key}
        open={focus === c.key}
        onToggle={(e) => {
          if (e.currentTarget.open) remember(c.key)
        }}
      >
        <summary data-focus={focus === c.key ? true : undefined}>
          {c.name} · {c.reason}
          <small>
            {results} {results === 1 ? 'finding' : 'findings'} · {targets.length - results}{' '}
            {targets.length - results === 1 ? 'passage' : 'passages'} ·{' '}
            {remaining
              ? remaining + ' awaiting decisions'
              : progress(project, c).resolved
                ? 'Signed off'
                : 'Ready for sign-off'}
          </small>
        </summary>
        <Routes concern={c} project={project} open={open} />
        <Decisions project={project} update={update} pending={pending} concern={c} />
      </details>
    )
  }
  return (
    <Modal title="Review inbox" close={close}>
      <div className="dialog-stack">
        <div className="ws-row">
          <strong>
            {count ? count + (count === 1 ? ' open concern' : ' open concerns') : 'No open concerns'}
          </strong>
          <button className="ws-btn" onClick={refresh}>
            Check files
          </button>
        </div>
        {problem && <p role="alert">{problem}</p>}
        {unresolved.map(row)}
        {reminders.map((r) => (
          <details
            className="review-box"
            key={r.digest}
            open={focus === r.digest}
            onToggle={(e) => {
              if (e.currentTarget.open) remember(r.digest)
            }}
          >
            <summary data-focus={focus === r.digest ? true : undefined}>{r.title} · Earlier evidence</summary>
            <p>{r.changes.join(' · ')}</p>
            <button className="ins-text" onClick={() => runs(r.run, r.task)}>
              Compare original answer
            </button>
            {r.finding && project.items.some((i) => i.id === r.finding) && (
              <button className="ins-text" onClick={() => open(r.finding!)}>
                Open finding
              </button>
            )}
            <button
              className="ins-button"
              disabled={pending}
              onClick={() =>
                update((p) => {
                  const i = root(p)
                  i.dismissedAnswers = [...(i.dismissedAnswers ?? []), r.digest]
                })
              }
            >
              Keep in Runs
            </button>
          </details>
        ))}
        {!!resolved.length && (
          <details open={resolved.some((r) => r.c.key === focus)}>
            <summary>Signed off · {resolved.length}</summary>
            {resolved.map(row)}
          </details>
        )}
      </div>
    </Modal>
  )
}
