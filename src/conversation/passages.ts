import { entry, newItem, now, uid, type Item, type Project } from '../model'
import { amend, root } from '../workspace'
import { draftQuote } from '../passageReview'
import { locateQuote, type Concern } from '../impact'
import { progress } from '../decisions'
import { assessment, dependency, saveAssessment } from '../review'
import type { Material, Turn } from './types'

export type Passage = NonNullable<Item['passages']>[number]
export type Kept = { item: Item; passage: Passage }
export function kept(project: Project, turnId?: string): Kept[] {
  return project.items.flatMap((item) =>
    (item.passages ?? [])
      .filter((p) => (!turnId || p.turnId === turnId) && draftQuote(item, p))
      .map((passage) => ({ item, passage })),
  )
}

export function affectsPassage(c: Concern, { item, passage }: Kept) {
  return c.paths.some((path) =>
    path.ids.at(-1) === item.id && (!path.edge || passage.dependencies.includes(path.edge)),
  )
}

export function passageStatus(project: Project, list: Concern[], kept: Kept) {
  const { item, passage } = kept
  const wording = draftQuote(item, passage)
  const location = locateQuote(item, wording)
  const support = assessment(item).inputs.filter((i) => passage.dependencies.includes(i.id))
  const changes = list.filter((c) => affectsPassage(c, kept))
  const unreviewed = changes.some((c) => !progress(project, c).resolved)
  const status = !support.length
    ? 'Text only · support unknown'
    : unreviewed || location !== 'Exact quote'
      ? 'Evidence needs review'
      : changes.length
        ? 'Review signed off'
        : wording !== passage.quote
          ? 'Wording changed · support unknown'
          : 'Confirmed evidence'
  return { wording, location, support, status }
}
export function matchingSource(doc: Project, m: Material, turnId: string) {
  if (m.revision) return doc.items.find((i) => i.id === m.id)
  // Include in follow-up keeps the excerpt UUID. Older projects can already
  // have copies, so respect an existing association with this turn first.
  const saved = doc.items.filter((i) => i.excerptOrigin?.excerptId === m.id)
  return saved.find((i) => i.excerptOrigin!.turnId === turnId) ?? saved[0]
}

export function changedSource(current: Item, material: Material) {
  return (
    current.title !== material.title ||
    (current.locator ?? '') !== material.locator ||
    (material.revision
      ? current.updated !== material.revision || (material.body !== undefined && current.summary !== material.body)
      : current.summary !== material.text)
  )
}

export function keptForAnswer(doc: Project, turnId: string, runId?: string) {
  return kept(doc, turnId).filter(({ passage }) => passage.runId === runId)
}

export function keepPassage(
  doc: Project,
  turn: Turn,
  quote: string,
  destination: string,
  name: string,
  materials: Material[],
  runId = turn.runs.at(-1),
) {
  if (runId && !turn.runs.includes(runId)) throw Error('Review the original answer again.')
  if (!quote.trim()) throw Error('Add the wording you want to keep.')
  const duplicate = kept(doc, turn.id).find(
    (k) => k.passage.quote === quote && (!destination || k.item.id === destination),
  )
  if (duplicate) throw Error('This passage is already saved in ' + duplicate.item.title + '.')
  // Finish creating new sources before capturing their revisions. Both changes
  // are sent to native storage together in a single document transaction.
  const sourceIds: string[] = []
  const withData = amend(doc, (p) => {
    for (const material of materials) {
      const current = matchingSource(p, material, turn.id)
      if (current) {
        if (current.id === destination) throw Error('Choose a different source from the destination.')
        if (changedSource(current, material))
          throw Error('A source has changed. Inspect it and select the current record explicitly.')
        if (sourceIds.includes(current.id)) throw Error('Select this source only once.')
        sourceIds.push(current.id)
      } else {
        if (material.revision) throw Error('A source is missing. Review the current project.')
        const source = newItem(material.title, 'Data')
        source.summary = material.text
        source.locator = material.locator
        source.excerptOrigin = { turnId: turn.id, excerptId: material.id }
        source.history.unshift(entry('Kept as evidence for a draft passage.'))
        p.items.push(source)
        sourceIds.push(source.id)
      }
    }
  })
  return amend(withData, (p) => {
    const item = destination
      ? p.items.find((i) => i.kind === 'Section' && i.id === destination)
      : newItem(name.trim(), 'Section', root(p).id)
    if (!item || !item.title) throw Error('Choose a section or give the new section a name.')
    if (!destination) p.items.push(item)
    const inputs = sourceIds.map((id, index) =>
      dependency(p.items.find((i) => i.id === id)!, materials[index].locator, quote),
    )
    item.summary = [item.summary, quote].filter(Boolean).join('\n\n')
    const before = assessment(item)
    if (inputs.length) saveAssessment(p, item.id, { ...before, inputs: [...before.inputs, ...inputs] })
    item.passages ??= []
    item.passages.push({
      id: uid(),
      turnId: turn.id,
      runId,
      quote,
      created: now(),
      dependencies: inputs.map((d) => d.id),
    })
    item.history.unshift(
      entry(
        'Kept from ' +
          (turn.externalAnswer ? 'an externally supplied answer' : 'a conversation') +
          (inputs.length ? ' with confirmed evidence.' : ' as text only.'),
      ),
    )
  })
}

export function changeText(doc: Project, target: Item, next: string, reason: string) {
  return amend(doc, (p) => {
    const item = p.items.find((i) => i.id === target.id)
    if (!item || item.updated !== target.updated || item.summary !== target.summary)
      throw Error('The saved text changed. Review it again.')
    if (!next.trim() || next === target.summary) throw Error('Enter revised text.')
    item.history.unshift(entry(reason + '\nPrevious text · ' + item.updated + '\n' + item.summary))
    item.summary = next
  })
}
export function replaceOnce(body: string, quote: string, replacement: string) {
  const pos = body.indexOf(quote)
  if (!quote || pos < 0 || body.indexOf(quote, pos + 1) >= 0)
    throw Error('Select one unique passage before replacing text.')
  return body.slice(0, pos) + replacement + body.slice(pos + quote.length)
}
