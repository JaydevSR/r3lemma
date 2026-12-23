import { test } from 'node:test'
import assert from 'node:assert/strict'
import { api } from './review-data.mjs'

const original = 'L,Q\n40,1.10000\n80,1.05625'
const corrected = original.replace('1.05625', '1.06000')
const first = 'Increasing size lowered Q by 0.04375.'
const revised = 'Increasing size lowered Q by 0.04000.'
const second = 'Halving the step also lowered Q by 0.04375.'

function draft(sentence = first) {
  const turn = { id: crypto.randomUUID(), runs: [] }
  const table = { id: crypto.randomUUID(), title: 'Run', text: original, locator: 'Six rows', revision: null }
  let doc = api.keepPassage(api.example(), turn, sentence, '', 'Discussion', [table])
  const section = () => api.kept(doc, turn.id)[0].item
  const source = () => doc.items.find((i) => i.excerptOrigin?.excerptId === table.id)
  const list = () => api.concerns(doc, new Map()).filter((c) => c.source === source().id)
  const issue = () => {
    assert.equal(list().length, 1)
    return list()[0]
  }
  const check = () => api.progress(doc, issue())
  return {
    source, section, list, issue, check,
    status: () => api.passageStatus(doc, list(), api.kept(doc, turn.id)[0]),
    add(text, linked = true) {
      doc = api.keepPassage(doc, turn, text, section().id, '', linked ? [table] : [])
    },
    data(text) {
      doc = api.changeText(doc, source(), text, 'Update')
    },
    edit(text) {
      doc = api.changeText(doc, section(), text, 'Rewrite')
    },
    decide(text, action) {
      const target = check().targets.find((t) => t.quote === text)
      assert.ok(target, text)
      return api.record(target.item, action, issue().key, 'Verified', target.key)
    },
    sign() {
      assert.equal(check().remaining, 0)
      const decisions = check().targets.map((t) => t.last.id).sort()
      api.record(section(), 'Sign off', issue().key, '', '', JSON.stringify(decisions))
      doc = JSON.parse(JSON.stringify(doc))
      assert.ok(check().resolved)
    },
  }
}

test('a sign-off follows the last reviewed revision, including reversal and a repeated correction', () => {
  const d = draft()
  d.data(corrected)
  const key = d.issue().key
  d.decide(first, 'Needs revision')
  d.edit(revised)
  assert.equal(d.check().targets[0].corrected, true)
  d.decide(revised, 'Confirm correction')
  d.sign()
  d.add('Independent background.', false)
  d.source().title = 'Later name'
  assert.ok(d.check().resolved)
  assert.equal(d.status().status, 'Review signed off')
  d.data(original)
  assert.equal(JSON.parse(d.issue().before)[2], corrected)
  assert.equal(JSON.parse(d.issue().after)[2], original)
  assert.equal(d.check().remaining, 1)
  assert.equal(d.check().targets[0].corrected, false)
  d.edit(first + '\n\nIndependent background.')
  assert.equal(d.check().targets[0].corrected, true)
  d.decide(first, 'Confirm correction')
  d.sign()
  d.data(corrected)
  assert.notEqual(d.issue().key, key)
  assert.equal(d.check().remaining, 1)
})

test('only the edited sentence can be confirmed when two claims share a section and an input', () => {
  const d = draft()
  d.add(second)
  d.data(corrected)
  d.decide(first, 'Needs revision')
  d.decide(second, 'Needs revision')
  d.edit(revised + '\n\n' + second)
  const targets = d.check().targets
  assert.equal(targets.find((t) => t.quote === revised).corrected, true)
  assert.equal(targets.find((t) => t.quote === second).corrected, false)
  d.decide(revised, 'Confirm correction')
  assert.equal(d.check().remaining, 1)
  d.edit(revised)
  assert.equal(d.check().targets.length, 1)
  d.sign()
  d.data(original)
  assert.deepEqual(d.check().targets.map((t) => t.quote), [revised])
})

test('accepting a rewrite first updates displayed wording without changing the saved original', () => {
  const d = draft()
  assert.equal(d.status().status, 'Confirmed evidence')
  d.source().title = 'Renamed table'
  assert.deepEqual(d.list(), [])
  d.data(corrected)
  assert.equal(d.status().status, 'Evidence needs review')
  d.edit(revised)
  assert.equal(d.status().wording, revised)
  assert.equal(d.status().status, 'Evidence needs review')
  assert.equal(d.check().targets[0].original, first)
  assert.equal(d.check().targets[0].corrected, true)
  assert.equal(d.decide(revised, 'Confirm correction').wording, revised)
  d.sign()
  d.data(original.replace('1.05625', '1.07000'))
  assert.equal(JSON.parse(d.issue().before)[2], corrected)
  assert.equal(d.check().remaining, 1)
})

test('pre-upgrade decisions still identify the checked source and preserve history on reversal', () => {
  const d = draft()
  d.data(corrected)
  d.edit(revised)
  const legacy = d.decide(revised, 'Confirm correction')
  delete legacy.wording
  legacy.passage = JSON.stringify([d.section().id, [first, 'Six rows']])
  delete d.section().passageEdits
  d.sign()
  d.data(original)
  assert.equal(d.check().remaining, 1)
  assert.equal(d.check().targets[0].quote, revised)
  assert.equal(d.section().reviewLog[0].id, legacy.id)
})

test('a reversal before confirming a rewrite still requires a decision for the changed wording', () => {
  const d = draft()
  d.data(corrected)
  d.edit(revised)
  d.data(original)
  assert.equal(d.issue().reason, 'Draft wording changed')
  assert.equal(d.issue().after, revised)
  assert.equal(d.check().remaining, 1)
  assert.equal(d.check().targets[0].corrected, true)
  d.decide(revised, 'Confirm correction')
  d.sign()
  d.data(corrected)
  assert.equal(d.issue().reason, 'Evidence changed')
  assert.equal(d.check().remaining, 1)
})

test('adding a sentence beside a reviewed claim keeps its sign-off and removing it retires the claim', () => {
  const d = draft()
  d.data(corrected)
  d.decide(first, 'Keep wording')
  d.sign()
  d.edit(first + ' Background only.')
  assert.ok(d.check().resolved)
  d.edit('Background only.')
  assert.deepEqual(d.list(), [])
})

test('a later measurement cannot match a shorter original by prefix alone', () => {
  const d = draft('Q = 1')
  d.data(corrected)
  for (const text of ['Q = 10', 'Q = 11', 'Q = 1']) {
    d.edit(text)
    assert.equal(d.check().targets[0].quote, text)
  }
})
