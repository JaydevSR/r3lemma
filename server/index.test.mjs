import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createApp } from './index.mjs'

const models = [{ id: 'codex', name: 'Test provider', available: true }]
const model = { provider: 'codex', model: '' }
const task = { id: 'compare', title: 'Compare sizes', details: '', depth: 'Quick assessment' }
const second = { ...task, id: 'verify', title: 'Verify the time step' }
const comment = {
  id: 'note',
  kind: 'instruction',
  resolved: false,
  anchor: 'summary',
  quote: '',
  body: 'State the uncertainty.',
}
const item = {
  id: 'section',
  title: 'Finite size effects',
  updated: '2026-09-10T00:00:00Z',
  comments: [comment],
  tasks: [task, second].map((t) => ({ ...t, selected: true, done: false })),
}
const project = { id: 'study', items: [item], links: [] }
const initial = { rev: 0, projects: [project] }
const batch = {
  rev: 1,
  projectId: project.id,
  request: {
    type: 'batch',
    model,
    workers: [model],
    maxCalls: 3,
    instructions: '',
    items: [{ id: item.id, title: item.title, tasks: [task, second], comments: [], context: 'Measurements' }],
  },
}
const rework = structuredClone(batch)
Object.assign(rework.request, { type: 'rework', workers: [], maxCalls: 1 })
rework.request.items[0].comments = [comment]
const firstResult = {
  itemId: item.id,
  taskId: task.id,
  summary: 'The variables changed together.',
  model: 'Test provider',
}

// Each test owns a real loopback socket and separate project storage. Both provider
// entry points are replaced even for tests that should never reach them.
async function workspace(
  t,
  execute = () => {
    throw Error('Unexpected agent call')
  },
) {
  const directory = await mkdtemp(join(tmpdir(), 'research-api-test-'))
  let server, port
  const providers = t.mock.fn(async () => models)
  const run = t.mock.fn(execute)
  async function close() {
    if (!server?.listening) return
    const closed = once(server, 'close')
    server.close()
    await closed
  }
  async function restart() {
    await close()
    server = createApp({ directory, providers, execute: run })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    port = server.address().port
  }
  t.after(async () => {
    await close()
    await rm(directory, { recursive: true, force: true, maxRetries: 3 })
  })
  await restart()
  async function api(route, data, status = 200, extra = {}) {
    const [method, path] = route.split(' ')
    const headers = {
      origin: 'http://127.0.0.1:' + port,
      'x-research-workspace': '1',
      'content-type': 'application/json',
      'sec-fetch-site': 'same-origin',
      ...extra,
    }
    const req = request({ host: '127.0.0.1', port, agent: false, method, path: '/api/' + path, headers })
    if (headers['x-research-workspace'] === null) req.removeHeader('x-research-workspace')
    req.end(JSON.stringify(data))
    const [response] = await once(req, 'response')
    let body = ''
    for await (const chunk of response.setEncoding('utf8')) body += chunk
    assert.equal(response.statusCode, status, route + ' returned ' + response.statusCode + ' ' + body)
    assert.equal(response.headers['cache-control'], 'no-store')
    const json = JSON.parse(body)
    if (status >= 400) assert.ok(json.error)
    return json
  }
  return { api, restart, directory, providers, run }
}

test('only same-origin loopback requests with the workspace header can reach the API', async (t) => {
  const { api, providers, run } = await workspace(t)
  for (const headers of [
    { origin: 'https://other.invalid' },
    { origin: 'null' },
    { 'sec-fetch-site': 'cross-site' },
    { host: 'other.invalid', origin: 'http://other.invalid' },
    { 'x-research-workspace': null },
    { 'x-research-workspace': '0' },
  ]) {
    await api('GET models', undefined, 403, headers)
    await api('PUT projects', initial, 403, headers)
  }
  assert.equal(providers.mock.callCount(), 0)
  assert.deepEqual(await api('GET models'), models)
  assert.equal(providers.mock.callCount(), 1)
  assert.deepEqual(await api('GET projects'), { rev: 0, projects: [] })
  assert.equal(await api('GET job'), null)
  assert.equal(run.mock.callCount(), 0)
})

test('saving preserves the previous revision, rejects stale writes and launches, and survives restart', async (t) => {
  const { api, restart, directory, run } = await workspace(t)
  assert.deepEqual(await api('PUT projects', initial), { rev: 1 })
  await api('PUT projects', { rev: 1, projects: [] }, 400)
  const projects = [{ ...project, title: 'Updated study' }]
  assert.deepEqual(await api('PUT projects', { rev: 1, projects }), { rev: 2 })
  await api('PUT projects', { ...initial, rev: 1 }, 409)
  await api('POST job', batch, 409)
  assert.equal(run.mock.callCount(), 0)
  await restart()
  assert.deepEqual(await api('GET projects'), { rev: 2, projects })
  assert.deepEqual(JSON.parse(await readFile(join(directory, 'projects.json.backup'), 'utf8')), {
    ...initial,
    rev: 1,
  })
})

test('unknown items, unmarked or finished tasks and resolved instructions cannot start work', async (t) => {
  const { api, run } = await workspace(t)
  const changed = structuredClone(initial)
  const section = changed.projects[0].items[0]
  section.tasks[0].selected = false
  section.tasks[1].done = true
  section.comments[0].resolved = true
  await api('PUT projects', changed)
  for (const selected of [task, second]) {
    const launch = structuredClone(batch)
    launch.request.items[0].tasks = [selected]
    await api('POST job', launch, 400)
  }
  const unknown = structuredClone(batch)
  unknown.request.items[0].id = 'missing'
  await api('POST job', unknown, 400)
  await api('POST job', rework, 400)
  assert.equal(run.mock.callCount(), 0)
  assert.equal(await api('GET job'), null)
})

test('rework saves its result and source version separately from the project', async (t) => {
  const result = { itemId: item.id, model: 'Test provider', summary: 'Precision is unknown.' }
  const { api, run, restart } = await workspace(t, async (_, { progress }) => {
    progress('Revising the summary')
    return { results: [result], calls: 1 }
  })
  await api('PUT projects', initial)
  const start = await api('POST job', rework, 202)
  assert.equal(start.state, 'working')
  assert.deepEqual(run.mock.calls[0].arguments[0], rework.request)
  const finished = await api('GET job')
  assert.deepEqual(finished, {
    ...start,
    state: 'done',
    versions: { [item.id]: item.updated },
    logs: ['Revising the summary'],
    results: [result],
    calls: 1,
  })
  await restart()
  assert.deepEqual(await api('GET job'), finished)
  assert.deepEqual(await api('GET projects'), { ...initial, rev: 1 })
  assert.equal(run.mock.callCount(), 1)
})

test('a running batch blocks overlap, exposes progress and only cancels for its own ID', async (t) => {
  const { api, run, restart } = await workspace(t, (_, { signal, progress }) => {
    progress('Second task started')
    return new Promise((resolve) =>
      signal.addEventListener(
        'abort',
        () => {
          resolve({ results: [firstResult], calls: 3, error: 'Job canceled.' })
        },
        { once: true },
      ),
    )
  })
  await api('PUT projects', initial)
  const { id } = await api('POST job', batch, 202)
  await api('POST job', rework, 409)
  await api('POST cancel', { id: 'wrong' })
  const active = await api('GET job')
  assert.equal(active.state, 'working')
  assert.deepEqual(active.logs, ['Second task started'])
  await api('POST cancel', { id })
  const cancelled = await api('GET job')
  assert.equal(cancelled.state, 'cancelled')
  assert.deepEqual(cancelled.results, [firstResult])
  assert.equal(cancelled.calls, 3)
  assert.equal(run.mock.callCount(), 1)
  await restart()
  assert.deepEqual(await api('GET job'), cancelled)
})

test('a failed batch retains completed work, then permits a new run that fails before launching a model', async (t) => {
  const { api, restart } = await workspace(t, async (request) => {
    if (request.type === 'rework') throw Error('Provider unavailable')
    return { results: [firstResult], calls: 3, error: 'Worker timed out' }
  })
  await api('PUT projects', initial)
  const start = await api('POST job', batch, 202)
  const partial = await api('GET job')
  assert.deepEqual(partial, {
    ...start,
    state: 'failed',
    results: [firstResult],
    calls: 3,
    error: 'Worker timed out',
  })
  await restart()
  assert.deepEqual(await api('GET job'), partial)
  const retry = await api('POST job', rework, 202)
  assert.notEqual(retry.id, start.id)
  assert.deepEqual(await api('GET job'), {
    ...retry,
    state: 'failed',
    results: [],
    calls: 0,
    error: 'Provider unavailable',
  })
})

test('interrupted work is marked failed on startup and never replayed', async (t) => {
  const { api, directory, restart, run } = await workspace(t)
  await api('PUT projects', initial)
  const interrupted = {
    id: 'pending',
    state: 'working',
    projectId: project.id,
    calls: 0,
    logs: [],
    results: [],
  }
  await writeFile(join(directory, 'last-run.json'), JSON.stringify(interrupted))
  await restart()
  const recovered = await api('GET job')
  assert.equal(recovered.id, interrupted.id)
  assert.equal(recovered.state, 'failed')
  assert.match(recovered.error, /server stopped/i)
  assert.equal(run.mock.callCount(), 0)
  assert.deepEqual(JSON.parse(await readFile(join(directory, 'last-run.json'), 'utf8')), recovered)
})
