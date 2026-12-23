import { test } from 'node:test'
import assert from 'node:assert/strict'
import { api } from './review-data.mjs'

const table = () => ({
  id: crypto.randomUUID(), title: 'runs.csv', text: 'L,Q\n80,1.05625', locator: 'Lines 1–2', revision: null,
})
const turn = () => ({ id: crypto.randomUUID(), runs: [] })
const keep = (doc, text, source, section = '') => api.keepPassage(doc, turn(), text, section, 'Draft', [source])

test('following up reuses one Data item, keeps distinct passages and draws graph edges without changing links', () => {
  const excerpt = table()
  const first = keep(api.example(), 'First conclusion.', excerpt)
  const section = api.kept(first)[0].item
  const second = keep(first, 'Second conclusion.', excerpt, section.id)
  const data = second.items.filter((i) => i.excerptOrigin?.excerptId === excerpt.id)
  assert.equal(data.length, 1)
  const links = structuredClone(second.links)
  const drawn = api.knowledgeLinks(second).filter((l) => l.from === data[0].id && l.to === section.id)
  assert.equal(drawn.length, 2)
  assert.equal(new Set(drawn.map((e) => e.id)).size, 2)
  assert.ok(drawn.every((e) => e.label === 'Evidence'))
  assert.deepEqual(second.links, links)
  const corrected = api.changeText(second, data[0], 'L,Q\n80,1.06000', 'Correction')
  const [change] = api.concerns(corrected, new Map())
  assert.deepEqual(api.progress(corrected, change).targets.map((t) => t.quote).sort(), [
    'First conclusion.', 'Second conclusion.',
  ])
  assert.throws(() => keep(corrected, 'Third claim.', excerpt), /source has changed/)
  const other = keep(second, 'Another file.', { ...excerpt, id: crypto.randomUUID() })
  assert.equal(other.items.filter((i) => i.title === excerpt.title).length, 2)
})

test('a checked Data file reaches its passage and reversing a reviewed file change reopens it', () => {
  const excerpt = table()
  const project = keep(api.example(), 'Q decreased.', excerpt)
  const source = project.items.find((i) => i.excerptOrigin?.excerptId === excerpt.id)
  assert.equal(api.fileEvidence(project).snapshots, 1)
  const path = 'attached/test/runs.csv'
  source.versions = [{ path, id: 'initial', sha256: 'a', recorded: source.updated }]
  assert.deepEqual(api.fileEvidence(project), { versions: source.versions, snapshots: 0 })
  const check = (sha256, state = 'present') => api.concerns(project, new Map([[path, { state, sha256 }]]))
  assert.deepEqual(check('a'), [])
  assert.deepEqual(check(undefined, 'unchecked'), [])
  assert.equal(check(undefined, 'missing')[0].reason, 'File unavailable')
  const [change] = check('b')
  const passage = api.kept(project)[0]
  assert.equal(change.reason, 'File changed')
  assert.equal(change.paths[0].edge, passage.passage.dependencies[0])
  assert.equal(api.passageStatus(project, [change], passage).status, 'Evidence needs review')
  const [target] = api.progress(project, change).targets
  assert.equal(target.quote, 'Q decreased.')
  const review = api.record(target.item, 'Keep wording', change.key, 'Rechecked', target.key)
  api.record(target.item, 'Sign off', change.key, '', '', JSON.stringify([review.id]))
  assert.equal(api.progress(project, check('b')[0]).resolved, true)
  source.versions.push({ path, id: 'second', sha256: 'b', recorded: source.updated })
  const [reverse] = check('a')
  assert.equal(reverse.before, 'b')
  assert.equal(reverse.after, 'a')
  assert.deepEqual(api.comparisonFiles(project, reverse), [path])
  assert.equal(api.progress(project, reverse).resolved, false)
  const second = keep(project, 'Use the second file version.', excerpt)
  assert.deepEqual(api.fileEvidence(second).versions.map((v) => v.id), ['initial', 'second'])
})
