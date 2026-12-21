import assert from 'node:assert/strict'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { access, mkdir, readFile, unlink, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { modelPicker } from './model-picker.mjs'

const planner = 'ui-codex-planner'
const worker = 'ui-codex-worker'
const custom = 'custom-research-model'
const local = 'local-research:7b'
const sonnet = 'claude-sonnet-5-5'
const reported = 'ui-claude-reported'
const legacy = 'claude-haiku-4-5'
const task = 'Isolate the effect of system size'
const title = 'Model selection study'
const question = 'Which comparisons isolate a single variable?'
const folder = (dir) => path.join(dir, 'catalog-study')
let port, expectedCalls

function controls(page) {
  const modal = page.locator('dialog[open]')
  const button = (name, scope = modal) => scope.getByRole('button', { name, exact: true })
  const click = (name, scope) => button(name, scope).click()
  const text = (name) => modal.getByRole('textbox', { name, exact: true })
  const escape = () => page.keyboard.press('Escape')
  return { modal, button, click, text, escape }
}

async function calls(bin) {
  try {
    return (await readFile(path.join(bin, 'calls.log'), 'utf8')).split(/\r?\n/).filter(Boolean)
  } catch (reason) {
    if (reason.code === 'ENOENT') return []
    throw reason
  }
}

async function capture(bin, model, input, effort, priority = false) {
  const read = (suffix) => readFile(path.join(bin, model + suffix), 'utf8')
  assert.equal(await read('.txt'), input)
  assert.deepEqual(JSON.parse(await read('.options.json')), { effort, priority })
}

async function checkAccount(page, bin, provider) {
  const { modal, click, button } = controls(page)
  const marker = path.join(bin, provider + '.signed-in')
  const status = (name) => modal.getByText(name, { exact: true }).waitFor()
  await status('Sign-in not checked')
  await click('Check sign-in')
  await status('Signed out')
  if (provider === 'codex') {
    // Cancel a fixture only after its login process has actually started.
    const slow = path.join(bin, 'slow-login')
    await writeFile(slow, '')
    try {
      await click('Sign in')
      const started = path.join(bin, provider + '.login-started')
      const deadline = Date.now() + 5000
      while (Date.now() < deadline && !existsSync(started)) await delay(50)
      await access(started)
      await click('Cancel sign-in')
      await status('Sign-in not checked')
      assert.ok(await button('Sign in').isEnabled())
      await assert.rejects(access(marker), { code: 'ENOENT' })
    } finally {
      await unlink(slow)
    }
  }
  await click('Sign in')
  await status('Signed in')
  await access(marker)
  if (provider === 'codex') await page.screenshot({ path: '.ui-test/desktop-codex-settings.png' })
  await click('Sign out')
  await button('Confirm sign-out').waitFor()
  await click('Cancel')
  await button('Sign out').waitFor()
  await status('Signed in')
  await access(marker)
  await click('Sign out')
  await click('Confirm sign-out')
  await status('Signed out')
  await assert.rejects(access(marker), { code: 'ENOENT' })
  assert.deepEqual(await calls(bin), expectedCalls)
}

async function settings(page, bin) {
  const { modal, click, text, escape } = controls(page)
  const row = (id) => modal.locator('[data-model-slug="' + id + '"]')
  const requests = []
  const server = createServer((req, res) => {
    requests.push([req.method, req.url, req.headers.authorization, req.headers.cookie])
    res.setHeader('Content-Type', 'application/json')
    res.end(requests.length === 1 ? JSON.stringify({ data: [{ id: local }] }) : 'private diagnostic')
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  port = String(server.address().port)
  try {
    await click('Provider settings', page)
    await click('Codex CLI')
    await modal.getByText(worker, { exact: true }).waitFor()
    // The test executable creates this marker when its bundled catalog is read.
    await access(path.join(bin, 'catalog-read'))
    await click('Claude Code')
    for (const [id, name] of [
      [sonnet, 'Claude Sonnet 5.5'],
      ['claude-haiku-5-5', 'Claude Haiku 5.5'],
      ['claude-opus-5-5', 'Claude Opus 5.5'],
      ['claude-fable-5-2', 'Claude Fable 5.2'],
    ]) {
      await row(id).getByText(name, { exact: true }).waitFor()
    }
    await row(legacy).getByText('Legacy', { exact: true }).waitFor()
    const filter = modal.getByRole('searchbox', { name: 'Filter models' })
    await filter.fill('claude-sonnet-5.5')
    await row(sonnet).waitFor()
    assert.equal(await modal.locator('[data-model-slug]').count(), 1)
    await filter.clear()
    assert.equal(await row(reported).count(), 0)
    // Older registries stored the family alias. Its star must appear and
    // be removable on the versioned row, without creating an alias row.
    for (const [id, favorite] of [
      ['sonnet', true],
      [sonnet, false],
    ]) {
      const providers = await page.evaluate(
        (change) => window.__TAURI_INTERNALS__.invoke('edit_provider', { change }),
        { kind: 'favorite', choice: 'claude:' + id, favorite },
      )
      const { models } = providers.find((entry) => entry.provider === 'claude')
      assert.equal(models.find((model) => model.id === sonnet).favorite, favorite)
      assert.ok(!models.some((model) => model.id === 'sonnet'))
    }
    for (const provider of ['claude', 'codex']) {
      await assert.rejects(access(path.join(bin, provider + '-initialized')), { code: 'ENOENT' })
    }
    await click('Codex CLI')
    await click('Add custom model')
    await text('Custom model ID').fill(custom)
    await click('Add model')
    await modal.getByText(custom, { exact: true }).waitFor()
    // Failed CLI discovery preserves custom entries and the bundled Claude list.
    const badCatalog = path.join(bin, 'bad-catalog')
    const badProbe = path.join(bin, 'bad-claude-probe')
    await writeFile(badCatalog, '')
    await writeFile(badProbe, '')
    await click('Refresh providers')
    await modal.getByRole('status').filter({ hasText: 'Providers refreshed.' }).waitFor()
    await modal.getByText(worker, { exact: true }).waitFor({ state: 'hidden' })
    assert.ok(!(await modal.innerText()).includes('private diagnostic'))
    assert.ok(await modal.getByText(custom, { exact: true }).isVisible())
    await row('ui-extra-codex').getByText('Codex Extra', { exact: true }).waitFor()
    await click('Claude Code')
    await row(sonnet).waitFor()
    assert.equal(await row(reported).count(), 0)
    assert.ok(!(await modal.innerText()).includes('private diagnostic'))
    await access(path.join(bin, 'claude-initialized'))
    await access(path.join(bin, 'codex-initialized'))
    await unlink(badCatalog)
    await unlink(badProbe)
    await click('Refresh providers')
    await row(reported).getByText('Research Extra', { exact: true }).waitFor()
    await row(reported).getByText('Reported', { exact: true }).waitFor()
    for (const id of ['default', 'sonnet', 'sonnet-route', '--invalid']) assert.equal(await row(id).count(), 0)
    assert.equal(await row(reported).count(), 1)
    const providers = await page.evaluate(() => window.__TAURI_INTERNALS__.invoke('list_providers'))
    assert.doesNotMatch(JSON.stringify(providers), /private@example\.test|private diagnostic/)
    const claude = providers.find((entry) => entry.provider === 'claude')
    assert.deepEqual(claude.models.find(({ id }) => id === reported).efforts, ['low', 'high'])
    assert.deepEqual(await calls(bin), expectedCalls)
    await page.screenshot({ path: '.ui-test/desktop-claude-catalog.png' })
    await click('Codex CLI')
    await row('ui-extra-codex').waitFor()
    await modal.getByText(worker, { exact: true }).waitFor()
    await checkAccount(page, bin, 'codex')
    await click('Claude Code')
    await row(sonnet).waitFor()
    await checkAccount(page, bin, 'claude')
    await row(reported).waitFor({ state: 'detached' })
    await row(sonnet).waitFor()
    console.log('Verified offline catalogs, explicit provider discovery, fallback, sign-in and sign-out.')
    await click('Local model')
    await text('Server port').fill(port)
    assert.deepEqual(requests, [])
    await click('Refresh models')
    await modal.getByText(local, { exact: true }).waitFor()
    await page.screenshot({ path: '.ui-test/desktop-catalog.png' })
    await click('Refresh models')
    await modal.getByRole('alert').waitFor()
    assert.ok(!(await modal.innerText()).includes('private diagnostic'))
    assert.deepEqual(requests, Array(2).fill(['GET', '/v1/models', undefined, undefined]))
    await escape()
    await modal.waitFor({ state: 'hidden' })
  } finally {
    server.closeAllConnections()
    server.close()
  }
}

async function initialize(page, directory, bin) {
  const { modal, click, text } = controls(page)
  const picker = modelPicker(page)
  const root = {
    id: 'root',
    parentId: null,
    title,
    purpose: question,
    hypothesis: '',
    question: '',
    sourceIds: [],
    tasks: [{ id: 'compare', title: task, details: '' }],
  }
  await mkdir(folder(directory))
  await writeFile(path.join(bin, sonnet + '.json'), JSON.stringify({ sections: [root] }))
  await click('New project', page)
  await click('Assisted')
  await text('Project name').fill(title)
  await text('Research question').fill(question)
  await text('Project folder').fill(folder(directory))
  assert.equal(await picker.current('Draft'), 'Sim Initializer')
  await picker.open('Draft')
  assert.equal(await picker.effort.count(), 0)
  await picker.click('Local model')
  await picker.model(local).click()
  assert.equal(await picker.effort.count(), 0)
  await picker.close()
  assert.equal(await picker.current('Draft'), '127.0.0.1:' + port + ' · ' + local)
  await picker.open('Draft')
  await picker.click('Claude Code')
  await picker.model(sonnet).waitFor()
  assert.equal(await picker.model(legacy).count(), 0)
  const toggle = picker.panel.locator('[data-model-legacy-toggle]')
  await toggle.click()
  await picker.model(legacy).click()
  assert.equal(await picker.effort.count(), 0)
  await toggle.click()
  // Alias search includes older models even when the legacy section is collapsed.
  await picker.search.fill('claude-haiku-4-5-20251001')
  await picker.model(legacy).waitFor()
  await picker.search.fill('sonnet-5.5')
  await picker.model(sonnet).click()
  await picker.radio(picker.effort, 'Extra high').click()
  assert.ok(await picker.radio(picker.effort, 'Max').isVisible())
  assert.equal(await picker.effort.getByText(/ultrathink|ultracode/i).count(), 0)
  assert.equal(await picker.tier.count(), 0)
  await page.screenshot({ path: '.ui-test/desktop-claude-picker.png' })
  await picker.close()
  assert.equal(await picker.current('Draft'), 'Claude Code · ' + sonnet + ' · Extra high effort')
  await click('Preview request')
  const input = await text('Initialization request').inputValue()
  assert.match(await modal.innerText(), /claude-sonnet-5-5.*extra high/i)
  assert.ok(!input.includes(custom) && !input.includes(local))
  assert.deepEqual(await calls(bin), expectedCalls)
  await click('Generate draft')
  await modal.locator('.draft-editor').waitFor()
  expectedCalls.push(sonnet)
  await capture(bin, sonnet, input, 'xhigh')
  await click('Review installation')
  await click('Approve project')
  await modal.waitFor({ state: 'hidden' })
  await page.getByRole('heading', { name: question, exact: true }).waitFor()
}

async function checkHistory(page, bin) {
  const { modal, escape, text } = controls(page)
  await modal.locator('.sim-progress').getByText('Completed', { exact: true }).waitFor({ timeout: 15000 })
  const entries = modal.locator('.sim-entries button')
  assert.match(await entries.first().innerText(), /ui-codex-planner.*low/i)
  assert.match(await entries.last().innerText(), /ui-codex-worker.*high.*priority/i)
  for (const [index, model] of [planner, worker].entries()) {
    await entries.nth(index).click()
    assert.equal(
      await text('Recorded request').inputValue(),
      await readFile(path.join(bin, model + '.txt'), 'utf8'),
    )
  }
  await escape()
  assert.deepEqual(await calls(bin), expectedCalls)
}

export async function testCatalog(page, directory, bin) {
  const { modal, button, click, text, escape } = controls(page)
  const picker = modelPicker(page)
  const { effort, tier, radio } = picker
  expectedCalls = await calls(bin)
  await settings(page, bin)
  // The backend must enforce model capabilities even if a caller bypasses the picker.
  await assert.rejects(
    page.evaluate(
      (model) =>
        window.__TAURI_INTERNALS__.invoke('preview_draft', {
          model,
          scenario: 'normal',
          brief: { title: 'Unsupported', question: 'Test?', contribution: '', constraints: '', sources: [] },
        }),
      'codex:' + planner + '?effort=high',
    ),
    /supported options/i,
  )
  await initialize(page, directory, bin)

  const inspector = page.locator('.ins-modal')
  await page.locator('.tree-root .node-main').click()
  await click('Rework', inspector)
  await picker.open('Rework')
  await picker.click('Codex CLI')
  await picker.search.fill('unlisted-model')
  await picker.panel.getByText(/No matching models/).waitFor()
  await picker.click('Claude Code')
  assert.equal(await picker.search.inputValue(), '')
  await picker.close()
  assert.equal(await picker.current('Rework'), 'Sim Editor', 'Browsing must preserve the selection')
  // Previously approved family aliases remain valid without silently pinning a version.
  await picker.open('Rework')
  await picker.click('Claude Code')
  await picker.click('Enter model ID')
  await picker.field('Model ID').fill('sonnet')
  await picker.click('Use model')
  await radio(effort, 'Medium').click()
  await picker.close()
  assert.equal(await picker.current('Rework'), 'Claude Code · sonnet · Medium effort')
  await text('Rework instructions').waitFor()
  await picker.open('Rework')
  await picker.click('Codex CLI')
  await picker.click('Enter model ID')
  await picker.field('Model ID').fill('unlisted-model')
  await picker.click('Use model')
  assert.equal(await effort.count(), 0)
  await picker.close()
  assert.equal(await picker.current('Rework'), 'Codex CLI · unlisted-model')
  await text('Rework instructions').waitFor()
  await picker.open('Rework')
  await picker.click('Codex CLI')
  await picker.model(planner).hover()
  await picker.click('Favorite ' + planner)
  await picker.button('Unfavorite ' + planner).waitFor()
  // Search across providers from a different tab. Enter picks the top match.
  await picker.click('Claude Code')
  await picker.search.fill('Research Worker')
  await picker.model(worker).waitFor()
  assert.equal(await picker.model(planner).count(), 0)
  await picker.search.press('Enter')
  await radio(tier, 'Priority').click()
  await radio(effort, 'High').click()
  await picker.close()
  assert.match(await picker.current('Rework'), /ui-codex-worker.*high.*priority/i)
  await picker.open('Rework')
  await picker.search.fill(planner)
  await picker.model(planner).click()
  assert.ok(await radio(effort, 'Provider default').isChecked())
  assert.equal(await tier.count(), 0)
  await picker.close()
  await escape()
  await click(task, inspector)
  await click('Mark for next batch', inspector)
  await escape()
  await click('Close node', inspector)

  const assignment = {
    itemId: 'root',
    taskId: 'compare',
    depth: 'Quick assessment',
    worker: 'codex:' + worker + '?effort=high&tier=priority',
  }
  await writeFile(path.join(bin, planner + '.json'), JSON.stringify({ assignments: [assignment] }))
  await writeFile(path.join(bin, worker + '.json'), JSON.stringify({ summary: 'Hold the time step fixed.' }))
  await click('Review batch · 1', page)
  await modal.locator('.sim-options > summary').click()
  await picker.open('Orchestrator')
  await picker.click('Favorites')
  await picker.model(planner).click()
  await radio(effort, 'Low').waitFor()
  assert.equal(await effort.getByRole('radio').count(), 2)
  assert.ok(await radio(effort, 'Provider default').isChecked())
  await radio(effort, 'Provider default').press('ArrowDown')
  assert.ok(await radio(effort, 'Low').isChecked())
  await picker.close()
  for (const name of ['Sim Analyst', 'Sim Reviewer'])
    await modal.getByRole('checkbox', { name, exact: true }).uncheck()
  await click('Add worker')
  await picker.open('Worker 1')
  await picker.click('Local model')
  await picker.click('Enter model ID')
  assert.equal(await picker.field('Server port').inputValue(), port)
  await picker.click('Codex CLI')
  await picker.model(worker).click()
  assert.ok(await radio(tier, 'Standard').isChecked())
  await radio(tier, 'Priority').click()
  await picker.close()
  await click('Save preview')
  await button('Start batch').waitFor()
  await picker.open('Worker 1')
  await picker.model(worker).waitFor()
  assert.equal(await picker.button('Codex CLI').getAttribute('aria-pressed'), 'true')
  assert.ok(await radio(tier, 'Priority').isChecked())
  await radio(effort, 'High').click()
  await modal.locator('.work-stale').waitFor()
  await page.screenshot({ path: '.ui-test/desktop-model-effort.png' })
  await picker.close()
  assert.equal(await button('Start batch').count(), 0)
  await modal.locator('.sim-options > summary').click()
  await click('Refresh saved preview')
  await button('Start batch').waitFor()
  assert.match(await modal.locator('.provider-destinations').innerText(), /ui-codex-worker.*high.*priority/i)
  const plan = await text('Orchestrator brief').inputValue()
  assert.ok(plan.includes(assignment.worker))
  await click('Review ' + task)
  const context = await text('Worker context').inputValue()
  assert.deepEqual(await calls(bin), expectedCalls)
  await click('Start batch')
  await click('Approve assignments')
  expectedCalls.push(planner, worker)
  await checkHistory(page, bin)
  await capture(bin, planner, plan, 'low')
  await capture(bin, worker, context, 'high', true)
  console.log(
    'Verified offline catalogs, explicit loopback refresh, keyboard selection, stale options and CLI arguments.',
  )
}

export async function checkCatalogReopened(page, directory, bin) {
  const { modal, button, click, escape } = controls(page)
  const picker = modelPicker(page)
  await page
    .locator('.project-list .project')
    .filter({ hasText: folder(directory) })
    .click()
  await button('Review batch · 0', page).waitFor()
  await click('Run history', page)
  await checkHistory(page, bin)
  await click('New project', page)
  await click('Assisted')
  await picker.open('Draft')
  await picker.click('Codex CLI')
  await picker.model(custom).waitFor()
  assert.equal(await picker.panel.getByRole('option').first().getAttribute('data-model-id'), planner)
  await page.screenshot({ path: '.ui-test/desktop-model-picker.png' })
  await picker.model(planner).hover()
  await picker.click('Unfavorite ' + planner)
  await picker.button('Favorite ' + planner).waitFor()
  await picker.click('Favorites')
  assert.equal(await picker.model(planner).count(), 0)
  await picker.click('Local model')
  await picker.model(local).click()
  await picker.close()
  assert.equal(await picker.current('Draft'), '127.0.0.1:' + port + ' · ' + local)
  await escape()
  await modal.waitFor({ state: 'hidden' })
  await click('Provider settings', page)
  await click('Codex CLI')
  await click('Remove ' + custom)
  await button('Remove ' + custom).waitFor({ state: 'hidden' })
  await click('Local model')
  await click('Forget server')
  await button('Forget server').waitFor({ state: 'hidden' })
  assert.equal(await modal.getByText(local, { exact: true }).count(), 0)
  await escape()
  assert.deepEqual(await calls(bin), expectedCalls)
  console.log('Verified saved favorites, IDs, local port, recorded options and preference removal after restart.')
}

export async function checkUnavailableProviders(page, bin) {
  const { modal, button, click, text, escape } = controls(page)
  const picker = modelPicker(page)
  await click('Provider settings', page)
  await modal.getByText('Installed · Incompatible', { exact: true }).waitFor()
  await click('Claude Code')
  await modal.getByText('Not installed', { exact: true }).waitFor()
  await escape()
  await click('New project', page)
  assert.ok(await button('Manual').isEnabled())
  await click('Assisted')
  await text('Project name').fill('Offline study')
  await text('Research question').fill(question)
  await picker.open('Draft')
  for (const [provider, explanation] of [
    ['Codex CLI', /update this cli/i],
    ['Claude Code', /install the native claude/i],
  ]) {
    await picker.click(provider)
    await picker.panel.getByRole('status').filter({ hasText: explanation }).waitFor()
    assert.equal(await picker.panel.getByRole('option', { disabled: false }).count(), 0)
    assert.equal(await picker.panel.getByRole('button', { name: 'Enter model ID', disabled: false }).count(), 0)
  }
  await picker.close()
  assert.equal(await picker.current('Draft'), 'Sim Initializer')
  await picker.open('Draft')
  await picker.click('Simulation')
  await picker.model('Sim Initializer').click()
  await picker.close()
  await click('Preview request')
  await click('Generate draft')
  await modal.locator('.draft-editor').waitFor()
  await escape()
  await click('Discard all')
  await modal.waitFor({ state: 'hidden' })
  assert.deepEqual(await calls(bin), expectedCalls)
  console.log('Verified missing and incompatible providers, explicit switching and offline simulation.')
}
