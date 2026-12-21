import { test } from 'node:test'
import assert from 'node:assert/strict'
import { api, affectedProject } from './review-data.mjs'

test('two converging paths identify one passage without crossing the cycle or clearing an objection', () => {
  const project = api.example()
  affectedProject(project)
  const [change, objection] = api.concerns(project, new Map())
  assert.equal(2, api.concerns(project, new Map()).length)
  const { targets } = api.progress(project, change)
  assert.equal(targets.length, 3)
  const target = targets.find((t) => t.item.id === 'limits')
  assert.equal(target.paths.length, 2)
  assert.ok(
    target.paths.every(
      (p) =>
        p.steps.length === 2 &&
        p.steps[0].dependency.locator === 'Record 6' &&
        p.steps[1].dependency.locator === 'Conclusion · 2',
    ),
  )
  assert.match(api.locateQuote(target.item, target.quote), /Ambiguous/)
  const before = api.decisionContext(project, change)
  api.record(target.item, 'Keep wording', change.key, 'The differences are rounded.', target.key)
  assert.equal(api.progress(project, change).remaining, 2)
  assert.equal(api.progress(project, objection).remaining, 4)
  assert.notEqual(api.decisionContext(project, change), before)
  assert.equal(api.progress(project, change).history.length, 1)
  target.item.summary += ' The two changes differ at five places.'
  const current = api.concerns(project, new Map()).find((c) => c.key === change.key)
  assert.equal(api.progress(project, current).remaining, 3)
})

function pilot() {
  const project = api.example()
  const find = (id) => project.items.find((i) => i.id === id)
  function add(owner, source, quote = '') {
    const i = find(owner)
    const a = api.assessment(i)
    const link = project.links.find((l) => l.from === owner && l.to === source)
    const input = api.dependency(find(source), link?.locator ?? '', quote, link)
    api.saveAssessment(project, owner, { ...a, inputs: [...a.inputs, input] })
  }
  return { project, find, add }
}

test('explicit dependencies preserve the original answer and citations', () => {
  const { project, find, add } = pilot()
  const links = structuredClone(project.links)
  const f = find('finding')
  const original = f.summary
  add('finding', 'dataset')
  api.saveAssessment(project, f.id, {
    ...f.assessment,
    claim: 'Revised',
    assumptions: 'Scope',
    limits: 'Endpoints only',
  })
  assert.equal(f.summary, original)
  assert.equal(f.history[0].assessment.claim, original)
  assert.deepEqual(project.links, links)
  assert.equal(JSON.parse(JSON.stringify(f)).assessment.inputs[0].source, 'dataset')
  assert.ok(api.recommended({ label: 'Supports', from: 'dataset', to: f.id }, f.id))
  assert.ok(!api.recommended({ label: 'Cites', from: f.id, to: 'dataset' }, f.id))
})

function correction() {
  const setup = pilot()
  const { find, add } = setup
  add('finding', 'dataset')
  add('controlled', 'dataset')
  for (const id of ['effects', 'limits', 'discussion']) add(id, 'finding', find(id).summary)
  find('dataset').summary = 'Corrected Q = 1.06000'
  return setup
}
test('correction affects one finding and four passages, excluding background', () => {
  const { find, project } = correction()
  const [c] = api.concerns(project, new Map())
  assert.deepEqual(c.paths.map((p) => p.ids.at(-1)).sort(), [
    'controlled',
    'discussion',
    'effects',
    'finding',
    'limits',
  ])
  assert.equal(api.pathsByTarget(c, project).size, 5)
  assert.deepEqual(c.paths.find((p) => p.ids.at(-1) === 'effects').ids, ['dataset', 'finding', 'effects'])
  find('effects').parentId = 'methods'
  find('original').summary = 'Unrelated'
  assert.deepEqual(api.concerns(project, new Map()), [c])
  project.links.find((l) => l.from === 'controlled' && l.to === 'dataset').locator = 'First two rows'
  assert.equal(api.concerns(project, new Map()).length, 2)
  project.links = project.links.filter((l) => l.from !== 'controlled' || l.to !== 'dataset')
  assert.ok(api.concerns(project, new Map()).some((c) => c.reason === 'Relationship removed'))
})
test('cycles terminate, diamonds retain both paths, passages retain separate quotes', () => {
  const { project, find } = pilot()
  const edges = [
    ['a', 'b'],
    ['a', 'c'],
    ['b', 'finding'],
    ['c', 'finding'],
    ['finding', 'a'],
  ].map(([source, target]) => ({ source, target }))
  for (const quote of ['one', 'two']) edges.push({ source: 'finding', target: 'limits', dependency: { quote } })
  const paths = api.reach(edges, 'a')
  assert.equal(paths.filter((p) => p.ids.at(-1) === 'finding').length, 2)
  assert.equal(api.pathsByTarget({ paths }, project).size, 5)
  find('limits').summary = 'one one'
  assert.match(api.locateQuote(find('limits'), 'one'), /Ambiguous/)
})
test('two pinned versions checked independently, restoring bytes clears only one mismatch', () => {
  const { project, find } = pilot()
  find('dataset').versions = ['a', 'b'].map((id) => ({ id, sha256: id, path: 'measurements.csv' }))
  const f = find('finding')
  f.inputVersions = [{ itemId: 'dataset', versionId: 'a' }]
  project.items.push({ ...f, id: 'another', inputVersions: [{ itemId: 'dataset', versionId: 'b' }] })
  const check = (state, sha256) => api.concerns(project, new Map([['measurements.csv', { state, sha256 }]]))
  assert.equal(check('unchecked').length, 0)
  assert.equal(check('missing').length, 2)
  assert.equal(check('present', 'a')[0].paths[0].ids.at(-1), 'another')
  assert.equal(check('present', 'b')[0].paths[0].ids.at(-1), 'finding')
})
test('independent objections require revision-bound decisions and sign-off', () => {
  const { project, find } = correction()
  const f = find('finding')
  for (const reason of ['Calibration', 'Rounding']) api.record(f, 'Objection', '', reason)
  const [changed, c, other] = api.concerns(project, new Map())
  const status = () => api.progress(project, c)
  for (const target of status().targets)
    api.record(target.item, 'Keep wording', c.key, 'Already qualified', target.key)
  assert.equal(status().remaining, 0)
  assert.ok(!status().resolved)
  api.record(
    f,
    'Sign off',
    c.key,
    '',
    '',
    JSON.stringify(
      status()
        .targets.map((t) => t.last.id)
        .sort(),
    ),
  )
  assert.ok(status().resolved)
  assert.ok(!api.progress(project, other).resolved)
  f.assessment.assumptions = 'Assumptions changed'
  assert.equal(status().remaining, 1)
  assert.ok(!status().resolved)
  assert.equal(api.progress(project, changed).remaining, 5)
})
test('three corrections and one surviving conclusion', () => {
  const { project } = correction()
  const [c] = api.concerns(project, new Map())
  const before = api.progress(project, c)
  for (const t of before.targets) {
    const keep = ['discussion', 'finding'].includes(t.item.id)
    api.record(
      t.item,
      keep ? 'Keep wording' : 'Needs revision',
      c.key,
      keep ? 'Size alone still excluded' : 'Replace both differences',
      t.key,
    )
  }
  assert.equal(api.progress(project, c).remaining, 3)
  for (const t of api.progress(project, c).targets.filter((t) => !t.done)) {
    t.item.summary = 'Reviewed correction for ' + t.item.title
    api.record(t.item, 'Confirm correction', c.key, 'Compared with corrected table', t.key)
  }
  assert.equal(api.progress(project, c).remaining, 0)
  assert.ok(!api.progress(project, c).resolved)
})
test('handoff selects only requested excerpts and preserves outstanding concerns', () => {
  const { project, find } = correction()
  const f = find('finding')
  f.comments.push({ body: 'private comments' })
  f.origin = { runId: 'private-id' }
  f.summary = f.assessment.claim = 'private reply'
  f.inputVersions = [{ itemId: 'dataset', versionId: 'v' }]
  find('dataset').versions = [{ id: 'v', path: 'private-path', sha256: 'abcde', recorded: 'today' }]
  api.record(f, 'Objection', '', 'private objection')
  const data = api.selection(f, project, api.concerns(project, new Map()), '')
  const record = JSON.stringify(api.selectedSections(data, new Map()))
  assert.ok(!record.includes('private'))
  assert.match(record, /unresolved/)
  const i = data.optional.findIndex(([title]) => title.startsWith('Recorded file'))
  const withFile = JSON.stringify(api.selectedSections(data, new Map([[i, data.optional[i][1]]])))
  assert.ok(withFile.includes('abcde') && !withFile.includes('private'))
})

test('review excerpts preserve indentation, signs and precision but omit blank selections', () => {
  const quote = '  −0.03750\n\t+0.04000   '
  const data = {
    parts: [],
    optional: [
      ['Evidence', 'old'],
      ['Private', 'unknown'],
    ],
  }
  assert.deepEqual(
    api.selectedSections(
      data,
      new Map([
        [0, quote],
        [1, ' \t\n'],
      ]),
    ),
    [
      ['Evidence', quote],
      ['Omissions', '1 optional excerpt withheld.'],
    ],
  )
})
