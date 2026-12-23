import type { Project } from '../platform/desktop'
import type { Jump } from '../conversation/types'

export type Visit = {
  project: string
  view: number
  thread?: string
  item?: string
  jump?: Jump
  label: string
}
const samePlace = (a: Visit, b: Visit) =>
  a.project === b.project && a.view === b.view && a.thread === b.thread && a.item === b.item
export function availableVisit(p: Project, v: Visit) {
  if (v.project !== p.id || (v.item && !p.document.items.some((i) => i.id === v.item))) return false
  if (
    v.thread &&
    (!p.journal.threads.some((t) => t.id === v.thread) || p.journal.organization.hidden.includes(v.thread))
  )
    return false
  return (
    !v.jump?.turnId ||
    p.journal.turns.some((t) => t.id === v.jump?.turnId && (!v.thread || t.threadId === v.thread))
  )
}

// Window lifetime only. Picking a row in Recent and retracing an existing
// route have different effects on Forward, even for the same destination.
export class VisitLog {
  private entries: Visit[] = []
  private position = -1
  private listeners = new Set<() => void>()
  private revision = 0
  recent: Visit[] = []
  subscribe = (notify: () => void) => {
    this.listeners.add(notify)
    return () => {
      this.listeners.delete(notify)
    }
  }
  snapshot = () => this.revision
  private changed() {
    this.revision++
    for (const fn of this.listeners) fn()
  }
  get current() {
    return this.entries[this.position]
  }
  peek(by: number) {
    return this.entries[this.position + by]
  }
  private remember(v: Visit) {
    if (v.view === 3 && v.thread && !v.item) {
      this.recent = [v, ...this.recent.filter((x) => x.project !== v.project || x.thread !== v.thread)].slice(
        0,
        20,
      )
    }
  }
  capture(jump: Jump) {
    if (this.current?.view === 3 && !this.current.item) this.current.jump = jump
  }
  visit(v: Visit) {
    const current = this.current
    if (
      current &&
      samePlace(current, v) &&
      (!v.jump ||
        (v.jump.turnId === current.jump?.turnId &&
          v.jump.anchor?.start === current.jump.anchor?.start &&
          v.jump.anchor?.run === current.jump.anchor?.run &&
          v.jump.quote === current.jump.quote &&
          !!v.jump.question === !!current.jump.question))
    ) {
      if (v.jump) current.jump = v.jump
      if (current.label === v.label) return
      current.label = v.label
      this.remember(current)
    } else {
      this.entries = this.entries
        .slice(0, this.position + 1)
        .concat(v)
        .slice(-80)
      this.position = this.entries.length - 1
      this.remember(v)
    }
    this.changed()
  }
  restore(v: Visit) {
    const index = this.entries.indexOf(v)
    if (index < 0) return
    this.position = index
    this.remember(v)
    this.changed()
  }
  // Existing one-step returns must not append the same jump in reverse.
  returned(project: string) {
    const back = this.peek(-1)
    if (back?.project === project) this.restore(back)
  }
  prune(keep: (visit: Visit) => boolean) {
    this.position = this.entries.slice(0, this.position + 1).filter(keep).length - 1
    this.entries = this.entries.filter(keep)
    this.recent = this.recent.filter(keep)
    this.changed()
  }
  forget(v: Visit) {
    const at = this.entries.indexOf(v)
    if (at !== -1 && at !== this.position) {
      this.entries.splice(at, 1)
      if (at < this.position) this.position--
    }
    this.recent = this.recent.filter((row) => row !== v)
    this.changed()
  }
}
