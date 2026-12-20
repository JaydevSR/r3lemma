import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { modelPicker } from './model-picker.mjs'

const first = 'Prepare a concise abstract'
const second = 'Verify the two differences'
const excluded = 'Write a sentence for the results section'
const preferences = 'Prefer the reviewer for short tasks.'
const instructions = 'Use the specified depths without changing the order.'
const reviewed = new Map()

function controls(page) {
  const button = (name, scope = page) => scope.getByRole('button', { name, exact: true })
  const click = (name, scope) => button(name, scope).click()
  const modal = page.locator('dialog[open]')
  const review = page.locator('.work-review')
  const history = page.locator('.sim-history')
  const progress = history.locator('.sim-progress')
  const entries = history.locator('.sim-entries button')
  const escape = () => page.keyboard.press('Escape')
  const input = (name) =>
    modal.getByRole(
      ['Simulation', 'Simulated response'].includes(name)
        ? 'combobox'
        : name.startsWith('Sim ')
          ? 'checkbox'
          : name.startsWith('Call limit')
            ? 'spinbutton'
            : 'textbox',
      { name, exact: true },
    )
  const item = page.locator('.ins-modal')
  async function checkFinding() {
    await item.getByRole('heading', { name: second, exact: true }).waitFor()
    assert.equal(await item.locator('select').first().inputValue(), 'In review')
    assert.match(await item.innerText(), /Simulated review/)
    await click('Connections', item)
    const links = await item.locator('.ins-scroll').innerText()
    for (const title of ['Sources of variation', 'Simulation table', 'Difference calculation'])
      assert.ok(links.includes(title), links)
    await click('Close node', item)
  }
  async function selectTask(title) {
    await entries.filter({ hasText: title }).click()
    assert.equal(await input('Recorded request').inputValue(), reviewed.get(title))
    await history.locator('.sim-result').filter({ hasText: title }).waitFor()
  }
  return {
    button,
    click,
    modal,
    review,
    history,
    progress,
    entries,
    escape,
    input,
    item,
    checkFinding,
    selectTask,
  }
}

const reference = 'Full factorial designs'
const correction = 'The comparison uses four endpoint combinations.'
const later = 'Only the tested endpoints are covered by this comparison.'

async function compareInputs(scope) {
  const panel = scope.getByRole('region', { name: 'Evidence since the run' })
  await panel.getByText('Compare inputs', { exact: true }).click()
  return panel
}

async function editReference(page, text) {
  const { click, item } = controls(page)
  await item.getByRole('heading', { name: reference, exact: true }).waitFor()
  await click('Edit node', item)
  await item.getByRole('textbox', { name: 'Current understanding' }).fill(text)
  await click('Save changes', item)
  await page.locator('.saved').filter({ hasText: 'Saved locally' }).waitFor()
  await click('Close node', item)
}

async function checkPromotionEvidence(page) {
  const { button, click, history, selectTask, modal, escape, item } = controls(page)
  // The other section already has a promoted result. Completing this task
  // must still leave its evidence clear and the ordinary action available.
  await click('Run history')
  await selectTask(first)
  await click('View item', history)
  await click(first, item)
  await click('Mark complete', item.locator('.ins-pane'))
  await page.locator('.saved').filter({ hasText: 'Saved locally' }).waitFor()
  await click('Close node', item)
  await click('Run history')
  await selectTask(first)
  await button('Promote to finding', history).waitFor()
  assert.equal(await history.getByRole('region', { name: 'Evidence since the run' }).count(), 0)
  await escape()

  await click('References')
  await click('Link ' + reference)
  await modal.locator('.kg-links .ws-row').filter({ hasText: 'Page 7' }).getByTitle('Edit link').click()
  await modal.locator('[name=locator]').fill('Page 9')
  await click('Save link', modal)
  await page.locator('.saved').filter({ hasText: 'Saved locally' }).waitFor()
  await click('Run history')
  await selectTask(first)
  const panel = await compareInputs(history)
  assert.equal(await panel.locator('li').count(), 1)
  assert.match(await panel.innerText(), /Location — Page 7[\s\S]*Location — Page 9/)
  await click('Cancel', panel)
  assert.equal(await button('Open linked finding', history).count(), 0)
  await escape()

  await click('Review inbox')
  await modal.getByLabel('Filter concerns').selectOption('answers')
  await modal.locator('summary').filter({ hasText: 'Earlier evidence' }).first().click()
  await click('Defer', modal)
  await modal.getByText('Deferred · 1', { exact: true }).click()
  await modal.locator('.deferred summary[data-concern]').click()
  await click('Bring back', modal)
  await button('Compare original answer', modal).waitFor()
  await escape()

  await click(reference)
  await editReference(page, correction)
  await click('Run history')
  await selectTask(first)
  await panel.getByText(reference, { exact: true }).waitFor()
  assert.equal(await button('Promote to finding', history).count(), 0)
  await compareInputs(history)
  assert.equal(await panel.locator('li').count(), 2)
  assert.match(await panel.innerText(), /numerical values come from the project data/)
  assert.ok((await panel.innerText()).includes(correction))
  await panel.getByText('Sent to worker').last().scrollIntoViewIfNeeded()
  await page.screenshot({ path: '.ui-test/desktop-promotion.png' })
  await click('Promote earlier answer', panel)
  await item.getByRole('heading', { name: first, exact: true }).waitFor()
  assert.equal(await item.locator('select').first().inputValue(), 'In review')
  const comparison = await compareInputs(item)
  await click('Open current item', comparison)
  await editReference(page, later)
  await compareInputs(item)
  await comparison.locator('.evidence-text').filter({ hasText: later }).waitFor()
  await comparison.locator('.evidence-diff').filter({ hasText: later }).waitFor()
  assert.ok(!(await comparison.innerText()).includes(correction))
  await click('Close node', item)
  await click('Project tree')
  console.log('Verified locator-only change, cancellation, historical promotion and a later reference edit.')
}

export async function testBatch(page, directory, data) {
  const {
    button,
    click,
    modal,
    review,
    history,
    progress,
    entries,
    escape,
    input,
    checkFinding,
    selectTask,
  } = controls(page)
  const effects = data.items.find((i) => i.id === 'effects')
  effects.contextIds = ['dataset', 'delta']
  Object.assign(effects.tasks[0], { selected: true, depth: 'Quick assessment' })
  const manuscript = data.items.find((i) => i.id === 'manuscript')
  manuscript.contextIds = ['ref1']
  data.links.push({ id: 'method-link', from: 'manuscript', to: 'ref1', label: 'Cites', locator: 'Page 7' })
  Object.assign(manuscript.tasks[0], {
    selected: true,
    depth: 'Detailed analysis',
  })
  const folder = path.join(directory, 'batch')
  const source = path.join(directory, 'batch.json')
  await mkdir(folder)
  await writeFile(source, JSON.stringify(data))
  await click('Import project')
  await input('Project or workspace JSON').fill(source)
  await click('Preview import', modal)
  await input('Destination folder').fill(folder)
  await click('Import project', modal)
  await click('Review batch · 2')
  await review.locator('.sim-options > summary').click()
  const picker = modelPicker(page)
  await picker.open('Orchestrator')
  await picker.click('Simulation')
  await picker.model('Sim Coordinator').click()
  await picker.close()
  await input('Sim Reviewer').uncheck()
  await input('Sim Analyst').uncheck()
  await review.getByRole('alert').filter({ hasText: 'Select at least one' }).waitFor()
  await input('Sim Analyst').check()
  await input('Sim Reviewer').check()
  await input('Call limit (enforced)').fill('2')
  await review.getByRole('alert').filter({ hasText: 'allow 3 calls' }).waitFor()
  await input('Call limit (enforced)').fill('3')
  await review.locator('.sim-extra > summary').click()
  await input('Model, spending and quota preferences (advisory)').fill(preferences)
  await input('Additional instructions for the orchestrator').fill(instructions)
  await input('Simulated response').selectOption('wrongDepth')
  await click('Save preview')
  await click('Start batch')
  await progress.getByText('Failed').waitFor()
  assert.match(await progress.innerText(), /1 call\b/)
  assert.equal(await entries.filter({ hasText: 'Not started' }).count(), 2)
  await escape()

  await click('Review batch · 2')
  await review.locator('.sim-options > summary').click()
  assert.equal(await picker.current('Orchestrator'), 'Sim Coordinator')
  assert.equal(await input('Call limit (enforced)').inputValue(), '3')
  await input('Simulated response').selectOption('normal')
  await click('Refresh saved preview')
  await button('Start batch').waitFor()
  const brief = await input('Orchestrator brief').inputValue()
  for (const text of [first, second, preferences, instructions]) assert.ok(brief.includes(text), brief)
  assert.ok(!brief.includes(excluded))
  for (const [task, depth] of [
    [first, 'Detailed analysis'],
    [second, 'Quick assessment'],
  ]) {
    await click('Review ' + task)
    const request = await input('Worker context').inputValue()
    assert.ok(request.includes(depth) && !request.includes(excluded) && !request.includes(instructions))
    reviewed.set(task, request)
  }
  await click('Start batch')
  await click('Approve assignments')
  await progress.getByText('Completed').waitFor()
  assert.equal(await input('Recorded request').inputValue(), brief)
  assert.match(await progress.innerText(), /3 calls/)
  assert.deepEqual(await entries.locator('small').allTextContents(), [
    'Sim Coordinator',
    'Sim Analyst',
    'Sim Reviewer',
  ])
  await selectTask(first)
  await selectTask(second)
  await page.screenshot({ path: '.ui-test/desktop-batch.png' })
  await history.locator('summary').filter({ hasText: 'Input revisions' }).click()
  await history.locator('.sim-source').filter({ hasText: 'Simulation table' }).waitFor()
  await click('Promote to finding')
  await checkFinding()
  await button('Review batch · 0').waitFor()
  await checkPromotionEvidence(page)
  console.log('Verified batch limits, failed schedule, scoped requests, completed results and promotion.')
}

export async function checkBatchReopened(page) {
  const { button, click, history, progress, entries, escape, input, item, checkFinding, selectTask } =
    controls(page)
  await button('Review batch · 0').waitFor()
  await page.locator('[data-section-id="effects"] .node-main').click()
  await click(second, item)
  await button('Mark complete', item.locator('.ins-pane')).waitFor()
  await click('Review result', item)
  await progress.getByText('Completed').waitFor()
  assert.equal(await input('Recorded request').inputValue(), reviewed.get(second))
  assert.equal(await input('Simulation').locator('option').count(), 2)
  assert.equal(await history.getByText('Promote to finding').count(), 0)
  await click('Open linked finding')
  await checkFinding()
  await item.getByRole('heading', { name: 'Sources of variation', exact: true }).waitFor()
  await click('Close node', item)
  await click('Run history')
  await selectTask(first)
  assert.match(await progress.innerText(), /3 calls/)
  await click('Open linked finding')
  const panel = await compareInputs(item)
  assert.ok((await panel.innerText()).includes(later))
  assert.match(await panel.innerText(), /numerical values come from the project data/)
  await click('Close node', item)
  await click('Run history')
  await selectTask(first)
  assert.match(await progress.innerText(), /3 calls/)
  await input('Simulation').selectOption({ index: 1 })
  await progress.getByText('Failed').waitFor()
  assert.equal(await entries.filter({ hasText: 'Not started' }).count(), 2)
  await escape()
  console.log('Verified restart, task and evidence links, and review without launching more work.')
  await checkEvidenceConflict(page)
}

async function checkEvidenceConflict(page) {
  const { button, click, review, history, progress, entries, escape, input, item } = controls(page)
  const saved = () => page.locator('.saved').filter({ hasText: 'Saved locally' }).waitFor()
  const openTask = async () => {
    await page.locator('[data-section-id="effects"] .node-main').click()
    await click(second, item)
  }
  await openTask()
  await click('Mark for next batch', item)
  await saved()
  await escape()
  await click('Close node', item)
  await click('Review batch · 1')
  await review.locator('.sim-options > summary').click()
  await input('Simulated response').selectOption('delayed')
  await click('Refresh saved preview')
  await click('Start batch')
  await click('Approve assignments')
  await progress.getByText('2 calls', { exact: true }).waitFor()
  await entries.filter({ hasText: second }).getByText('Working').waitFor()
  await escape()
  await click('Knowledge graph')
  await click('Fit graph')
  await page.locator('.kg-point[data-id="dataset"]').click()
  await click('Edit node', item)
  const amended = 'The table is being rechecked. Hold this comparison.'
  await item.getByRole('textbox', { name: 'Guidance', exact: true }).fill(amended)
  await click('Save changes', item)
  await saved()
  await click('Close node', item)
  await click('Run history')
  await progress.getByText('Needs review').waitFor({ timeout: 20000 })
  await entries.filter({ hasText: second }).click()
  await history.locator('.sim-result').filter({ hasText: second }).waitFor()
  assert.ok(!(await input('Recorded request').inputValue()).includes(amended))
  assert.equal(await button('Promote to finding', history).count(), 0)
  await escape()
  await button('Review batch · 1').waitFor()
  await click('Project tree')
  await openTask()
  await click('Review result', item)
  await progress.getByText('Completed').waitFor()
  await button('Open linked finding').waitFor()
  assert.equal(await input('Simulation').locator('option').count(), 3)
  await escape()
  await escape()
  await click('Close node', item)
  console.log('Verified a late reply stays separate after a selected data item changes.')
}
