import { assessment } from './review'
import type { Item, Project } from './model'
import type { Concern } from './impact'
import { progress } from './decisions'
export type Section = [string, string]
export type Handoff = { id: string; finding: string; revision: number; title: string; sections: Section[] }
export type Selection = ReturnType<typeof selection>
export function selection(item: Item, p: Project, list: Concern[], version: string) {
  const event = item.history.find((e) => e.id === version)
  const a = event?.assessment ?? assessment(item)
  const pins = event ? (event.versions ?? []) : (item.inputVersions ?? [])
  const find = (id: string) => p.items.find((i) => i.id === id)
  const optional: Section[] = []
  const parts: Section[] = [
    ['Revision', event ? 'Historical · before ' + event.created : 'Current · ' + item.updated],
  ]
  function offer(heading: string, value?: string) {
    if (value) optional.push([heading, value])
  }
  // A promoted answer is never copied wholesale as an implicit claim.
  if (item.origin) offer('Claim excerpt', a.claim)
  else parts.push(['Claim', a.claim || 'Not recorded'])
  parts.push(['Assumptions', a.assumptions || 'Not recorded'], ['Limits', a.limits || 'Not recorded'])
  for (const d of a.inputs) {
    const source = find(d.source)
    offer(
      'Supporting material',
      [d.title, d.locator, d.revision, source ? 'Recorded revision' : 'Source unavailable']
        .filter(Boolean)
        .join(' · '),
    )
    offer('Passage', d.quote)
    try {
      const fields = JSON.parse(d.recorded)
      if (Array.isArray(fields) && typeof fields[2] === 'string') offer('Supporting excerpt', fields[2])
    } catch {
      /* No recorded excerpt */
    }
  }
  for (const pin of pins) {
    const src = find(pin.itemId)
    const v = src?.versions?.find((v) => v.id === pin.versionId)
    offer(
      'Recorded file · current contents unverified',
      v ? [src!.title, 'SHA-256 ' + v.sha256, v.recorded].join(' · ') : 'Recorded version unavailable',
    )
  }
  const relevant = list.filter((c) => c.source === item.id || c.paths.some((path) => path.ids.includes(item.id)))
  const open = relevant.filter((c) => !progress(p, c).resolved)
  parts.push([
    'Current concerns',
    open.length
      ? open.length + ' unresolved. Details may be withheld.'
      : 'No open concerns recorded for this finding.',
  ])
  for (const c of open) offer('Concern', c.reason)
  for (const c of relevant) {
    for (const { record: r, item: target } of progress(p, c).history) {
      offer(
        'Review decision',
        [target.title, r.created, r.action, r.reason, r.correction].filter(Boolean).join('\n'),
      )
    }
  }
  if (!pins.length && !a.inputs.length) parts.push(['Evidence', 'No confirmed material recorded.'])
  else if (
    a.inputs.some((d) => !find(d.source)) ||
    pins.some((pin) => !find(pin.itemId)?.versions?.some((v) => v.id === pin.versionId))
  )
    parts.push(['Evidence', 'Some recorded inputs are unavailable.'])
  return { parts, optional }
}
export function selectedSections(data: Selection, selected: Map<number, string>) {
  const chosen: Section[] = []
  data.optional.forEach(([heading], i) => {
    const copy = selected.get(i)
    // Keep indentation and trailing spaces in selected tables and quotations.
    if (copy?.trim()) chosen.push([heading, copy])
  })
  const omitted = data.optional.length - chosen.length
  return [
    ...data.parts,
    ...chosen,
    ...(omitted
      ? [
          [
            'Omissions',
            omitted + (omitted === 1 ? ' optional excerpt withheld.' : ' optional excerpts withheld.'),
          ] as Section,
        ]
      : []),
  ]
}
