import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import childProcess from 'node:child_process'
import fs from 'node:fs/promises'
import { PassThrough } from 'node:stream'
import { test } from 'node:test'
import { availableProviders, runJob } from './agents.mjs'

const codex = { provider: 'codex', model: '' }
const claude = { provider: 'claude', model: 'sonnet' }
const item = (id) => ({
  id,
  title: 'Topic ' + id,
  context: 'private context ' + id,
  tasks: [
    { id: 'check', title: 'Check the claim', details: 'Verify the arithmetic.', depth: 'Detailed analysis' },
  ],
  comments: [{ id: 'c', anchor: 'summary', quote: 'always', body: 'State the observed range.' }],
})
const batch = () => ({
  type: 'batch',
  model: codex,
  workers: [claude, codex],
  instructions: 'Prefer the first worker.',
  maxCalls: 3,
  items: [item('alpha'), item('beta')],
})
const rework = () => ({ type: 'rework', model: codex, maxCalls: 1, items: [item('alpha')] })
const plan = {
  assignments: [
    { itemId: 'beta', taskId: 'check', worker: 1 },
    { itemId: 'alpha', taskId: 'check', worker: 0 },
  ],
}

// No real executable, temporary file, credential or API is used in this suite.
function mockCLI(t, ...replies) {
  const calls = []
  t.mock.method(fs, 'stat', async () => ({ isFile: () => true }))
  t.mock.method(fs, 'access', async () => {})
  t.mock.method(fs, 'mkdtemp', async (prefix) => prefix + 'mock-' + calls.length)
  t.mock.method(fs, 'writeFile', async () => {})
  t.mock.method(fs, 'rm', async () => {})
  t.mock.method(childProcess, 'spawnSync', () => ({}))
  t.mock.method(process, 'kill', () => true)
  t.mock.method(childProcess, 'spawn', (file, args, options) => {
    const child = Object.assign(new EventEmitter(), {
      pid: 123,
      exitCode: null,
      stdin: new PassThrough(),
      stdout: new PassThrough(),
      stderr: new PassThrough(),
      kill: () => queueMicrotask(() => child.emit('close', null)),
    })
    let prompt = ''
    child.stdin.setEncoding('utf8').on('data', (chunk) => {
      prompt += chunk
    })
    child.stdin.once('end', () => {
      const input = JSON.parse(prompt.split('\n').at(-1))
      calls.push({ file, args, options, prompt, input })
      const reply = replies.shift()
      if (typeof reply === 'function') return reply(child)
      const output = /claude(?:\.exe)?$/.test(file) ? { structured_output: reply } : reply
      child.stdout.write(JSON.stringify(output))
      child.emit('close', 0)
    })
    return child
  })
  return calls
}

test('discovery identifies installed providers without launching either CLI', async (t) => {
  const calls = mockCLI(t)
  assert.deepEqual(
    (await availableProviders()).map((p) => [p.id, p.available]),
    [
      ['codex', true],
      ['claude', true],
    ],
  )
  assert.equal(calls.length, 0)
})

test('a missing optional CLI cannot prevent work using the installed CLI', async (t) => {
  const calls = mockCLI(t, { summary: '', addressedCommentIds: [] })
  fs.stat.mock.mockImplementation(async (file) => ({ isFile: () => /codex(?:\.exe)?$/.test(file) }))
  assert.deepEqual(
    (await availableProviders()).map((p) => p.available),
    [true, false],
  )
  await assert.rejects(runJob(batch()), /Claude Code is not installed/)
  assert.equal(calls.length, 0)
  const response = await runJob(rework())
  assert.equal(response.results[0].summary, '')
  assert.equal(calls.length, 1)
})

test('rework of an empty node can change guidance only, leaving the summary and task list empty', async (t) => {
  const request = rework()
  request.items[0].context = ''
  request.items[0].tasks = []
  mockCLI(t, {
    title: null,
    objective: null,
    summary: '',
    guidance: 'Use natural units.',
    tasks: [],
    addressedCommentIds: ['c'],
    reviewNote: null,
  })
  const result = await runJob(request)
  assert.deepEqual(result.results[0], {
    itemId: 'alpha',
    model: 'Codex · default',
    summary: '',
    guidance: 'Use natural units.',
    tasks: [],
    addressedCommentIds: ['c'],
    reviewNote: null,
  })
})

test('rework returns a scoped change only and sends the quoted text via stdin', async (t) => {
  const request = rework()
  request.items[0].comments[0].body = 'Correct "this" & keep $L_1 clear.'
  const calls = mockCLI(t, {
    title: null,
    objective: null,
    guidance: 'Keep scope explicit.',
    summary: 'For the observed range.',
    addressedCommentIds: ['c'],
    reviewNote: null,
    status: 'Complete',
    tasks: [{ id: 'check', title: 'Check the interval', details: '', done: true }],
  })
  const response = await runJob(request)
  assert.deepEqual(response, {
    calls: 1,
    results: [
      {
        itemId: 'alpha',
        model: 'Codex · default',
        summary: 'For the observed range.',
        guidance: 'Keep scope explicit.',
        addressedCommentIds: ['c'],
        reviewNote: null,
        tasks: [{ id: 'check', title: 'Check the interval', details: '' }],
      },
    ],
  })
  const [call] = calls
  assert.equal(call.input.item.comments[0].body, request.items[0].comments[0].body)
  assert.equal(call.options.shell, false)
  assert.ok(call.options.windowsHide)
  assert.notEqual(call.options.cwd, process.cwd())
  for (const arg of [
    'read-only',
    '--ignore-user-config',
    'shell_tool',
    'web_search="disabled"',
    'mcp_servers={}',
    '--ephemeral',
    '--output-schema',
  ]) {
    assert.ok(call.args.includes(arg))
  }
  assert.ok(!call.args.includes('--model'))
  assert.ok(!call.args.join('').includes('$L_1'))
  assert.equal(fs.rm.mock.callCount(), 1)
})

test('a partial rework reports only the addressed instructions and explains remaining work', async (t) => {
  const request = rework()
  request.model = claude
  request.items[0].comments.push({
    id: 'more',
    anchor: 'General',
    quote: '',
    body: 'Calculate the error bars.',
  })
  const reviewNote = 'The error bars need the individual measurements.'
  const calls = mockCLI(t, { summary: 'Observed from 5 to 10.', addressedCommentIds: ['c'], reviewNote })
  const { results } = await runJob(request)
  assert.deepEqual(results[0].addressedCommentIds, ['c'])
  assert.equal(results[0].reviewNote, reviewNote)
  const { args } = calls[0]
  const schema = JSON.parse(args[args.indexOf('--json-schema') + 1])
  assert.deepEqual(schema.properties.addressedCommentIds, { type: 'array', items: { type: 'string' } })
  assert.deepEqual(schema.properties.reviewNote.type, ['string', 'null'])
})

test('rework rejects invented, duplicate or missing comment IDs and malformed notes', async (t) => {
  const invalid = [
    { addressedCommentIds: ['c', 'missing'] },
    { addressedCommentIds: ['c', 'c'] },
    { addressedCommentIds: [1] },
    { addressedCommentIds: 'c' },
    {},
    { addressedCommentIds: [], reviewNote: { message: 'Needs review' } },
  ]
  mockCLI(t, ...invalid.map((fields) => ({ summary: 'Invalid revision', ...fields })))
  for (const _ of invalid) {
    const response = await runJob(rework())
    assert.match(response.error, /comment ID|review note/)
    assert.deepEqual(response.results, [])
  }
})

test('researcher-controlled fields remain open even if the agent reports completion', async (t) => {
  const request = rework()
  const anchors = [
    'Status',
    'Task · Check the claim · Depth',
    'Link · Paper',
    'Citation · line 2',
    'Year',
    'Source',
  ]
  const comments = request.items[0].comments
  comments.push(...anchors.map((anchor) => ({ id: anchor, anchor, quote: '', body: 'Change this.' })))
  mockCLI(t, {
    summary: 'The observed range is 5 to 10.',
    addressedCommentIds: comments.map((c) => c.id),
    reviewNote: null,
    status: 'Complete',
    links: [],
    year: '2021',
  })
  const {
    results: [result],
  } = await runJob(request)
  assert.deepEqual(result.addressedCommentIds, ['c'])
  assert.match(result.reviewNote, /only the researcher/)
  assert.equal(result.summary, 'The observed range is 5 to 10.')
  for (const key of ['status', 'links', 'year']) assert.ok(!(key in result))
})

test('batch uses one orchestrator, ordered scoped assignments, per-task depth and only allowed workers', async (t) => {
  const calls = mockCLI(t, plan, { summary: 'Beta outcome' }, { summary: 'Alpha outcome' })
  const messages = []
  const result = await runJob(batch(), { progress: (text) => messages.push(text) })
  assert.equal(result.calls, 3)
  assert.deepEqual(
    result.results.map((r) => [r.itemId, r.model, r.summary]),
    [
      ['beta', 'Codex · default', 'Beta outcome'],
      ['alpha', 'Claude Code · sonnet', 'Alpha outcome'],
    ],
  )
  assert.equal(messages.length, 3)
  assert.ok(!calls[0].prompt.includes('private context'))
  assert.equal(calls[0].input.instructions, 'Prefer the first worker.')
  assert.deepEqual(calls[0].input.workers, [claude, codex])
  assert.equal(calls[1].input.context, 'private context beta')
  assert.equal(calls[2].input.context, 'private context alpha')
  assert.ok(!calls[1].prompt.includes('private context alpha'))
  assert.ok(!calls[2].prompt.includes('private context beta'))
  assert.equal(calls[1].input.task.depth, 'Detailed analysis')
  assert.ok(calls.every((call) => !call.prompt.includes('State the observed range.')))
  assert.equal(new Set(calls.map((c) => c.options.cwd)).size, 3)
  const { args } = calls[2]
  assert.equal(args[args.indexOf('--tools') + 1], '')
  for (const arg of [
    '--safe-mode',
    '--restricted',
    '--strict-mcp-config',
    '--disable-slash-commands',
    '--no-session-persistence',
    'sonnet',
  ]) {
    assert.ok(args.includes(arg))
  }
})

test('invalid input, selection, model override or insufficient budget prevents any launch', async (t) => {
  const calls = mockCLI(t)
  const request = batch()
  request.items[0].tasks[0].depth = 'Run forever'
  await assert.rejects(runJob(request), /depth/)
  await assert.rejects(runJob({ ...batch(), maxCalls: 2 }), /orchestrator/)
  await assert.rejects(runJob({ ...batch(), maxCalls: 0 }), /limit/)
  await assert.rejects(runJob({ ...batch(), maxCalls: 51 }), /limit/)
  await assert.rejects(runJob({ ...batch(), workers: [] }), /worker/)
  await assert.rejects(runJob({ ...batch(), model: { ...codex, model: '--cloud' } }), /model name/)
  await assert.rejects(runJob({ ...rework(), items: [item('alpha'), item('beta')] }), /one item/)
  await assert.rejects(runJob({ ...rework(), items: [{ ...item('alpha'), comments: [] }] }), /instructions/)
  const wrongKind = rework()
  wrongKind.items[0].comments[0].kind = 'information'
  await assert.rejects(runJob(wrongKind), /unresolved instructions/)
  wrongKind.items[0].comments[0].kind = 'instruction'
  wrongKind.items[0].comments[0].resolved = true
  await assert.rejects(runJob(wrongKind), /unresolved instructions/)
  await assert.rejects(runJob(batch(), { signal: AbortSignal.abort() }), /canceled/)
  assert.equal(calls.length, 0)
})

test('rejects unknown task changes and invalid schedules before any extra work', async (t) => {
  const [first, second] = plan.assignments
  const calls = mockCLI(
    t,
    { summary: 'Invalid', addressedCommentIds: [], tasks: [{ id: 'missing' }] },
    { assignments: [first, first] },
    { assignments: [first, { ...second, worker: 7 }] },
    { assignments: [first, { ...second, taskId: 'other' }] },
    { assignments: [first] },
  )
  for (const request of [rework(), batch(), batch(), batch(), batch()]) {
    const response = await runJob(request)
    assert.equal(response.calls, 1)
    assert.ok(response.error)
    assert.deepEqual(response.results, [])
  }
  assert.equal(calls.length, 5)
})

test('provider failures keep valid earlier results and redact the diagnostic', async (t) => {
  mockCLI(t, plan, { summary: 'Useful finding' }, (child) => {
    child.stderr.write('Quota exceeded. Private data in stderr.')
    child.emit('close', 1)
  })
  const result = await runJob(batch())
  assert.equal(result.calls, 3)
  assert.equal(result.results.length, 1)
  assert.equal(result.results[0].summary, 'Useful finding')
  assert.match(result.error, /limit/)
  assert.doesNotMatch(result.error, /Private data/)
})

test('cancellation stops a pending worker and prevents subsequent launches', async (t) => {
  const controller = new AbortController()
  const calls = mockCLI(t, plan, () => controller.abort())
  const result = await runJob(batch(), { signal: controller.signal })
  assert.match(result.error, /canceled/)
  assert.equal(calls.length, 2)
  assert.equal(fs.rm.mock.callCount(), 2)
})

test('timeout stops an unresponsive provider and invalid output cannot become a result', async (t) => {
  const actualTimer = globalThis.setTimeout
  t.mock.method(globalThis, 'setTimeout', (fn, delay) => actualTimer(fn, delay === 600_000 ? 10 : delay))
  mockCLI(
    t,
    () => {},
    (child) => {
      child.stdout.write('plain text')
      child.emit('close', 0)
    },
  )
  assert.match((await runJob(rework())).error, /timed out/)
  assert.match((await runJob(rework())).error, /structured response/)
})
