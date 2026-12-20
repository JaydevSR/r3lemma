import { useEffect, useMemo, useState } from 'react'
import { desktop } from './platform/desktop'
import { Decisions } from './DecisionPanel'
import { progress } from './decisions'
import { concerns, graph, locateQuote, pathsByTarget, type Concern, type Files } from './impact'
import { CompareConcern } from './EvidenceComparison'
import type { Project } from './model'
import type { ReviewProps } from './Assessment'

export function useImpact(project: Project) {
  const [files, report] = useState<Files>(new Map())
  const [tick, refresh] = useState(0)
  const paths = JSON.stringify(
    [
      ...new Set(
        project.items
          .flatMap((i) => i.inputVersions ?? [])
          .flatMap(
            (pin) =>
              project.items.find((i) => i.id === pin.itemId)?.versions?.find((v) => v.id === pin.versionId)
                ?.path ?? [],
          ),
      ),
    ].sort(),
  )
  useEffect(() => {
    function check() {
      refresh((n) => n + 1)
    }
    window.addEventListener('check-inputs', check)
    return () => window.removeEventListener('check-inputs', check)
  }, [])
  useEffect(() => {
    let active = true
    const requested: string[] = JSON.parse(paths)
    if (requested.length)
      desktop.checkInputs(project.id, requested).then(
        (states) => {
          if (active) report(new Map(states.map((s) => [s.path, s])))
        },
        () => {
          if (active) report(new Map())
        },
      )
    return () => {
      active = false
    }
  }, [project.id, paths, tick])
  const list = useMemo(() => concerns(project, files), [project, files])
  return { list, files, refresh: () => refresh((n) => n + 1) }
}
type Props = Pick<ReviewProps, 'project' | 'open' | 'update' | 'pending'>
export function Routes({
  project,
  open,
  concern: c,
  update,
  pending,
  initialCompare = false,
}: Props & { concern: Concern; initialCompare?: boolean }) {
  const [comparing, compare] = useState(initialCompare)
  const find = (id: string) => project.items.find((i) => i.id === id)
  return (
    <>
      <strong>
        {c.name} · {c.reason}
      </strong>
      <details open={comparing} onToggle={(e) => compare(e.currentTarget.open)}>
        <summary>Compare revisions</summary>
        {comparing && <CompareConcern project={project} concern={c} update={update} pending={pending} />}
      </details>
      {[...pathsByTarget(c, project)].map(([key, paths]) => (
        <div className="review-note" key={key}>
          {paths.map(({ ids, quote, locator }, index) => (
            <div key={index}>
              <small>
                {ids.length > 2 ? 'Indirect' : 'Direct'} · {locator}
              </small>
              {ids.map((id, i) => (
                <span key={id}>
                  {i > 0 && ' → '}
                  <button className="ins-text" disabled={!find(id)} onClick={() => open(id)}>
                    {find(id)?.title ?? c.name}
                  </button>
                </span>
              ))}
              {quote && (
                <blockquote>
                  {locateQuote(find(ids.at(-1)!)!, quote)} · “{quote}”
                </blockquote>
              )}
            </div>
          ))}
        </div>
      ))}
    </>
  )
}
export function Impact({ project, item, open, list, update, pending }: ReviewProps & { list: Concern[] }) {
  const related = list.filter(
    (c) => c.source === item.id || c.paths.some((path) => path.ids.includes(item.id)),
  )
  const downstream = new Set(
    graph(project)
      .filter((e) => e.source === item.id)
      .map((e) => e.target),
  )
  if (!related.length && !downstream.size) return null
  return (
    <details className="review-box" open={!!related.length}>
      <summary>Evidence impact · {related.filter((c) => !progress(project, c).resolved).length} open</summary>
      {!!downstream.size && (
        <p>
          Used directly by{' '}
          {project.items
            .filter((i) => downstream.has(i.id))
            .map((i) => (
              <button className="ins-text" key={i.id} onClick={() => open(i.id)}>
                {i.title} ↗
              </button>
            ))}
        </p>
      )}
      {related.map((c) => (
        <details key={c.key} className="review-box">
          <summary>
            {progress(project, c).resolved ? 'Signed off · ' : ''}
            {c.name} · {c.reason}
          </summary>
          <Routes project={project} open={open} concern={c} update={update} pending={pending} />
          <Decisions project={project} update={update} pending={pending} concern={c} />
        </details>
      ))}
    </details>
  )
}
