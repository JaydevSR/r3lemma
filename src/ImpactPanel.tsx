import { RichText } from './RichText'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, ArrowUpRight, GitBranch } from 'lucide-react'
import { useFileChecks } from './useFileChecks'
import { Decisions, type InboxActions } from './DecisionPanel'
import { progress } from './decisions'
import { comparisonIdentity, concerns, fileEvidence, graph, type Concern, type Edge } from './impact'
import { CompareConcern } from './EvidenceComparison'
import { assessment } from './review'
import { displayTime } from './displayTime'
import { fileLabel, type Project } from './model'
import type { ReviewProps } from './Assessment'

export function useImpact(project: Project) {
  const { versions, snapshots } = useMemo(() => fileEvidence(project), [project])
  const { files, refresh, checking, error } = useFileChecks(project.id, versions)
  const list = useMemo(() => concerns(project, files), [project, files])
  const unchecked = versions.some((v) => files.get(v.path)?.state === 'unchecked')
  const coverage = [
    checking && 'Checking files…',
    error && 'File checks failed.',
    unchecked && 'Some files are unverified on this device.',
    snapshots && 'Some sources are snapshots only. Record a version on the Data item to check the file.',
  ].filter(Boolean).join(' ')
  return { list, files, refresh, checking, error, coverage }
}
// Stored only in the open project's navigation trail. Raw concern keys can
// include private evidence and never belong in a device preference.
export type ReviewStop = {
  concern: string
  target: string
  path: number
  source: string
  comparing: boolean
  history: boolean
}
export type ReviewPosition = {
  returning?: ReviewStop
  rememberStop: (stop: ReviewStop) => void
}

type Props = Pick<ReviewProps, 'project' | 'open' | 'update' | 'pending'> & ReviewPosition

function Step({ edge, project }: { edge: Edge; project: Project }) {
  const { pin, dependency: d } = edge
  const source = project.items.find((i) => i.id === edge.source)
  const file = pin && source?.versions?.find((v) => v.id === pin.versionId)
  return (
    <>
      {pin && (
        <small title={file?.sha256}>
          Pinned input ·{' '}
          {file
            ? [fileLabel(file.path), file.revision || displayTime(file.recorded)].join(' · ')
            : 'Recorded version unavailable'}
        </small>
      )}
      {d && (
        <small title={d.revision}>
          {['Confirmed dependency', d.locator || d.link?.locator, displayTime(d.revision)]
            .filter(Boolean)
            .join(' · ')}
        </small>
      )}
    </>
  )
}

export function Routes({
  project,
  open,
  concern: c,
  update,
  pending,
  inbox,
  initialCompare = false,
  superseded = false,
  currentId,
  protect,
  returning,
  rememberStop,
}: Props & {
  concern: Concern
  initialCompare?: boolean
  inbox?: InboxActions
  superseded?: boolean
  currentId?: string
  protect?: (dirty: boolean) => void
}) {
  const saved = returning?.concern === c.key ? returning : undefined
  const { targets, history } = progress(project, c)
  const [selected, select] = useState(saved?.target ?? targets.find((t) => !t.done)?.key ?? targets[0]?.key)
  const [route, go] = useState(saved?.path ?? 0)
  const [comparing, compare] = useState(saved?.comparing ?? initialCompare)
  const [historyOpen, showHistory] = useState(saved?.history ?? false)
  const [dirty, edit] = useState(false)
  const flow = useRef<HTMLOListElement>(null)
  const target = targets.find((t) => t.key === selected) ?? targets[0]
  useEffect(() => {
    if (target)
      inbox?.position?.({
        concern: c.key,
        source: '',
        target: target.key,
        path: route,
        comparing,
        history: historyOpen,
      })
  }, [target?.key, route, comparing, historyOpen, c.key])
  useEffect(() => {
    if (!saved?.source) return
    const frame = requestAnimationFrame(() => {
      const previous = Array.from(flow.current?.querySelectorAll('button') ?? []).find(
        (el) => el.dataset.source === saved.source,
      )
      previous?.focus()
      previous?.scrollIntoView({ block: 'nearest' })
    })
    return () => cancelAnimationFrame(frame)
  }, [])
  if (!target) return <p role="status">No affected material is available.</p>
  const path = target.paths[route] ?? target.paths[0]
  const { item } = target
  const passage = target.quote || assessment(item).claim || item.summary || item.objective
  const objection = history.find((h) => h.record.action === 'Objection')?.record
  return (
    <div className="review-stack review-route ws-disclosure">
      {objection && (
        <div className="review-note">
          <small title={objection.created}>Objection · {displayTime(objection.created)}</small>
          <div>
            <RichText>{objection.reason}</RichText>
          </div>
          {objection.evidence && (
            <blockquote>
              <RichText>{objection.evidence}</RichText>
            </blockquote>
          )}
          {objection.correction && <p>Proposed correction · {objection.correction}</p>}
        </div>
      )}
      <div className="review-target">
        <label className="ws-field">
          Review target
          <select
            value={target.key}
            disabled={pending || dirty}
            aria-label="Review target"
            onChange={(e) => {
              select(e.target.value)
              go(0)
            }}
          >
            {targets.map((t, i) => (
              <option key={t.key} value={t.key}>
                {t.done ? '✓ ' : ''}
                {i + 1}. {t.item.title} {t.quote || t.locator ? ' · ' + (t.quote || t.locator) : ''}
              </option>
            ))}
          </select>
        </label>
        {target.paths.length > 1 && (
          <label className="ws-field">
            Evidence path
            <select value={route} onChange={(e) => go(Number(e.target.value))}>
              {target.paths.map((p, i) => (
                <option key={i} value={i}>
                  {i + 1} of {target.paths.length} ·{' '}
                  {p.ids.length === 2
                    ? p.locator || 'Direct'
                    : p.ids
                        .slice(1, -1)
                        .map((id) => project.items.find((it) => it.id === id)?.title)
                        .join(' → ')}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <ol ref={flow} className="review-path" aria-label="Evidence path">
        {path.ids.map((id, i) => {
          const node = project.items.find((n) => n.id === id)
          const edge = path.steps?.[i]
          return (
            <li key={id}>
              {!!i && <ArrowRight aria-label="affects" size={16} />}
              <div>
                <button
                  className="review-link-button"
                  data-source={id}
                  aria-current={currentId === id ? 'location' : undefined}
                  disabled={!node || pending || dirty || currentId === id}
                  onClick={() => {
                    rememberStop({
                      concern: c.key,
                      target: target.key,
                      path: route,
                      source: id,
                      comparing,
                      history: historyOpen,
                    })
                    open(id)
                  }}
                >
                  {node?.title ?? c.name}
                  {currentId !== id && <ArrowUpRight aria-hidden />}
                </button>
                {edge ? (
                  <Step edge={edge} project={project} />
                ) : (
                  node && (
                    <small title={node.updated}>
                      {node.kind === 'Result' ? 'Finding' : node.kind} · {displayTime(node.updated)}
                    </small>
                  )
                )}
              </div>
            </li>
          )
        })}
      </ol>
      <div className="affected-passage">
        <strong>
          {[
            target.location === 'Original quote no longer found'
              ? 'Current section'
              : path.quote ? 'Current passage' : item.kind === 'Result' ? 'Current claim' : 'Current wording',
            path.locator,
          ]
            .filter(Boolean)
            .join(' · ')}
        </strong>
        <div className="review-quotation">
          <span className="record-rule ws-trace" key={target.key} aria-hidden />
          <blockquote>
            <RichText>{passage || 'No wording recorded.'}</RichText>
          </blockquote>
        </div>
        {path.quote && (
          <small className={target.location === 'Exact quote' ? '' : 'review-caution'}>
            {target.location}
          </small>
        )}
        {path.quote && path.quote !== target.quote && (
          <details>
            <summary>Original passage</summary>
            <blockquote><RichText>{path.quote}</RichText></blockquote>
          </details>
        )}
      </div>
      <details className="review-comparison" open={comparing}>
        <summary
          onClick={(event) => {
            event.preventDefault()
            compare(!comparing)
          }}
        >
          Compare revisions
        </summary>
        {comparing && (
          <CompareConcern
            targetKey={target.key}
            project={project}
            concern={c}
            update={update}
            pending={pending || dirty || superseded}
          />
        )}
      </details>
      <Decisions
        key={target.key}
        project={project}
        update={update}
        concern={c}
        target={target}
        superseded={superseded}
        pending={pending}
        inbox={inbox}
        historyOpen={historyOpen}
        toggleHistory={showHistory}
        editing={(value) => {
          if (value === dirty) return
          edit(value)
          protect?.(value)
          inbox?.editing(value ? c.key : '')
        }}
      />
    </div>
  )
}

export function Impact({
  project,
  item,
  open,
  list,
  update,
  pending,
  returning,
  rememberStop,
}: ReviewProps & ReviewPosition & { list: Concern[] }) {
  const related = list.filter((c) => c.source === item.id || c.paths.some((path) => path.ids.includes(item.id)))
  const downstream = graph(project).filter((e) => e.source === item.id)
  const background = project.links.filter(
    (l) =>
      (l.from === item.id || l.to === item.id) &&
      !project.items.some((i) => assessment(i).inputs.some((d) => d.link?.id === l.id)),
  )
  const [active, show] = useState(returning?.concern ?? '')
  const [hint, report] = useState('')
  const [draft, protect] = useState<{ concern: Concern; project: Project }>()
  const previous = draft && !related.some((c) => c.key === draft.concern.key) ? draft : undefined
  const cases = previous ? [previous.concern, ...related] : related
  const panel = useRef<HTMLDetailsElement>(null)
  if (!cases.length && !downstream.length && !background.length) return null
  return (
    <details ref={panel} className="review-box" open={!!cases.length}>
      <summary>Evidence impact · {related.filter((c) => !progress(project, c).resolved).length} open</summary>
      <div className="review-stack">
        {downstream.length > 0 && (
          <div>
            <strong>Used directly by</strong>
            {downstream.map((edge, i) => (
              <div className="review-related" key={edge.dependency?.id || edge.pin?.versionId || i}>
                <button className="review-link-button" onClick={() => open(edge.target)}>
                  <GitBranch aria-hidden />
                  {project.items.find((n) => n.id === edge.target)?.title}
                </button>
                <Step project={project} edge={edge} />
              </div>
            ))}
          </div>
        )}
        {background.length > 0 && (
          <details>
            <summary>Background links · {background.length}</summary>
            <small>These links alone do not open a review.</small>
            {background.map((l) => {
              const id = l.from === item.id ? l.to : l.from
              return (
                <div key={l.id} className="review-related">
                  <button className="review-link-button" onClick={() => open(id)}>
                    {project.items.find((i) => i.id === id)?.title}
                    <ArrowUpRight aria-hidden />
                  </button>
                  <small>
                    {[l.from === item.id ? 'Outgoing' : 'Incoming', l.label, l.locator].filter(Boolean).join(' · ')}
                  </small>
                </div>
              )
            })}
          </details>
        )}
        {hint && <p role="status">{hint}</p>}
        {cases.map((c) => (
          <details key={c.key} open={active === c.key} className="review-case">
            <summary
              onClick={(event) => {
                event.preventDefault()
                if (pending) return
                if (panel.current?.querySelector('[data-review-note=true]')) {
                  report('Record or discard the current note before changing concerns.')
                  return
                }
                report('')
                show(active === c.key ? '' : c.key)
              }}
            >
              {c === previous?.concern
                ? 'Earlier comparison · '
                : progress(project, c).resolved
                  ? 'Signed off · '
                  : ''}
              {c.name} · {c.reason}
            </summary>
            {active === c.key && (
              <Routes
                project={c === previous?.concern ? previous.project : project}
                currentId={item.id}
                superseded={c === previous?.concern}
                protect={(dirty) => {
                  protect(dirty ? { concern: c, project } : undefined)
                  report('')
                  if (!dirty && previous) {
                    const next = related.find((row) => comparisonIdentity(row.key) === comparisonIdentity(c.key))
                    show(next?.key ?? '')
                    requestAnimationFrame(() => {
                      const holder = panel.current
                      const control =
                        holder?.querySelector<HTMLElement>('.review-case[open] > summary') ??
                        holder?.querySelector('summary')
                      control?.focus()
                    })
                  }
                }}
                open={open}
                concern={c}
                update={update}
                pending={pending}
                returning={returning}
                rememberStop={rememberStop}
              />
            )}
          </details>
        ))}
      </div>
    </details>
  )
}
