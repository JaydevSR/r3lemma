import { useLayoutEffect, useRef, useState } from 'react'
import { uid, type Project } from './model'
import { desktop } from './platform/desktop'
import { concerns, type Concern } from './impact'
import { decisionContext } from './decisions'

// Desktop exposes the optimistic document while the write and any retry are in
// progress. A form may clear only after its own log entry has been acknowledged.
export function useReviewSave(
  pending: boolean,
  version: string,
  present: (id: string) => boolean,
  saved: () => void,
) {
  const [submitted, wait] = useState('')
  const [error, fail] = useState('')
  const lock = useRef('')
  const generation = useRef(0)
  useLayoutEffect(
    () => () => {
      generation.current++
    },
    [version, pending],
  )
  useLayoutEffect(() => {
    if (!submitted || pending) return
    lock.current = ''
    wait('')
    if (present(submitted)) {
      fail('')
      saved()
    } else fail('The project changed. Check the latest wording before saving again.')
  }, [submitted, pending])
  const [checking, check] = useState(false)
  const busy = pending || checking || !!submitted
  async function submit(write: (id: ReturnType<typeof uid>) => void, verify?: () => Promise<boolean>) {
    if (busy || lock.current) return
    const id = uid()
    lock.current = id
    fail('')
    const attempt = generation.current
    if (verify) {
      check(true)
      try {
        const current = await verify()
        if (!current || attempt !== generation.current) {
          lock.current = ''
          fail(
            'The comparison changed. Your note is still here. Copy it before checking the latest evidence again.',
          )
          return
        }
      } catch (reason) {
        lock.current = ''
        fail('Could not check the current evidence. Your note is still here. Try again. ' + String(reason))
        return
      } finally {
        check(false)
      }
    }
    wait(id)
    write(id)
  }
  return { busy, checking, error, submit, clearError: () => fail('') }
}

// A file may change on disk without a document revision. Recheck just the
// approved source paths involved in this comparison before saving a decision.
export async function currentComparison(project: Project, concern: Concern) {
  const snapshot = await desktop.open(project.id)
  const document = snapshot.document
  const paths = new Set<string>()
  const source = document.items.find((i) => i.id === concern.source)
  for (const path of concern.paths) {
    const pin = path.steps?.[0]?.pin
    if (!pin) continue
    const version = source?.versions?.find((v) => v.id === pin.versionId)
    if (version && version.sha256 === concern.before) paths.add(version.path)
  }
  const states = paths.size ? await desktop.checkInputs(project.id, [...paths]) : []
  const current = concerns(document, new Map(states.map((s) => [s.path, s]))).find((c) => c.key === concern.key)
  return !!current && decisionContext(document, current) === decisionContext(project, concern)
}
