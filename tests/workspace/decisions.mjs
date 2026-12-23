import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { button, field, history, invoke, narrow, projectButton, projects } from './controls.mjs'
import { openPilot } from './maps.mjs'

const saved = (page) => page.locator('.saved').filter({ hasText: 'Saved locally' }).waitFor()
const active = (panel) => panel.locator('.review-route:visible')

export async function reviewPaths(launch, quit) {
  const { api, affectedProject } = await import('../review-data.mjs')
  const app = await launch(true)
  const { page } = app
  const snapshot = await openPilot(app, affectedProject)
  const before = await snapshot()
  const inspector = page.locator('.ins-modal')
  const inbox = page.getByRole('dialog', { name: 'Review inbox' })
  await button(page, 'Review inbox').press('Enter')
  await inbox.getByText('2 open concerns', { exact: true }).waitFor()
  await inbox.locator('[data-concern]').filter({ hasText: 'Simulation table' }).first().click()
  const detail = active(inbox)
  const target = detail.getByRole('combobox', { name: 'Review target' })
  assert.equal(await target.locator('option').count(), 3)
  const index = (await target.locator('option').allTextContents()).findIndex((t) =>
    t.includes('Limits of the claim'),
  )
  await target.selectOption({ index })
  const routes = detail.getByRole('combobox', { name: 'Evidence path' })
  const flow = detail.locator('.review-path')
  assert.equal(await routes.locator('option').count(), 2)
  assert.match(await detail.innerText(), /Ambiguous quote · multiple matches/)
  assert.match(await flow.innerText(), /Record 6/)
  assert.match(await flow.innerText(), /Conclusion · 2/)
  const ids = () => flow.locator('button').evaluateAll((nodes) => nodes.map((b) => b.dataset.source))
  const first = await ids()
  await routes.selectOption('1')
  const alternate = await ids()
  assert.equal(first[0], 'dataset')
  assert.equal(first[2], 'limits')
  assert.notEqual(alternate[1], first[1])
  assert.deepEqual(new Set([alternate[1], first[1]]), new Set(['controlled', 'finding']))
  await detail.getByText('Compare revisions', { exact: true }).click()
  await button(flow, 'Simulation table').press('Enter')
  await inspector
    .getByText(/Background links ·/)
    .first()
    .waitFor()
  await button(inspector, 'Close node').press('Enter')
  await flow.locator('[data-source=dataset]:focus').waitFor()
  assert.equal(await routes.inputValue(), '1')
  assert.deepEqual(await ids(), alternate)
  await detail.locator('.review-comparison[open]').waitFor()
  const restore = await narrow(page)
  const reason = field(detail, 'Reason')
  const record = button(detail, 'Record decision')
  assert.ok(await record.isDisabled())
  await reason.fill('   ')
  assert.ok(await record.isDisabled())
  await reason.fill('The two occurrences need the same revision.')
  assert.ok(await target.isDisabled())
  await record.evaluate((b) => {
    b.click()
    b.click()
  })
  await detail.getByText('Decision recorded.', { exact: true }).waitFor()
  await saved(page)
  const after = await snapshot()
  assert.equal(after.revision, before.revision + 1)
  const limits = after.document.items.find((i) => i.id === 'limits')
  assert.equal(limits.reviewLog.length, 1)
  assert.equal(limits.reviewLog[0].subject, api.revision(limits))
  const [change, other] = api.concerns(after.document, new Map())
  assert.equal(api.progress(after.document, change).remaining, 2)
  assert.equal(api.progress(after.document, other).remaining, 4)
  await detail.getByText('Decision history · 1', { exact: true }).click()
  await detail.getByText('Recorded revision', { exact: true }).click()
  assert.match(await detail.locator('.review-decision .evidence-text').innerText(), /Δ is unchanged across steps/)
  await button(flow, 'Limits of the claim').press('Enter')
  await button(inspector, 'Edit node').click()
  await field(inspector, 'Current understanding').fill('Revised wording, leaving an older decision in the history.')
  await button(inspector, 'Save changes').click()
  await saved(page)
  await button(inspector, 'Close node').press('Enter')
  await flow.locator('[data-source=limits]:focus').waitFor()
  await detail.getByText(/Keep wording · Previous revision/).waitFor()
  await detail.getByText('3 awaiting a decision', { exact: true }).waitFor()
  await detail.getByText('Recorded revision', { exact: true }).waitFor()
  await page.keyboard.press('Escape')
  await restore()
  await button(page, 'Knowledge graph').click()
  await button(page, 'Fit graph').click()
  await page.locator('.kg-point[data-id=finding]').click()
  await inspector.getByText('Raise objection', { exact: true }).click()
  const objection = field(inspector, 'Objection')
  const challenge = 'Review the calibration independently · Δ'
  await objection.fill(challenge)
  await page.keyboard.press('Escape')
  const discard = page.getByRole('dialog', { name: 'Discard inspector edits?' })
  await discard.waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await objection.inputValue(), challenge)
  const { DatabaseSync } = await import('node:sqlite')
  function exec(sql) {
    const db = new DatabaseSync(path.join(before.folder, 'project.sqlite3'))
    try {
      db.exec(sql)
    } finally {
      db.close()
    }
  }
  exec("CREATE TRIGGER reject_review AFTER INSERT ON items BEGIN SELECT RAISE(ABORT,'review disk test'); END")
  try {
    await button(inspector, 'Save objection').click()
    await page
      .getByRole('dialog', { name: 'Unsaved project changes' })
      .getByText(/review disk test/)
      .waitFor()
    assert.equal(
      await inspector.locator('.review-box[data-review-note=true] textarea').first().inputValue(),
      challenge,
    )
    assert.equal((await snapshot()).document.items.find((i) => i.id === 'finding').reviewLog.length, 1)
  } finally {
    exec('DROP TRIGGER reject_review')
  }
  await button(page, 'Retry save').press('Enter')
  await inspector.getByText('Objection recorded', { exact: true }).waitFor()
  assert.equal(await objection.inputValue(), '')
  const savedFinding = (await snapshot()).document.items.find((i) => i.id === 'finding')
  assert.deepEqual(
    savedFinding.reviewLog.map((r) => r.reason),
    ['Keep this objection separate.', challenge],
  )
  assert.equal(savedFinding.reviewLog[1].subject, api.revision(savedFinding))
  // A second editor changes the underlying revision after a decision has been drafted.
  await inspector.locator('.review-case > summary').filter({ hasText: challenge }).click()
  const local = active(inspector)
  const note = field(local, 'Reason')
  await note.fill('Keep the original if this is still the evidence.')
  const last = await snapshot()
  const changed = last.document.items.find((i) => i.id === 'finding')
  changed.assessment.claim = 'A new claim while the review is open'
  changed.updated = new Date(Date.now() + 5000).toISOString()
  const external = await invoke(page, 'save_document', {
    id: last.id,
    document: last.document,
    revision: last.revision,
  })
  await button(local, 'Record decision').click()
  await local
    .getByRole('alert')
    .filter({ hasText: /comparison changed/ })
    .waitFor()
  assert.equal(await note.inputValue(), 'Keep the original if this is still the evidence.')
  assert.deepEqual(await snapshot(), external)
  await button(local, 'Discard note').press('Enter')
  await button(inspector, 'Close node').click()
  assert.equal((await history(page, before.id)).length, 0)
  await quit()
  console.log(
    'Passed cycle and converging routes, repeated passage, source and history return, double-click, older decisions, objection retry and changed revision refusal.',
  )
}

export async function pinnedDecision(launch, quit) {
  const app = await launch(true)
  const { page } = app
  const snapshot = await openPilot(app)
  const before = await snapshot()
  const inspector = page.locator('.ins-modal')
  const files = [
    ['dataset', 'Simulation table', 'table.csv', 'L,h,Q\n80,0.1000,1.05625\n'],
    ['delta', 'Difference calculation', 'endpoints.txt', '1.10000 - 1.05625'],
  ]
  const file = (name) => path.join(before.folder, 'managed', 'checks', name)
  await mkdir(path.dirname(file('x')), { recursive: true })
  const graph = async (id) => {
    await button(page, 'Fit graph').click()
    await page.locator('.kg-point[data-id="' + id + '"]').click()
    await inspector.waitFor()
  }
  const close = () => button(inspector, 'Close node').click()
  await button(page, 'Knowledge graph').click()
  for (const [id, , name, text] of files) {
    await writeFile(file(name), text)
    await graph(id)
    await field(inspector, 'File to record').fill('managed/checks/' + name)
    await button(inspector, 'Record version').click()
    const digest = createHash('sha256').update(text).digest('hex').slice(0, 12)
    await inspector
      .getByRole('article', { name: 'Version ' + digest, exact: true })
      .getByText('Matches current file')
      .waitFor()
    await saved(page)
    await close()
  }
  await graph('finding')
  for (const [, title, , text] of files) {
    const short = createHash('sha256').update(text).digest('hex').slice(0, 12)
    await button(inspector, 'Use version ' + short + ' of ' + title).click()
    await saved(page)
  }
  await close()
  for (const [, , name, text] of files) await writeFile(file(name), text.replace('1.05625', '1.06000'))
  await graph('finding')
  await button(inspector, 'Check files').click()
  const panel = inspector
    .locator('.review-box')
    .filter({ has: page.locator('summary').filter({ hasText: 'Evidence impact' }) })
    .first()
  await panel.getByText('Evidence impact · 2 open', { exact: true }).waitFor()
  const select = panel.locator('.review-case > summary').filter({ hasText: 'Simulation table' })
  await select.click()
  const detail = active(panel)
  assert.match(await detail.innerText(), /Pinned input · managed\/checks\/table.csv/)
  const single = field(detail, 'Reason')
  const record = button(detail, 'Record decision')
  await single.fill('Scope limited to the recorded table.')
  await writeFile(file('table.csv'), files[0][3].replace('1.05625', '1.06500'))
  await record.press('Enter')
  await detail
    .getByRole('alert')
    .filter({ hasText: /comparison changed/ })
    .waitFor()
  assert.equal(await single.inputValue(), 'Scope limited to the recorded table.')
  assert.equal((await snapshot()).document.items.find((i) => i.id === 'finding').reviewLog, undefined)
  await button(inspector, 'Check files').click()
  await detail.getByRole('alert').filter({ hasText: 'This comparison is out of date' }).waitFor()
  assert.equal(await single.inputValue(), 'Scope limited to the recorded table.')
  assert.ok(await record.isDisabled())
  await button(detail, 'Discard note').press('Enter')
  await panel.locator('.review-case[open] > summary:focus').filter({ hasText: 'Simulation table' }).waitFor()
  assert.equal(await single.inputValue(), '')
  await detail.getByLabel('Decision', { exact: true }).selectOption('Keep historical')
  await single.fill('Preserve the historical estimate for this table.')
  await record.press('Enter')
  await detail.getByText('Decision recorded.', { exact: true }).waitFor()
  await button(detail, 'Sign off').press('Enter')
  await button(detail, 'Reopen concern').waitFor()
  await saved(page)
  await panel.getByText('Evidence impact · 1 open', { exact: true }).waitFor()
  const after = await snapshot()
  const finding = after.document.items.find((i) => i.id === 'finding')
  assert.deepEqual(
    finding.reviewLog.map((r) => r.action),
    ['Keep historical', 'Sign off'],
  )
  assert.equal(finding.reviewLog[0].issue, finding.reviewLog[1].issue)
  assert.ok(
    finding.reviewLog[0].issue.includes(
      createHash('sha256').update(files[0][3].replace('1.05625', '1.06500')).digest('hex'),
    ),
  )
  assert.equal(finding.inputVersions.length, 2)
  await close()
  await button(page, 'Review inbox').press('Enter')
  const inbox = page.getByRole('dialog', { name: 'Review inbox' })
  await inbox.getByText('1 open concern', { exact: true }).waitFor()
  await inbox.locator('[data-concern]').filter({ hasText: 'Difference calculation' }).first().waitFor()
  await page.keyboard.press('Escape')
  const [project] = await projects(page)
  assert.equal(project.id, before.id)
  await projectButton(page, project).waitFor()
  await quit()
  console.log(
    'Passed two independent pinned files, change before submission, comparison refresh, scoped sign-off and one remaining concern.',
  )
}

export async function reviewQueue(launch, quit) {
  const { duplicateConcerns } = await import('../review-data.mjs')
  const app = await launch(true)
  const { page } = app
  const snapshot = await openPilot(app, duplicateConcerns)
  const first = await snapshot()
  const modal = page.getByRole('dialog', { name: 'Review inbox' })
  const rows = modal.locator('[data-concern]')
  const detail = modal.locator('.inbox-detail')
  const f = modal.getByLabel('Filter concerns')
  await button(page, 'Review inbox').press('Enter')
  await modal.getByText('3 open concerns', { exact: true }).waitFor()
  await f.selectOption('answers')
  await modal.locator('.inbox-welcome').getByText('No matching concerns').waitFor()
  await f.selectOption('objections')
  await modal.getByLabel('Remember filters for this project').check()
  assert.equal(await rows.count(), 2)
  const ids = await rows.evaluateAll((nodes) => nodes.map((el) => el.dataset.concern))
  assert.equal(new Set(ids).size, 2)
  const restore = await narrow(page)
  await rows.first().press('Enter')
  assert.equal(await rows.first().isVisible(), false)
  assert.equal(await detail.count(), 1)
  await detail.locator('.review-route > .review-note').getByText('Record 6 · 1.06000', { exact: true }).waitFor()
  const note = field(detail, 'Reason')
  const draft = 'Keep the observations distinct Δ · Unsaved.'
  await note.fill(draft)
  for (const name of ['Back', 'Next', 'Defer', 'Check files', 'Review checklists'])
    assert.ok(await button(modal, name).isDisabled(), name)
  assert.ok(await f.isDisabled())
  await page.keyboard.press('Control+n')
  assert.equal(await note.inputValue(), draft)
  await page.keyboard.press('Escape')
  const confirm = page.getByRole('dialog', { name: 'Discard review note?' })
  await button(confirm, 'Keep editing').press('Enter')
  await detail.locator('textarea:focus').waitFor()
  assert.equal(await note.inputValue(), draft)
  await button(detail, 'Discard note').press('Enter')
  await button(modal, 'Back').press('Enter')
  await modal.locator('[data-concern]:focus').waitFor()
  assert.equal(await modal.locator('[data-concern]:focus').getAttribute('data-concern'), ids[0])
  await rows.first().press('Enter')
  await detail.locator('.inbox-date summary').press('Enter')
  const date = detail.getByLabel('Remind me on')
  const defer = button(detail, 'Defer until date')
  await date.fill('2001-01-01')
  assert.ok(await defer.isDisabled())
  const later = new Date().getFullYear() + 1 + '-02-10'
  await date.fill(later)
  await defer.press('Enter')
  await detail.locator('.review-route > .review-note').getByText('Record 5 · 1.05625', { exact: true }).waitFor()
  await modal.getByText('1 of 1', { exact: true }).waitFor()
  await modal.getByText('3 open concerns', { exact: true }).waitFor()
  await modal.locator('.inbox-detail h3:focus').waitFor()
  assert.equal(await f.inputValue(), 'objections')
  await button(modal, 'Back').press('Enter')
  await modal.getByText('Deferred · 1', { exact: true }).click()
  await modal
    .locator('.deferred [data-concern]')
    .getByText(/Deferred to/)
    .waitFor()
  assert.deepEqual(await snapshot(), first)
  await restore()
  const stored = await page.evaluate(() => localStorage.getItem('r3lemma.inbox'))
  assert.ok(stored.includes(later))
  assert.doesNotMatch(stored, /observations|Recheck|1\.06000|1\.05625|discussion/)
  // This isolated profile now has a reminder that fell due between launches.
  await page.evaluate(() => {
    const key = 'r3lemma.inbox'
    const state = JSON.parse(localStorage.getItem(key))
    const row = state.find((s) => s.deferred.length)
    row.dates[row.deferred[0]] = '2020-06-08'
    localStorage.setItem(key, JSON.stringify(state))
  })
  await page.keyboard.press('Escape')
  await quit()

  const { page: q } = await launch()
  const inbox = q.getByRole('dialog', { name: 'Review inbox' })
  const active = inbox.locator('.inbox-detail')
  const press = (label) => button(inbox, label).press('Enter')
  await projectButton(q, first).click()
  await saved(q)
  await button(q, 'Review inbox').press('Enter')
  await inbox
    .locator('[data-concern]')
    .getByText(/Due .*2020/)
    .waitFor()
  assert.equal(await inbox.getByLabel('Filter concerns').inputValue(), 'objections')
  assert.equal(await inbox.locator('.deferred').count(), 0)
  await press('Next')
  await active.locator('.review-route > .review-note').getByText('Record 6 · 1.06000', { exact: true }).waitFor()
  await field(active, 'Reason').fill('Review the larger system separately.')
  await press('Record decision')
  await active.getByText('Decision recorded.', { exact: true }).waitFor()
  await active.getByText('Decision history · 2').press('Enter')
  await active.locator('.review-decision details[open]').first().waitFor()
  await press('Next')
  await active.locator('.review-route > .review-note').getByText('Record 5 · 1.05625', { exact: true }).waitFor()
  await press('Previous')
  await active.locator('.review-decision details[open]').first().waitFor()
  await active.locator('.review-path [data-source=discussion]').press('Enter')
  await button(q.locator('.ins-modal'), 'Close node').press('Enter')
  await active.locator('.review-path [data-source=discussion]:focus').waitFor()
  await active.locator('.review-decision details[open]').first().waitFor()
  assert.equal(await inbox.getByLabel('Filter concerns').inputValue(), 'objections')
  await press('Sign off')
  await inbox.getByText('2 open concerns', { exact: true }).waitFor()
  await active.locator('.review-receipt:focus').waitFor()
  await press('Next')
  await inbox.getByText('1 of 1', { exact: true }).waitFor()
  await active.locator('.review-route > .review-note').getByText('Record 5 · 1.05625', { exact: true }).waitFor()
  await field(active, 'Reason').fill('This is the smaller system.')
  await press('Record decision')
  await active.getByText('Decision recorded.', { exact: true }).waitFor()
  await press('Sign off')
  await active.getByText(/Last match signed off/).waitFor()
  await inbox.getByText('1 open concern', { exact: true }).waitFor()
  await active.locator('.review-receipt:focus').waitFor()
  assert.ok(await button(inbox, 'Next').isDisabled())
  await press('Reset filters')
  await inbox.getByText('1 shown', { exact: true }).waitFor()
  await press('Next')
  assert.match(await active.locator('h3').innerText(), /Simulation table/)
  await q.keyboard.press('Escape')
  const end = await invoke(q, 'open_project', { id: first.id })
  assert.equal(end.revision, first.revision + 4)
  assert.equal((await history(q, first.id)).length, 0)
  await quit()
  console.log(
    'Passed duplicate concern titles, private and dated deferral, due on restart, protected note, focus, history, source return and last visible sign-off.',
  )
}
