import assert from 'node:assert/strict'
import { chmod } from 'node:fs/promises'
import path from 'node:path'

const task = 'Audit the scope of the comparison'
const details = 'List any assumptions about untested endpoints.'
const abstract = 'Prepare a concise abstract'
const unmarked = 'Check whether the conclusion overstates the finding'
const privateNote = 'The comparison says nothing about a universal equality'
const finding = 'The controlled comparison rejects both single-variable explanations.'
const instruction = 'Describe only the sampled endpoints.'
const depths = [
  'Quick assessment',
  'Targeted investigation',
  'Detailed analysis',
  'Exploratory research',
  'Publication-ready',
]
let reviewed, reviewedAt

function controls(page) {
  const button = (name) => page.getByRole('button', { name, exact: true })
  const field = (name) => page.getByRole('textbox', { name, exact: true })
  const click = (name) => button(name).click()
  const modal = page.locator('.work-review')
  const escape = () => page.keyboard.press('Escape')
  const open = (id) => page.locator(`[data-section-id="${id}"] .node-main`).click()
  const saved = () => page.locator('.saved').filter({ hasText: 'Saved locally' }).waitFor()
  const stored = modal.getByText(/Preview saved/)
  const save = async (name) => {
    await click(name)
    await saved()
  }
  const check = async (label, includes, excludes) => {
    const text = await field(label).inputValue()
    for (const str of includes) assert.ok(text.includes(str), 'Missing “' + str + '” in ' + text)
    for (const str of excludes) assert.ok(!text.includes(str), 'Unexpected “' + str + '” in ' + text)
    return text
  }
  return { button, field, click, modal, escape, open, saved, stored, save, check }
}

export async function testReview(page, directory) {
  const { button, field, click, modal, escape, open, saved, stored, save, check } = controls(page)
  // Capture the copy without touching the researcher's system clipboard.
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text) => {
          window.copiedPreview = text
        },
      },
    })
  })
  const requests = []
  const watch = (request) => {
    if (
      /^https?:/.test(request.url()) &&
      !['tauri.localhost', 'ipc.localhost'].includes(new URL(request.url()).hostname)
    )
      requests.push(request.url())
  }
  page.on('request', watch)
  await button('Review batch · 1').waitFor()
  await open('limits')
  await click('Comment on Current understanding')
  await page.locator('textarea[name=comment]').fill(instruction)
  await save('Add instruction')
  await click(unmarked)
  await save('Mark for next batch')
  await escape()
  await click('Add task')
  await field('Task title').fill(task)
  await field('Details').fill(details)
  const depth = page.getByRole('combobox', { name: 'Depth', exact: true })
  assert.deepEqual(await depth.locator('option').allTextContents(), depths)
  for (const label of depths) {
    await depth.selectOption(label)
    assert.ok((await page.locator('.ins-field').filter({ has: depth }).locator('small').innerText()).length > 15)
  }
  await page.locator('input[name=selected]').check()
  await save('Create task')
  await click('Task context')
  const worker = 'Worker context'
  const brief = 'Orchestrator brief'
  const local = [
    'Independent recovery?',
    'Use L for system size',
    'Which claims do the controlled runs support?',
    'What remains unknown?',
    task,
    details,
  ]
  const excluded = [
    privateNote,
    'Beyond the endpoints',
    'Compare discretization errors',
    'Prior notes',
    'At h = 0.1',
    instruction,
    unmarked,
  ]
  await check(worker, [...local, 'Publication-ready'], [...excluded, finding])
  await modal.locator('.work-evidence summary').click()
  const note = modal.getByRole('checkbox', { name: /Beyond the endpoints/ })
  await note.check()
  await saved()
  await check(worker, [privateNote], [finding])
  await note.uncheck()
  await saved()
  await modal.getByRole('checkbox', { name: /Both inputs affect Q/ }).check()
  await saved()
  const text = await check(worker, [...local, finding], excluded)
  await click('Copy text')
  await button('Copied').waitFor()
  assert.equal(await page.evaluate(() => window.copiedPreview), text)
  await click('Save preview')
  await stored.waitFor()
  await escape()
  await escape()
  await click('Rework')
  await check(
    'Rework instructions',
    [instruction, '“The two decreases match for these endpoints. Equality elsewhere is untested.”', task, finding],
    [abstract, privateNote],
  )
  await click('Save preview')
  await stored.waitFor()
  await escape()
  await click('Close node')
  await click('Review batch · 3')
  await check(brief, [abstract, task, unmarked], [privateNote, finding, 'Use L for system size'])
  await save('Remove ' + unmarked + ' from batch')
  await modal.getByText('2 marked tasks').waitFor()
  await check(brief, [abstract, task], [unmarked])
  await click('Review ' + abstract)
  await check(
    worker,
    ['Compare discretization errors', 'Detailed analysis'],
    [details, finding, privateNote, 'Prior notes'],
  )
  await click('Review ' + task)
  await check(worker, [finding, ...local], excluded)
  const database = path.join(directory, 'project.sqlite3')
  await chmod(database, 0o444)
  try {
    await click('Save preview')
    await modal.getByRole('alert').waitFor()
    assert.equal(await stored.count(), 0)
    await page.getByLabel('Depth for ' + task).selectOption('Quick assessment')
    await page.getByRole('dialog', { name: 'Unsaved project changes' }).waitFor()
    await page.locator('.workspace-status .saved').filter({ hasText: 'Save failed' }).waitFor()
    await click('Discard and reload')
    const warning = page.getByRole('dialog', { name: 'Reload this project?' })
    await warning.getByRole('button', { name: 'Keep editing' }).waitFor()
    await escape()
    await warning.waitFor({ state: 'hidden' })
    await page.getByRole('dialog', { name: 'Unsaved project changes' }).waitFor()
    assert.equal(await modal.locator('.work-text textarea').count(), 0)
    assert.equal(
      await modal
        .locator('.work-save button')
        .filter({ hasText: /Save preview|Refresh saved preview|Start batch/ })
        .count(),
      0,
    )
  } finally {
    await chmod(database, 0o666)
  }
  await click('Retry save')
  await saved()
  await check(worker, [...local, finding, 'Quick assessment'], excluded)
  await click('Save preview')
  await stored.waitFor()
  await escape()

  async function editGuidance(text) {
    await click('Edit node')
    await field('Guidance').fill(text)
    await save('Save changes')
    await click('Close node')
    await click('Review batch · 2')
  }
  await open('original')
  await editGuidance('Private sibling edits')
  await stored.waitFor()
  await escape()
  await open('results')
  await editGuidance('Check which endpoint changed')
  await modal.locator('.work-stale').waitFor()
  await click('Review ' + task)
  await check(worker, ['Check which endpoint changed'], [...excluded, 'Private sibling edits'])
  await click('Refresh saved preview')
  await stored.waitFor()
  await escape()
  await page.keyboard.press('Control+k')
  await field('Find in project').fill('Both inputs affect Q')
  await page
    .locator('.project-hits strong')
    .filter({ hasText: /^Both inputs affect Q$/ })
    .click()
  await editGuidance('Restrict to the reported data')
  await modal.locator('.work-stale').waitFor()
  await click('Review ' + task)
  reviewed = await check(worker, [...local, finding, 'Quick assessment', 'Restrict to the reported data'], excluded)
  await click('Refresh saved preview')
  await stored.waitFor()
  reviewedAt = await stored.innerText()
  await page.screenshot({ path: '.ui-test/desktop-review.png' })
  await escape()
  page.off('request', watch)
  assert.deepEqual(requests, [])
  console.log('Verified local previews, scoped selections, stale inputs, copy, read-only failure and retry.')
}

export async function checkReviewReopened(page) {
  const { field, click, modal, escape, stored, open, check, save } = controls(page)
  await click('Review batch · 2')
  await stored.waitFor()
  assert.equal(await stored.innerText(), reviewedAt)
  await check('Orchestrator brief', [task, abstract, 'Quick assessment'], [unmarked, privateNote])
  await click('Review ' + task)
  assert.equal(await field('Worker context').inputValue(), reviewed)
  await modal.locator('.work-evidence summary').click()
  assert.equal(await modal.getByRole('checkbox', { name: /Both inputs affect Q/ }).isChecked(), true)
  assert.equal(await modal.getByRole('checkbox', { name: /Beyond the endpoints/ }).isChecked(), false)
  await escape()
  await open('limits')
  await click('Rework')
  await modal.locator('.work-stale').waitFor()
  await check('Rework instructions', [instruction, 'Restrict to the reported data'], [privateNote])
  await escape()
  await click('Edit node')
  await page.getByLabel('Parent section').selectOption('methods')
  await save('Save changes')
  await click('Close node')
  await click('Review batch · 2')
  await modal.locator('.work-stale').waitFor()
  await click('Review ' + task)
  await check(
    'Worker context',
    ['Which comparisons separate the two influences?', details, finding],
    ['Check which endpoint changed', privateNote],
  )
  await save('Remove ' + task + ' from batch')
  await save('Remove ' + abstract + ' from batch')
  await modal.getByText('0 marked tasks').waitFor()
  assert.equal(await modal.locator('textarea').count(), 0)
  await escape()
  console.log('Verified saved review, marked work, depth, stale rework and branch moves after reopening.')
}
