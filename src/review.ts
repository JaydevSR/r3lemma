import { entry, uid, type Item, type Link, type Project } from './model'

// A dependency lives on the item that relies on the input. Link direction
// only suggests candidates. Confirmation never changes a link or a prompt.
export type Dependency = {
  id: string
  source: string
  title: string
  revision: string
  recorded: string
  locator: string
  quote: string
  fileVersion?: string
  link?: Link
}
export type Assessment = { claim: string; assumptions: string; limits: string; inputs: Dependency[] }
export function assessment(i: Item): Assessment {
  return i.assessment ?? { claim: i.kind === 'Result' ? i.summary : '', assumptions: '', limits: '', inputs: [] }
}
export function material(i: Item) {
  const a = assessment(i)
  return [
    i.title,
    i.objective,
    i.summary,
    i.guidance,
    i.motivation,
    i.citation,
    i.year,
    i.url,
    a.claim,
    a.assumptions,
    a.limits,
    a.inputs.map((d) => [d.id, d.source, d.locator, d.quote]),
    (i.inputVersions ?? []).map((v) => [v.itemId, v.versionId]),
  ]
}
export function revision(i: Item) {
  return JSON.stringify(material(i))
}
// A label change alone does not alter a measurement. Keep the original label
// in this comparison so an existing decision stays valid after a rename.
export function evidenceRevision(i: Item, d: Dependency) {
  return revision(i.kind === 'Data' ? { ...i, title: d.title } : i)
}
export function recommended(link: Link, target: string) {
  if (['Supports', 'Reported in'].includes(link.label)) return link.to === target
  return (
    ['Depends on', 'Supported by', 'Computed from', 'Computed with', 'Reports'].includes(link.label) &&
    link.from === target
  )
}
export function dependency(source: Item, locator: string, quote: string, link?: Link): Dependency {
  return {
    id: uid(),
    source: source.id,
    title: source.title,
    revision: source.updated,
    recorded: revision(source),
    locator,
    quote,
    fileVersion: source.versions?.at(-1)?.id,
    link: link && { ...link },
  }
}
export function saveAssessment(p: Project, id: string, next: Assessment, eventId = uid()) {
  const item = p.items.find((i) => i.id === id)!
  const before = assessment(item)
  item.history.unshift({
    ...entry(
      [
        'Reviewed claim and evidence. Previous record',
        before.claim,
        before.assumptions,
        before.limits,
        ...before.inputs.map((d) => [d.title, d.locator, d.quote, d.revision].filter(Boolean).join(' · ')),
      ]
        .filter(Boolean)
        .join('\n'),
    ),
    id: eventId,
    assessment: before,
    versions: item.inputVersions,
  })
  item.assessment = next
}
