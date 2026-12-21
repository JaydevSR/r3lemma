import assert from 'node:assert/strict'
import { button, field, history, invoke, narrow } from './controls.mjs'
import { openPilot } from './maps.mjs'

const task = 'Verify the two differences'
const second = 'Prepare a concise abstract'
const excluded = 'Sensitive observation · 1.06000'
const update = 'One more comparison at L = 80, h = 0.1.'
const setup = (p) => {
  const effects = p.items.find((i) => i.id === 'effects')
  effects.contextIds = ['dataset', 'delta']
  Object.assign(effects.tasks[0], { selected: true, depth: 'Quick assessment', details: 'Check both Δ values · 𝛍' })
  p.items.find((i) => i.id === 'dataset').summary = excluded
}
const footerFits = async (modal) => {
  const result = await modal.evaluate((el) => {
    const top = el.querySelector('.work-intro').getBoundingClientRect()
    const foot = el.querySelector('.work-save').getBoundingClientRect()
    const areas = [
      el,
      ...el.querySelectorAll('.work-queue,.work-material,.work-save,.work-intro,.work-task,.work-layout'),
    ]
    return [top.y, foot.bottom, innerHeight, ...areas.map((a) => a.scrollWidth - a.clientWidth)]
  })
  assert.ok(
    result[0] >= 0 && result[1] <= result[2] + 1 && result.slice(3).every((n) => n < 2),
    JSON.stringify(result),
  )
}

export async function planBatch(launch, quit) {
  const app = await launch(true)
  const { page } = app
  const snapshot = await openPilot(app, setup)
  const { id } = await snapshot()
  const modal = page.locator('.work-review')
  const historyView = page.locator('.sim-history')
  const combo = (name) => modal.getByRole('combobox', { name, exact: true })
  const press = (name) => button(modal, name).press('Enter')
  const request = field(modal, 'Worker context')
  const approval = button(modal, 'Start batch')
  const save = button(modal, 'Save preview')
  const refresh = button(modal, 'Refresh saved preview')
  const assertText = async (field, pattern) => {
    await page.waitForFunction(
      ([selector, term]) => document.querySelector(selector)?.value.includes(term),
      ['.work-text textarea', pattern],
    )
    const text = await field.inputValue()
    assert.ok(text.includes(pattern), text)
    assert.equal(
      parseInt((await modal.locator('.work-recipient small').innerText()).split(' ')[0].replace(/\D/g, '')),
      Buffer.byteLength(text, 'utf8'),
    )
    return text
  }
  await button(page, 'Review batch · 2').press('Enter')
  await field(modal, 'Orchestrator brief').waitFor()
  await footerFits(modal)
  const restore = await narrow(page)
  await press('Review ' + task)
  await assertText(request, excluded)
  await modal.locator('.work-evidence summary').click()
  const dataset = modal.getByRole('checkbox', { name: /Simulation table/ })
  assert.ok(await dataset.isChecked())
  await dataset.uncheck()
  const prior = await assertText(request, 'Check both Δ values · 𝛍')
  assert.ok(!prior.includes(excluded))
  await combo('Assignment mode').selectOption('Manual')
  await modal
    .getByRole('alert')
    .filter({ hasText: /eligible worker/ })
    .waitFor()
  assert.ok(await save.isDisabled())
  await combo('Assignment for ' + task).selectOption('Sim Reviewer')
  await modal.getByRole('checkbox', { name: 'Local only · ' + task, exact: true }).check()
  await combo('Assignment for ' + second).selectOption('Sim Analyst')
  await modal.locator('.sim-options > summary').click()
  const limit = modal.getByRole('spinbutton', { name: 'Call limit (enforced)' })
  await limit.fill('1')
  await modal.getByRole('alert').filter({ hasText: 'allow 2 calls' }).waitFor()
  await limit.fill('2')
  await modal.locator('.sim-options > summary').click()
  await footerFits(modal)
  await save.evaluate((b) => {
    b.click()
    b.click()
  })
  await approval.waitFor()
  assert.equal((await history(page, id)).length, 0)
  const receipt = modal.locator('.work-receipt')
  const initialReceipt = await receipt.innerText()
  assert.match(initialReceipt, /Preview saved .*· [a-f0-9]{10}/)
  assert.match(initialReceipt, /2 requests/)
  await press('Assignment summary')
  await modal.getByText(/Local summary only/).waitFor()
  assert.match(await field(modal, 'Assignment summary').inputValue(), /Required worker/)
  await footerFits(modal)

  // Delay one native response past a second change and check the first paint.
  await page.evaluate(() => {
    const normal = window.fetch
    window.fetch = async (...args) => {
      const result = normal(...args)
      if (String(args[0]).endsWith('/work_preview')) {
        window.fetch = normal
        await new Promise((resolve) => (window.releasePlan = resolve))
      }
      return result
    }
  })
  const stale = await combo('Assignment for ' + task).evaluate(async (el) => {
    el.value = 'Sim Analyst'
    el.dispatchEvent(new Event('change', { bubbles: true }))
    return new Promise((resolve) =>
      requestAnimationFrame(() => {
        const view = document.querySelector('.work-review')
        resolve([
          !!view.querySelector('.work-text'),
          view.innerText.includes('Start batch'),
          view.innerText.includes('Preview saved'),
        ])
      }),
    )
  })
  assert.deepEqual(stale, [false, false, false])
  await page.waitForFunction(() => window.releasePlan !== undefined)
  await combo('Depth for ' + task).selectOption('Detailed analysis')
  const latest = await assertText(request, 'Detailed analysis')
  await page.evaluate(() => window.releasePlan())
  await modal.locator('.work-stale').waitFor()
  assert.equal(await request.inputValue(), latest)
  assert.equal(await approval.count(), 0)
  await refresh.click()
  await approval.waitFor()
  assert.notEqual(await receipt.innerText(), initialReceipt)
  await footerFits(modal)

  // Commit an independent source change after the saved preview.
  const newer = await snapshot()
  const effects = newer.document.items.find((i) => i.id === 'effects')
  effects.summary = update
  effects.updated = new Date(Date.now() + 2500).toISOString()
  await invoke(page, 'save_document', { id, revision: newer.revision, document: newer.document })
  await approval.press('Enter')
  await modal
    .getByRole('alert')
    .filter({ hasText: /preview changed/ })
    .waitFor()
  assert.equal(await approval.count(), 0)
  assert.equal((await history(page, id)).length, 0)
  await press('Prepare again')
  const corrected = await assertText(request, update)
  assert.ok(!corrected.includes(excluded))
  await refresh.press('Enter')
  await approval.waitFor()
  await press('Review ' + second)
  const abstract = await assertText(request, 'Compare discretization errors')
  await restore()
  await approval.evaluate((node) => {
    node.click()
    node.click()
  })
  await historyView.locator('.sim-progress').getByText('Completed', { exact: true }).waitFor()
  const runs = await history(page, id)
  assert.equal(runs.length, 1)
  const run = runs[0]
  assert.equal(run.calls, 2)
  assert.equal(run.settings.limit, 2)
  assert.equal(run.settings.mode, 'Manual')
  assert.deepEqual(run.settings.localOnly, [effects.tasks[0].id])
  assert.equal(run.attempts.length, 2)
  for (const a of run.attempts) {
    assert.equal(a.request.role, 'worker')
    assert.equal(a.request.text, a.title === task ? corrected : abstract)
    assert.equal(a.model, 'Sim Analyst')
  }
  await page.keyboard.press('Escape')
  await button(page, 'Review batch · 0').press('Enter')
  await button(modal, 'Back to project').press('Enter')
  assert.equal((await history(page, id)).length, 1)
  await quit()
  console.log(
    'Passed exact manual payloads, local-only worker, exclusion, byte counts, narrow actions, changed revision, late responses, saved limit and rapid duplicate input.',
  )
}
