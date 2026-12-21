import { build } from 'vite'

const [bundle] = await build({
  configFile: false,
  logLevel: 'silent',
  build: {
    write: false,
    lib: { entry: 'tests/review-fixture.ts', formats: ['es'] },
  },
})
export const api = await import(
  'data:text/javascript;base64,' + Buffer.from(bundle.output[0].code).toString('base64')
)

export function affectedProject(p) {
  const find = (id) => p.items.find((i) => i.id === id)
  const quote = 'Δ is unchanged'
  find('limits').summary = quote + ' across sizes. ' + quote + ' across steps.'
  for (const [owner, source] of [
    ['finding', 'dataset'],
    ['controlled', 'dataset'],
    ['limits', 'finding'],
    ['limits', 'controlled'],
    ['dataset', 'limits'],
  ]) {
    const item = find(owner)
    const current = api.assessment(item)
    const passage = owner === 'limits'
    const d = api.dependency(find(source), passage ? 'Conclusion · 2' : 'Record 6', passage ? quote : '')
    item.assessment = { ...current, inputs: [...current.inputs, d] }
  }
  for (const item of p.items)
    for (const input of item.assessment?.inputs ?? []) input.recorded = api.revision(find(input.source))
  find('dataset').summary = 'Corrected record 6 · 1.06000'
  api.record(find('finding'), 'Objection', '', 'Keep this objection separate.')
}

export function duplicateConcerns(p) {
  affectedProject(p)
  p.items.find((i) => i.id === 'finding').reviewLog = []
  const owner = p.items.find((i) => i.id === 'discussion')
  api.record(owner, 'Objection', '', 'Recheck the comparison.', '', 'Record 6 · 1.06000')
  api.record(owner, 'Objection', '', 'Recheck the comparison.', '', 'Record 5 · 1.05625')
}
