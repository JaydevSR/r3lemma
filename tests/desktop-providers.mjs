import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { modelPicker } from './model-picker.mjs'

// The harness restricts provider discovery to the compiled fixtures.
const question = 'Can the paired observations isolate the effect of size?'
const instruction = 'Explain which variables changed together.'
const revised = 'Size and time step varied together in the paired observations.'
const task = 'Propose an independent comparison'
const depth = 'Quick assessment'
const result = 'Hold the time step fixed and compare two sizes.'
const privateText = 'Unrelated notes must stay private.'
const providers = ['codex', 'claude', 'local']
const folder = (dir, name) => path.join(dir, 'provider-' + name)

function project() {
  const updated = new Date().toISOString()
  const root = {
    id: 'root',
    title: 'Paired observations',
    kind: 'Section',
    status: 'Open',
    objective: question,
    summary: 'Two inputs changed.',
    guidance: '',
    history: [],
    updated,
    comments: [
      {
        id: 'instruction',
        created: updated,
        body: instruction,
        anchor: 'Current understanding',
        quote: '',
        resolved: false,
        kind: 'instruction',
      },
    ],
    tasks: [{ id: 'compare', title: task, depth, details: '', selected: true, done: false }],
  }
  const privateItem = {
    ...root,
    id: 'private',
    title: 'Other work',
    parentId: 'root',
    summary: privateText,
    objective: '',
    comments: [],
    tasks: [],
  }
  return { id: 'pilot', title: root.title, color: '#70dec0', updated, items: [root, privateItem], links: [] }
}

async function localServer(replies, received) {
  const server = createServer(async (req, res) => {
    try {
      let raw = ''
      req.setEncoding('utf8')
      for await (const chunk of req) raw += chunk
      const body = JSON.parse(raw)
      received.push({ path: req.url, method: req.method, authorization: req.headers.authorization, body })
      // Exercise multiple delivery polls before the worker replies.
      if (body.model === 'ui-local-worker') await delay(2200)
      const content = JSON.stringify(replies.get(body.model))
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(
        JSON.stringify({
          usage: { prompt_tokens: 137, completion_tokens: 41, account: 'DO_NOT_STORE' },
          choices: [{ finish_reason: 'stop', message: { content } }],
        }),
      )
    } catch {
      res.writeHead(400).end()
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return server
}

function controls(page) {
  const modal = page.locator('dialog[open]')
  const inspector = page.locator('.ins-modal')
  const button = (name, where = page) => where.getByRole('button', { name, exact: true })
  const click = (name, where) => button(name, where).click()
  const text = (name) => modal.getByRole('textbox', { name, exact: true })
  const escape = () => page.keyboard.press('Escape')
  const progress = modal.locator('.sim-progress')
  const entries = modal.locator('.sim-entries button')
  async function check(state, count) {
    await progress.getByText(state, { exact: true }).waitFor({ timeout: 15000 })
    await progress.getByText(count + (count === 1 ? ' call' : ' calls'), { exact: true }).waitFor()
  }
  async function load(directory, name) {
    const target = folder(directory, name)
    await mkdir(target)
    await click('Import project')
    await text('Project or workspace JSON').fill(path.join(directory, 'provider.json'))
    await click('Preview import', modal)
    await text('Destination folder').fill(target)
    await click('Import project', modal)
    await modal.waitFor({ state: 'hidden' })
    await button('Review batch · 1').waitFor()
  }
  async function choose(label, provider, model, port) {
    const picker = modelPicker(page)
    await picker.open(label)
    await picker.click({ local: 'Local model', codex: 'Codex CLI', claude: 'Claude Code' }[provider])
    await picker.click('Enter model ID')
    await picker.field('Model ID').fill(model)
    if (provider === 'local') {
      await picker.field('Server port').fill('0')
      await picker.panel
        .getByRole('alert')
        .filter({ hasText: /loopback port/i })
        .waitFor()
      await picker.field('Server port').fill(String(port))
    }
    await picker.click('Use model')
    await picker.close()
    assert.ok((await picker.current(label)).includes(model))
  }
  async function save() {
    await modal.getByRole('button', { name: /^(Save preview|Refresh saved preview)$/ }).click()
    await modal.getByText(/Preview saved/).waitFor()
  }
  return { modal, inspector, button, click, text, escape, check, entries, load, choose, save }
}

async function calls(bin) {
  try {
    return (await readFile(path.join(bin, 'calls.log'), 'utf8')).split(/\r?\n/).filter(Boolean)
  } catch (reason) {
    if (reason.code === 'ENOENT') return []
    throw reason
  }
}

const expectedCalls = []

export async function testProviders(page, directory, bin) {
  const { modal, inspector, button, click, text, escape, check, entries, load, choose, save } = controls(page)
  await writeFile(path.join(directory, 'provider.json'), JSON.stringify(project()))
  expectedCalls.push(...(await calls(bin)))
  const replies = new Map()
  const received = []
  const server = await localServer(replies, received)
  const port = server.address().port
  try {
    for (const provider of providers) {
      const local = provider === 'local'
      const model = (role) => 'ui-' + provider + '-' + role
      const worker = (local ? 'local:' + port : provider) + ':' + model('worker')
      const approved = []
      for (const [role, reply] of [
        [
          'editor',
          {
            title: null,
            summary: revised,
            objective: null,
            guidance: null,
            reviewNote: null,
            addressedCommentIds: ['instruction'],
            tasks: [],
          },
        ],
        ['planner', { assignments: [{ itemId: 'root', taskId: 'compare', depth, worker }] }],
        ['worker', { summary: result }],
      ]) {
        if (local) replies.set(model(role), reply)
        else await writeFile(path.join(bin, model(role) + '.json'), JSON.stringify(reply))
      }

      await load(directory, provider)
      await page.locator('.tree-root .node-main').click()
      await click('Rework', inspector)
      await choose('Rework', provider, model('editor'), port)
      await save()
      const request = await text('Rework instructions').inputValue()
      assert.ok(request.includes(instruction) && request.includes(question))
      approved.push(request)
      assert.deepEqual(await calls(bin), expectedCalls)
      assert.equal(received.length, 0)
      await click('Run rework')
      await modal.waitFor({ state: 'hidden' })
      await click('Run history', inspector)
      await check('Completed', 1)
      assert.equal(await text('Recorded request').inputValue(), request)
      await escape()
      await inspector.getByText(revised, { exact: true }).waitFor()
      await click('Close node', inspector)
      if (!local) expectedCalls.push(model('editor'))

      await click('Review batch · 1')
      await modal.locator('.sim-options > summary').click()
      await choose('Orchestrator', provider, model('planner'), port)
      for (const name of ['Sim Analyst', 'Sim Reviewer'])
        await modal.getByRole('checkbox', { name, exact: true }).uncheck()
      await click('Add worker')
      await choose('Worker 1', provider, model('worker'), port)
      await modal.locator('.sim-options > summary').click()
      await save()
      const disclosure = await modal.locator('.provider-destinations').innerText()
      assert.ok(disclosure.includes(model('planner')) && disclosure.includes(model('worker')))
      assert.ok(disclosure.includes(local ? '127.0.0.1:' + port : 'consume credits'))
      const plan = await text('Orchestrator brief').inputValue()
      assert.ok(plan.includes(task) && plan.includes(worker) && !plan.includes(revised))
      await click('Review ' + task)
      const context = await text('Worker context').inputValue()
      assert.ok(context.includes(revised) && context.includes(task) && !context.includes(instruction))
      approved.push(plan, context)
      for (const prompt of approved) assert.ok(!prompt.includes(privateText))
      assert.deepEqual(await calls(bin), expectedCalls)
      assert.equal(received.length, local ? 1 : 0)
      if (local) await page.screenshot({ path: '.ui-test/desktop-providers.png' })
      await click('Start batch')
      await click('Approve assignments')
      await check('Completed', 2)
      assert.equal(await text('Recorded request').inputValue(), plan)
      await entries.filter({ hasText: task }).click()
      assert.equal(await text('Recorded request').inputValue(), context)
      assert.equal(await modal.locator('.sim-result').innerText(), result)
      await escape()
      await button('Review batch · 0').waitFor()

      const models = ['editor', 'planner', 'worker'].map(model)
      if (local) {
        const saved = await page.evaluate(async () => {
          const invoke = window.__TAURI_INTERNALS__.invoke
          const projects = await invoke('list_projects')
          return Promise.all(projects.map(({ id }) => invoke('run_history', { id })))
        })
        assert.ok(
          saved.flat().some((r) => r.attempts.some((a) => a.usage?.input === 137 && a.usage.output === 41)),
        )
        assert.ok(!JSON.stringify(saved).includes('DO_NOT_STORE'))
        assert.deepEqual(
          received.map((r) => r.body.model),
          models,
        )
        for (const [index, call] of received.entries()) {
          assert.equal(call.path, '/v1/chat/completions')
          assert.equal(call.method, 'POST')
          assert.equal(call.authorization, undefined)
          assert.equal(call.body.response_format.json_schema.strict, true)
          assert.deepEqual(call.body.messages, [{ role: 'user', content: approved[index] }])
        }
      } else {
        expectedCalls.push(model('planner'), model('worker'))
        for (const [index, name] of models.entries()) {
          assert.equal(await readFile(path.join(bin, name + '.txt'), 'utf8'), approved[index])
        }
      }
      assert.deepEqual(await calls(bin), expectedCalls)
    }
  } finally {
    server.closeAllConnections()
    server.close()
  }
  console.log(
    'Verified exact rework, planner and worker input and results for both CLI doubles and loopback.',
  )

  await load(directory, 'failures')
  for (const [provider, model, message] of [
    ['claude', 'auth', /sign in/i],
    ['codex', 'quota', /quota/i],
    ['codex', 'malformed', /structured/i],
    ['codex', 'ui-slow', null],
  ]) {
    await click('Review batch · 1')
    await modal.locator('.sim-options > summary').click()
    await choose('Orchestrator', provider, model)
    await save()
    await click('Start batch')
    expectedCalls.push(model)
    if (message) {
      await check('Failed', 1)
      assert.match(await modal.locator('.sim-note').innerText(), message)
      assert.ok(!(await modal.innerText()).includes('private diagnostic'))
    } else {
      await check('Working', 1)
      const deadline = Date.now() + 5000
      while (Date.now() < deadline && !(await calls(bin)).includes(model)) await delay(50)
      assert.deepEqual(await calls(bin), expectedCalls)
      await click('Stop run')
      await check('Stopped', 1)
      await entries.first().getByText('Interrupted').waitFor()
    }
    await entries.last().getByText('Not started').waitFor()
    await escape()
    assert.deepEqual(await calls(bin), expectedCalls)
  }
  console.log(
    'Verified sign-in, quota, malformed output and cancellation without unintended worker launches.',
  )

  const title = 'Brief for the CLI fixture'
  const model = 'ui-outline'
  const root = {
    id: 'root',
    parentId: null,
    title,
    purpose: question,
    hypothesis: '',
    question: '',
    sourceIds: [],
    tasks: [],
  }
  await writeFile(path.join(bin, model + '.json'), JSON.stringify({ sections: [root] }))
  await click('New project')
  await click('Assisted', modal)
  await text('Project name').fill(title)
  await text('Research question').fill(question)
  await choose('Draft', 'codex', model)
  await click('Preview request')
  const request = await text('Initialization request').inputValue()
  assert.ok(request.includes(question) && !request.includes(privateText))
  assert.deepEqual(await calls(bin), expectedCalls)
  await click('Generate draft')
  await modal.locator('.draft-editor').waitFor()
  expectedCalls.push(model)
  assert.equal(await readFile(path.join(bin, model + '.txt'), 'utf8'), request)
  await click('Discard draft')
  assert.equal(await text('Research question').inputValue(), question)
  await escape()
  await click('Discard all')
  await modal.waitFor({ state: 'hidden' })
  assert.deepEqual(await calls(bin), expectedCalls)
  assert.equal(await page.locator('.project-list .project').filter({ hasText: title }).count(), 0)
  console.log('Verified a single CLI initialization request matching the preview and discarded its draft.')
}

export async function checkProvidersReopened(page, directory, bin) {
  const { modal, button, click, check, entries, escape } = controls(page)
  for (const name of [...providers, 'failures']) {
    const failed = name === 'failures'
    const project = page.locator('.project-list .project').filter({ hasText: folder(directory, name) })
    await project.click()
    await project.and(page.locator('.is-active')).waitFor()
    await button('Review batch · ' + (failed ? 1 : 0)).waitFor()
    await click('Run history')
    await check(failed ? 'Stopped' : 'Completed', failed ? 1 : 2)
    const chooser = modal.getByRole('combobox', { name: 'Run', exact: true })
    assert.equal(await chooser.locator('option').count(), failed ? 4 : 2)
    if (!failed) {
      await entries
        .first()
        .getByText(new RegExp('ui-' + name + '-planner'))
        .waitFor()
      await entries.last().click()
      assert.equal(await modal.locator('.sim-result').innerText(), result)
      await chooser.selectOption({ index: 1 })
      await check('Completed', 1)
      await modal.locator('summary').filter({ hasText: 'Provider reply' }).click()
      assert.ok((await modal.locator('pre').innerText()).includes(revised))
    }
    await escape()
  }
  assert.deepEqual(await calls(bin), expectedCalls)
  console.log('Verified saved provider results and cancellation after restart without replay.')
}
