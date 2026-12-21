import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, mkdir, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright-core'
import { createApp } from '../server/index.mjs'
import { browserRecovery } from './browser-recovery.mjs'
import { inspectTree, inspectGraph } from './map-geometry.mjs'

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
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  page = await context.newPage()
  page.setDefaultTimeout(3800)
  page.on('pageerror', (e) => errors.push(String(e)))
  const button = (name, where = page) => where.getByRole('button', { name, exact: true })
  const press = (key) => page.keyboard.press(key)
  const saved = () => page.locator('.saved').filter({ hasText: 'Saved locally' }).waitFor()
  const modal = page.locator('dialog[open]')
  const inspector = page.locator('.ins-modal')
  const active = page.locator('.node-main[aria-current="true"] strong')
  const server = 'http://127.0.0.1:' + app.address().port
  const external = []
  page.context().on('request', (req) => {
    // Edge renders its own downloads panel after an export. Its icon requests are internal.
    if (
      !req.url().startsWith(server + '/') &&
      !['data:', 'blob:', 'edge:', 'chrome:'].includes(new URL(req.url()).protocol)
    )
      external.push(req.url())
  })
  await page.goto(server)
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
  const historyOf = async () => (await state())[0].items.find((i) => i.id === 'effects').history
  const oldHistory = await historyOf()
  await button('Edit node').click()
  const objective = inspector.locator('textarea[name=objective]')
  await objective.fill('Unsubmitted objective')
  await button('History', inspector).click()
  await button('Overview', inspector).click()
  assert.equal(await objective.inputValue(), 'Unsubmitted objective')
  await objective.press('Escape')
  await modal.getByRole('button', { name: 'Keep editing' }).click()
  assert.ok(await objective.evaluate((el) => document.activeElement === el))
  await press('Escape')
  await button('Discard edits', modal).click()
  await inspector.locator('.ins-pane[inert]').waitFor({ state: 'attached' })
  assert.deepEqual(await historyOf(), oldHistory)
  await page.route(
    '**/api/projects',
    (route) => route.fulfill({ status: 503, json: { error: 'Could not save this comment.' } }),
    { times: 1 },
  )
  await button('Comment on Current understanding · line 2').click()
  await page.locator('textarea[name=comment]').fill('State that the calculation is limited to these endpoints.')
  await button('Add instruction').click()
  const issue = inspector.getByRole('alert')
  await issue.getByText(/Could not save this comment/).waitFor()
  assert.deepEqual(await historyOf(), oldHistory)
  await button('Comments', inspector).click()
  await inspector.getByText('State that the calculation is limited to these endpoints.').waitFor()
  await button('Retry save', issue).click()
  await saved()
  assert.equal((await historyOf()).length, oldHistory.length + 1)
  await button('Overview', inspector).click()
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
  const instructions = page.getByLabel('Orchestrator instructions')
  await instructions.fill('Use the available quota for one task only.')
  const instructionsBox = await instructions.boundingBox()
  const footer = await modal.locator('.browser-footer').boundingBox()
  assert.ok(instructionsBox.y + instructionsBox.height <= footer.y + 1, JSON.stringify({ instructionsBox, footer }))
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
  await modal.getByText('Test save failed.').waitFor()
  assert.ok(await button('Start batch', modal).isDisabled())
  await modal.getByLabel('Orchestrator model').press('Enter')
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
  await inspectGraph(page)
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
  for (const scale of [0.68, 0.9, 1, 1.75]) await inspectTree(page, scale)
  const device = await page.context().newCDPSession(page)
  await device.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 })
  assert.equal(await page.evaluate(() => matchMedia('(pointer:coarse)').matches), true)
  const touch = async (name, where = page.locator('.tree-footer')) => {
    const target = button(name, where)
    await target.scrollIntoViewIfNeeded()
    const rect = await target.boundingBox()
    assert.ok(rect.height >= 43.9 && rect.width >= 43.9, name + ' measured ' + rect.width + '×' + rect.height)
    await device.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }],
    })
    await device.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  }
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    for (const scale of [0.68, 0.9]) await inspectTree(page, scale, true)
    await touch('Collapse')
    await button('Expand').waitFor()
    await touch('Expand')
    await button('Collapse').waitFor()
    await touch('Add section')
    await modal.locator('input[name=title]').waitFor()
    await press('Escape')
  }
  await touch('Open')
  await inspector.waitFor()
  await touch('Comment on Objective', inspector)
  await inspector.locator('.ins-pane textarea[name=comment]:focus').waitFor()
  await inspector.locator('.ins-document[inert]').waitFor({ state: 'attached' })
  await touch('Close side panel', inspector)
  await inspector.locator('.ins-pane[inert]').waitFor({ state: 'attached' })
  await touch('Close node', inspector)
  await inspector.waitFor({ state: 'hidden' })
  await touch('Knowledge graph', page.locator('.views'))
  const graph = page.locator('.kg-graph')
  await graph.locator('.kg-caption select').selectOption('finding')
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    await touch('Direct links', graph)
    await graph.locator('.kg-relations').waitFor()
    await touch('Fit graph', graph)
    await capture('mobile-graph-' + width)
    const overview = await inspectGraph(page, true)
    assert.ok(overview.edges > 1 && overview.nodes > 1)
    await touch('Direct links', graph)
    await graph.locator('.kg-relations').waitFor({ state: 'hidden' })
  }
  await touch('References', page.locator('.views'))
  const library = page.locator('.kg-library')
  await library.getByRole('heading', { name: 'References', level: 1 }).waitFor()
  const ref = library.locator('[data-id=ref1]')
  await touch('Show usage for Full factorial designs', ref)
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 })
    const searchBox = await library.locator('.kg-search input').boundingBox()
    assert.ok(searchBox.width >= 44 && searchBox.height >= 44, JSON.stringify(searchBox))
    await capture('mobile-references-' + width)
    const failures = await ref.evaluate((article) => {
      const rects = [...article.querySelectorAll('button,a')].map((el) => el.getBoundingClientRect())
      return rects
        .filter(
          (a, i) =>
            a.width < 43.9 ||
            a.height < 43.9 ||
            a.x < 0 ||
            a.right > innerWidth + 1 ||
            rects
              .slice(i + 1)
              .some(
                (b) =>
                  Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
                  Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1,
              ),
        )
        .map((r) => [r.x, r.y, r.width, r.height])
    })
    assert.deepEqual(failures, [])
  }
  const cited = ref.locator('.kg-usage-row').filter({ hasText: 'Table 3.2' })
  const address = page.url()
  await cited.press('Enter')
  await inspector.getByRole('heading', { name: 'Controlled runs', exact: true }).waitFor()
  await press('Escape')
  await ref.locator('.kg-usage-row:focus').filter({ hasText: 'Table 3.2' }).waitFor()
  assert.equal(page.url(), address)
  assert.equal(page.context().pages().length, 1)
  await press('Escape')
  await ref.locator('.kg-book:focus').waitFor()
  await touch('Project tree', page.locator('.views'))
  await device.send('Emulation.setTouchEmulationEnabled', { enabled: false })
  await device.detach()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.locator('.tree-map').focus()
  await press('Enter')
  await inspector.waitFor()
  await capture('mobile-node')
  await button('Close node', inspector).press('Enter')
  await browserRecovery(page, capture, state)
  assert.deepEqual(external, [])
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
