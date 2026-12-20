import type { Simulation } from '../platform/desktop'

export const eventText = {
  approval: 'A plan is waiting for approval.',
  failed: 'Work failed. Review the saved run.',
  save: 'A local operation needs attention.',
  review: 'A saved result needs review.',
  complete: 'Work finished and was saved.',
} as const
export type RunEvent = { project: string; run: string; kind: keyof typeof eventText }

// Only an attempt seen working in this window may deliver an event. History,
// promotion and opening another project cannot replay a terminal transition.
export class RunEvents {
  private live = ''
  private events = new Set<string>()
  take(run: Simulation | undefined, error: string): RunEvent | undefined {
    if (!run) return
    const id = [run.projectId, run.id, run.calls].join('/')
    if (run.state === 'Working') this.live = id
    if (id !== this.live) return
    const kind = error
      ? 'save'
      : run.state === 'Awaiting approval'
        ? 'approval'
        : run.state === 'Failed'
          ? 'failed'
          : run.state === 'Needs review'
            ? 'review'
            : run.state === 'Completed'
              ? 'complete'
              : undefined
    if (run.state !== 'Working') this.live = ''
    if (!kind || this.events.has(id + '/' + kind)) return
    this.events.add(id + '/' + kind)
    if (this.events.size > 512) this.events.delete(this.events.values().next().value!)
    return { project: run.projectId, run: run.id, kind }
  }
}
