import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, mkdir, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright-core'
import { createApp } from '../server/index.mjs'

// A real browser and local API, isolated storage, and no access to the actual model runner.
const folder = path.resolve(os.tmpdir())
const directory = await mkdtemp(path.join(folder, 'workspace-ui-'))
const requests = []
let releaseEditor
const delayEditor = new Promise((resolve) => {
  releaseEditor = resolve
})
const app = createApp({
  directory,
  providers: async () => [
    { id: 'codex', name: 'Codex', available: true },
    { id: 'claude', name: 'Claude Code', available: true },
  ],
  execute: async (request, { progress }) => {
    requests.push(request)
    progress('Testing local workflow')
    if (request.instructions === 'Delayed revision') await delayEditor
    if (request.type === 'rework')
      return {
        calls: 1,
        results: [
          {
            itemId: request.items[0].id,
            summary: 'Both differences are limited to the tested endpoints.',
            model: 'Test editor',
            addressedCommentIds: [request.items[0].comments[0].id],
          },
        ],
      }
    return {
      calls: 1 + request.items.length,
      results: request.items.flatMap((item) =>
        item.tasks.map((task) => ({
          itemId: item.id,
          taskId: task.id,
          model: 'Test worker',
          summary: 'Checked the two differences using the paired values.',
        })),
      ),
    }
  },
})
const state = async () => JSON.parse(await readFile(path.join(directory, 'projects.json'), 'utf8')).projects
const errors = []
let browser, page
async function capture(name) {
  await page.waitForTimeout(330)
  await page.screenshot({ path: '.ui-test/' + name + '.png' })
}
try {
  await mkdir('.ui-test', { recursive: true })
  app.listen(0, '127.0.0.1')
  await once(app, 'listening')
  browser = await chromium.launch(
    process.env.PLAYWRIGHT_EXECUTABLE
      ? { executablePath: process.env.PLAYWRIGHT_EXECUTABLE }
      : { channel: 'msedge' },
  )
  page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(3800)
  page.on('pageerror', (e) => errors.push(String(e)))
  const button = (name, where = page) => where.getByRole('button', { name, exact: true })
  const press = (key) => page.keyboard.press(key)
  const saved = () => page.locator('.saved').filter({ hasText: 'Saved locally' }).waitFor()
  const modal = page.locator('dialog[open]')
  const inspector = page.locator('.ins-modal')
  const active = page.locator('.node-main[aria-current="true"] strong')
  await page.goto('http://127.0.0.1:' + app.address().port)
  await active.waitFor()
  assert.equal(await active.innerText(), 'Finite-size effects')
  // The desktop menu and reload restrictions belong to the Tauri window only.
  assert.ok(
    await page
      .locator('.brand')
      .evaluate(
        (el) =>
          el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })) &&
          el.dispatchEvent(new KeyboardEvent('keydown', { key: 'F5', bubbles: true, cancelable: true })),
      ),
  )
  await capture('tree')
  for (const [key, title] of [
    ['ArrowDown', 'Study design'],
    ['ArrowRight', 'Results'],
    ['ArrowDown', 'Sources of variation'],
    ['ArrowRight', 'Limits of the claim'],
    ['ArrowLeft', 'Sources of variation'],
    ['ArrowUp', 'Results'],
    ['ArrowDown', 'Sources of variation'],
  ]) {
    await press(key)
    assert.equal(await active.innerText(), title)
  }
  await press('Enter')
  await inspector.waitFor()
  assert.equal(await inspector.getAttribute('aria-label'), 'Sources of variation')
  await capture('node')
  await button('Comment on Current understanding · line 2').click()
  await page
    .locator('textarea[name=comment]')
    .fill('State that the calculation is limited to these endpoints.')
  await button('Add instruction').click()
  await button('Add comment').first().click()
  await button('Information').click()
  await page.locator('textarea[name=comment]').fill('Keep five decimal places.')
  await button('Save to guidance').click()
  await saved()
  await button('Rework').click()
  await button('Run rework', modal).click()
  await modal.getByText('Comment rework · done').waitFor()
  await saved()
  assert.equal(requests[0].items[0].comments.length, 1)
  assert.match(requests[0].items[0].comments[0].quote, /At L = 80/)
  assert.match(requests[0].items[0].context, /Keep five decimal/)
  await press('Escape')
  await button('History', inspector).click()
  await inspector.getByText(/Previous summary/).waitFor()
  await button('Overview', inspector).click()
  await inspector.getByText(/Both differences are limited/).waitFor()
  await button('Verify the two differences').click()
  await page.getByLabel('Depth', { exact: true }).selectOption({ label: 'Detailed analysis' })
  await button('Mark for next batch').click()
  await capture('task')
  await press('Escape')
  await button('Close node').click()
  await page.locator('.batch').click()
  await page.getByLabel('Worker 1 provider').selectOption('claude')
  await page.getByLabel('Orchestrator instructions').fill('Use the available quota for one task only.')
  await capture('batch')
  // An unsaved depth change must block dispatch. A corrected save should then allow one launch.
  await saved()
  await page.route(
    '**/api/projects',
    (route) =>
      route.fulfill({
        status: 503,
        json: { error: 'Test save failed.' },
      }),
    { times: 1 },
  )
  const batchDepth = modal.getByLabel('Depth for Verify the two differences')
  await batchDepth.selectOption('Quick assessment')
  await button('Start batch', modal).click()
  await modal.getByText('Test save failed.').waitFor()
  assert.equal(requests.length, 1)
  await batchDepth.selectOption('Detailed analysis')
  await saved()
  await button('Start batch', modal).click()
  await modal.getByText('Task batch · done').waitFor()
  await saved()
  const batch = requests[1]
  assert.equal(batch.items.length, 1)
  assert.equal(batch.items[0].tasks.length, 1)
  assert.equal(batch.items[0].tasks[0].depth, 'Detailed analysis')
  assert.equal(batch.maxCalls, 2)
  assert.equal(batch.model.provider, 'codex')
  assert.equal(batch.workers[0].provider, 'claude')
  assert.match(batch.instructions, /available quota/)
  const n = (await state())[0].items.find((i) => i.id === 'effects')
  assert.equal(n.tasks[0].selected, false)
  assert.match(n.tasks[0].result, /paired values/)
  assert.equal(n.comments.filter((c) => !c.resolved).length, 0)
  await button('View item', modal).click()
  await button('Verify the two differences').click()
  await button('Add result to knowledge graph').click()
  await page.getByRole('dialog', { name: 'Verify the two differences' }).waitFor()
  await saved()
  const updated = (await state())[0]
  const result = updated.items.find((i) => i.kind === 'Result' && i.summary === n.tasks[0].result)
  assert.ok(result && updated.links.some((l) => l.to === result.id && l.from === n.id))
  await page.reload()
  await active.waitFor()
  await button('Knowledge graph').click()
  await page.locator('.kg-point').first().waitFor()
  await capture('graph')
  await press('ArrowRight')
  await press('Enter')
  await inspector.waitFor()
  await button('Add comment').first().click()
  await press('Escape')
  await press('Escape')
  await button('References').click()
  await page.locator('.kg-ref-row').first().waitFor()
  await capture('references')
  assert.equal(await page.locator('.kg-ref-row').count(), 2)
  await page.locator('.kg-ref-title').first().click()
  await button('Close node').click()
  await button('Add reference').click()
  await modal.locator('input[name=title]').fill('Finite-size study notes')
  await modal.locator('select[name=link]').selectOption({ label: 'Initial data' })
  await modal.locator('input[name=locator]').fill('Page 4')
  await button('Create reference', modal).click()
  await button('Close node').click()
  await button('Show usage for Finite-size study notes').click()
  await page.locator('.kg-usage-row').filter({ hasText: 'Page 4' }).click()
  assert.equal(await inspector.getAttribute('aria-label'), 'Initial data')
  await button('Close node').click()
  await press('Control+k')
  await page
    .getByLabel('Find in project', { exact: true })
    .filter({ visible: true })
    .last()
    .fill('Sources of variation')
  await press('Enter')
  await button('Edit node').click()
  await page.getByLabel('Parent section').selectOption({ label: 'Manuscript' })
  await button('Save changes').click()
  await saved()
  assert.equal((await state())[0].items.find((i) => i.id === 'effects').parentId, 'manuscript')
  await button('Close node').click()
  await button('New project').click()
  await modal.locator('input[name=title]').fill('Example project')
  await modal.locator('textarea[name=objective]').fill('What can we establish?')
  await button('Create project', modal).click()
  await button('Add section').click()
  await modal.locator('input[name=title]').fill('Observations')
  await button('Create section', modal).click()
  await inspector.waitFor()
  await button('Close node').click()
  await saved()
  await page.reload()
  await active.waitFor()
  assert.equal(await active.innerText(), 'Example project')
  await press('ArrowDown')
  assert.equal(await active.innerText(), 'Observations')
  // Give the researcher time to make a competing edit before the agent responds.
  await press('Enter')
  await button('Add comment').click()
  await page.locator('textarea[name=comment]').fill('Propose a summary.')
  await button('Add instruction').click()
  await button('Rework').click()
  await modal.locator('textarea').fill('Delayed revision')
  await button('Run rework', modal).click()
  await button('Stop run').waitFor()
  await button('Close dialog').click()
  await button('Edit node').click()
  await page.getByLabel('Current understanding', { exact: true }).fill('Updated by the researcher.')
  await button('Save changes').click()
  await saved()
  releaseEditor()
  await button('History', inspector).click()
  await inspector.getByText(/Newer edits preserved/).waitFor()
  await saved()
  const edited = (await state())[1].items.find((i) => i.title === 'Observations')
  assert.equal(edited.summary, 'Updated by the researcher.')
  assert.equal(edited.comments[0].resolved, false)
  await button('Close node').click()
  await page.locator('.project').first().click()
  await page.getByTitle('Switch theme').click()
  await capture('light')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.reload()
  await active.waitFor()
  await capture('mobile')
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390)
  await press('Enter')
  await inspector.waitFor()
  await capture('mobile-node')
  assert.deepEqual(errors, [])
  assert.equal(requests.length, 3)
  console.log(
    'Passed interface checks for navigation, comments, saved revisions, task selection, model selection, batch results, graph, references, projects and mobile layout.',
  )
} catch (e) {
  if (page) {
    console.error(
      errors,
      await page
        .locator('body')
        .innerText()
        .then((s) => s.slice(-980))
        .catch(() => ''),
    )
    await capture('failure').catch(() => {})
  }
  throw e
} finally {
  releaseEditor()
  await browser?.close()
  await new Promise((resolve) => app.close(resolve))
  if (path.dirname(directory) === folder && path.basename(directory).startsWith('workspace-ui-'))
    await rm(directory, { force: true, recursive: true, maxRetries: 3 })
}
