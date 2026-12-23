import { useRef, useState } from 'react'
import type { Anchor } from './quote'
import { desktop, type Project, type Simulation } from '../platform/desktop'
import type { Project as Document } from '../model'
import type { Decision, Draft, FileBinding, Navigation, Session, Turn, Fork, Organization } from './types'

export type Context = {
  project: Project
  navigation: Navigation
  session: Session
  turn: Turn
  run?: Simulation
  history: Simulation[]
  answer: string
  quote: string
  anchor?: Anchor
  prepare: (draft: Partial<Draft>) => void
  explore: (fork: Fork, question?: string) => void
}

// Capture the edited revision when the form opens. A background delivery or
// conflicting write requires another look, never an implicit rebase.
export function useLocalEdit({ project, session }: Pick<Context, 'project' | 'session'>, close: () => void) {
  const [snapshot] = useState(project)
  const [error, warn] = useState('')
  const [busy, lock] = useState(false)
  const saving = useRef(false)
  async function save(change?: () => Document, decision?: Decision, organization?: Organization, watch?: FileBinding[]) {
    if (saving.current) return
    saving.current = true
    lock(true)
    session.lock(true)
    try {
      const updated = await desktop.editConversation(
        change || organization ? snapshot : project,
        change?.(),
        decision,
        organization,
        watch,
      )
      session.display(updated)
      close()
      return updated
    } catch (error) {
      warn(String(error))
    } finally {
      saving.current = false
      session.lock(false)
      lock(false)
    }
  }
  return { save, busy, error, snapshot }
}
