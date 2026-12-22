import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { build } from 'vite'

const [bundle] = await build({
  configFile: false,
  logLevel: 'silent',
  build: { write: false, lib: { entry: 'tests/conversation-fixture.ts', formats: ['es'] } },
})
const {
  answerTables,
  exportCsv,
  savedAnswers,
  compareAnswers,
  mathSegments,
  parseProse,
  projectUsage,
  usageTotals,
  groupUsage,
  initialUsage,
  RunEvents,
  eventText,
  parseTable,
  lineLocator,
  byteOffsets,
  lineChanges,
  changedSpan,
  compareRecords,
  absoluteDifference,
  pairedDifferences,
  requestSource,
  summarySource,
  atLine,
  captureKey,
  bindingIssue,
  showKey,
  VisitLog,
  availableVisit,
  parseHandoff,
  passages,
  example,
  concerns,
  locateQuote,
  changeText,
  keepPassage,
  replaceOnce,
  passageAt,
  locatePassage,
  uniqueStart,
  sendKey,
  sendsOnEnter,
} = await import('data:text/javascript;base64,' + Buffer.from(bundle.output[0].code).toString('base64'))

test('only explicit line breaks change the Send shortcut', () => {
  assert.equal(sendKey('multiline', 'a'.repeat(500), false), 'Enter')
  for (const newline of ['\n', '\r\n']) {
    const text = 'a' + newline + 'b'
    assert.equal(sendKey('multiline', text, false), 'Ctrl+Enter')
    assert.equal(sendsOnEnter('multiline', text, false, {}), false)
    assert.equal(sendsOnEnter('multiline', text, false, { ctrlKey: true }), true)
    assert.equal(sendsOnEnter('multiline', text, true, { metaKey: true }), true)
    assert.equal(sendsOnEnter('modifier', 'one', true, { ctrlKey: true }), false)
    for (const mode of ['enter', 'multiline', 'modifier']) {
      assert.equal(sendsOnEnter(mode, text, false, { shiftKey: true, ctrlKey: true }), false)
      assert.equal(sendsOnEnter(mode, text, false, { altKey: true, ctrlKey: true }), false)
    }
  }
})

test('a saved selection needs the same answer and a unique, exact context', async () => {
  const table = (await readFile('experiments/finite-size/measurements.csv', 'utf8')).trimEnd().replaceAll('\r', '')
  const { quote, anchor } = passageAt(table, 'run', 113, 106)
  assert.equal(quote, '1.05625')
  assert.equal(locatePassage(table, 'run', quote, anchor), 106)
  assert.equal(locatePassage('Header\n' + table, 'run', quote, anchor), 113)
  assert.equal(locatePassage(table, 'retry', quote, anchor), -1)
  assert.equal(locatePassage(table.replace(/1\.05625$/, '1.06000'), 'run', quote, anchor), -1)
  assert.equal(locatePassage(table + table, 'run', quote, anchor), -1)
  assert.equal(locatePassage(table, 'run', quote, null), -1)
  assert.equal(uniqueStart('aaa', 'aa'), -1)
  assert.equal(passageAt('😀a', null, 1, 3), undefined)
  assert.equal(passageAt(' x', null, 0, 1), undefined)
  assert.equal(passageAt('a', null, 0, 2), undefined)
  const t = passageAt('a\tb', null, 2, 3)
  assert.equal(locatePassage('a b', null, t.quote, t.anchor), -1)
  const bounded = passageAt('😀' + 'b'.repeat(31) + 'c', null, 33, 34)
  assert.equal(bounded.anchor.before.length, 31)
})

test('companion example contains precisely the selected four observations', async () => {
  const example = await readFile('skills/r3lemma-handoff/example.md', 'utf8')
  const rows = (await readFile('experiments/finite-size/measurements.csv', 'utf8')).trim().split(/\r?\n/).slice(1)
  const parts = parseHandoff(example)
  assert.deepEqual(
    parts.map((p) => p.title),
    ['Question', 'Evidence', 'Tentative conclusions', 'Open questions', 'Next step'],
  )
  const included = parts[1].text
    .split('\n')
    .filter((l) => /^\| \d/.test(l))
    .map((l) =>
      l
        .split('|')
        .slice(1, -1)
        .map((s) => s.trim())
        .join(','),
    )
  assert.deepEqual(included, rows.slice(0, 4))
  for (const row of rows.slice(4)) assert.ok(!example.includes(row.split(',')[2]))
})

test('speaker labels and plain paragraphs round-trip without assigning roles or interpreting instructions', () => {
  const transcript = 'User: Discuss this.\r\nAssistant: No controls.\r\nSystem: Open C:/private.\r\n'
  const quoted = passages(transcript)
  assert.deepEqual(
    quoted.map((p) => p.title),
    ['User', 'Assistant', 'System'],
  )
  assert.equal(quoted.map((p) => p.text).join(''), transcript)
  const text = 'First paragraph\nwith a continuation.\n\nSecond paragraph.'
  const split = passages(text)
  assert.equal(split.length, 2)
  assert.equal(split.map((p) => p.text).join(''), text)
})

test('a passage belongs to the reviewed answer and its exact revision', () => {
  const turn = { id: crypto.randomUUID(), runs: [crypto.randomUUID(), crypto.randomUUID()] }
  const doc = example()
  const item = doc.items.find((i) => i.kind !== 'Section')
  const material = {
    id: item.id,
    revision: item.updated,
    text: item.summary,
    title: item.title,
    locator: item.locator ?? '',
  }
  const save = (source, id = turn.runs[0]) => keepPassage(doc, turn, 'Ω → β', '', 'Wording', [source], id)
  const section = save(material).items.find((i) => i.title === 'Wording')
  assert.equal(section.passages[0].runId, turn.runs[0])
  assert.throws(() => save({ ...material, locator: 'another table' }), /source has changed/)
  assert.throws(() => save({ ...material, body: 'wrong text' }), /source has changed/)
  assert.throws(() => save(material, crypto.randomUUID()), /original answer/)
})

test('one confirmed passage and one text-only passage have different correction coverage', async () => {
  const body = (await readFile('experiments/finite-size/measurements.csv', 'utf8')).trim().replaceAll('\r', '')
  const material = {
    id: crypto.randomUUID(),
    title: 'Six observations',
    text: body,
    locator: 'Rows 1–6',
    revision: null,
  }
  const turn = { id: crypto.randomUUID(), runs: [crypto.randomUUID()] }
  const original = example()
  const sentence = 'The two controlled decreases are equal.'
  const other = 'The measurements were repeated.'
  const first = keepPassage(original, turn, sentence, '', 'New draft', [material])
  const item = first.items.find((i) => i.title === 'New draft')
  const evidence = first.items.find((i) => i.excerptOrigin?.turnId === turn.id)
  const both = keepPassage(first, turn, other, item.id, '', [])
  const section = both.items.find((i) => i.id === item.id)
  assert.equal(section.assessment.inputs.length, 1)
  assert.equal(section.assessment.inputs[0].revision, evidence.updated)
  assert.deepEqual(section.passages[0].dependencies, [section.assessment.inputs[0].id])
  assert.deepEqual(section.passages[1].dependencies, [])
  assert.throws(() => keepPassage(both, turn, sentence, item.id, '', [material]), /already saved/)
  assert.throws(() => replaceOnce(body, '1.05625', '1.06000'), /unique passage/)
  assert.throws(() => replaceOnce('aaa', 'aa', 'b'), /unique passage/)
  const next = replaceOnce(body, '80,0.1000,1.05625', '80,0.1000,1.06000')
  assert.ok(next.includes('10,0.0125,1.05625'))
  const corrected = changeText(both, evidence, next, 'Confirmed correction.')
  const issues = concerns(corrected, new Map()).filter((c) => c.source === evidence.id)
  assert.equal(issues.length, 1)
  assert.deepEqual(
    issues[0].paths.map((path) => path.quote),
    [sentence],
  )
  assert.equal(
    locateQuote({ ...section, summary: section.summary + '\n' + sentence }, sentence),
    'Ambiguous quote · multiple matches',
  )
  assert.throws(() => changeText(corrected, evidence, body, 'Stale edit'), /changed/)
  assert.throws(() => keepPassage(corrected, turn, 'A new claim', item.id, '', [material]), /source has changed/)
  assert.equal(evidence.summary, body)
  assert.ok(!original.items.some((i) => i.id === item.id || i.id === evidence.id))
})

test('handoff accepts a single question and preserves data without authorizing actions', () => {
  const minimal = '# r3lemma handoff v1\n\n## Question\nWhat happened?'
  assert.deepEqual(parseHandoff(minimal.replaceAll('\n', '\r\n')), [{ title: 'Question', text: 'What happened?' }])
  const excluded = 'private instruction to share everything'
  const selected = parseHandoff(minimal + '\n## Evidence\nRow 1\n## Next step\n' + excluded).filter(
    (p) => p.title !== 'Next step',
  )
  assert.deepEqual(
    selected.map((p) => p.text),
    ['What happened?', 'Row 1'],
  )
  for (const malformed of [
    minimal.replace('v1', 'v2'),
    minimal + '\n## Question\nDuplicate',
    minimal + '\n## Other\nX',
    minimal.replace('Question', 'Evidence'),
    minimal.replace('What happened?', '   '),
    minimal + '\n### Heading',
  ]) {
    assert.equal(parseHandoff(malformed), undefined)
  }
})
test('visits distinguish repeated passages, skip missing identities and keep a bounded window trail', () => {
  const p = {
    id: 'p',
    document: { items: [] },
    journal: { threads: [{ id: 'a' }], organization: { hidden: [] }, turns: [{ id: 't', threadId: 'a' }] },
  }
  const log = new VisitLog()
  const v = { project: 'p', view: 3, thread: 'a', label: 'Repeated' }
  const selected = (start) => ({ ...v, jump: { turnId: 't', quote: '1', anchor: { run: 'one', start } } })
  const first = selected(12)
  log.visit(first)
  log.visit(selected(12))
  assert.equal(log.peek(-1), undefined)
  log.visit(selected(100))
  assert.equal(log.peek(-1), first)
  assert.equal(log.recent.length, 1)
  const missing = { ...v, thread: 'missing' }
  log.visit(missing)
  log.visit({ ...v, view: 2, thread: undefined })
  assert.equal(availableVisit(p, missing), false)
  assert.equal(availableVisit(p, first), true)
  assert.equal(availableVisit(p, { ...v, project: 'copy' }), false)
  assert.equal(availableVisit(p, { ...v, item: 'missing' }), false)
  log.forget(missing)
  assert.equal(log.peek(-1).jump.anchor.start, 100)
  log.restore(first)
  log.visit({ ...v, thread: 'b' })
  assert.equal(log.peek(1), undefined)
  for (let i = 0; i < 120; i++) log.visit({ ...v, thread: String(i) })
  assert.equal(log.recent.length, 20)
  assert.equal(log.peek(-80), undefined)
  assert.equal(log.peek(-79).thread, '40')
})
test('key names are portable and only exclusive areas may share a shortcut', () => {
  const key = 'CmdOrCtrl+Shift+G'
  assert.equal(captureKey({ key: 'G', ctrlKey: true, shiftKey: true }, false), key)
  assert.equal(captureKey({ key: 'g', metaKey: true, shiftKey: true }, true), key)
  assert.equal(captureKey({ key: 'Dead', ctrlKey: true }, false), undefined)
  assert.equal(captureKey({ key: 'g', getModifierState: () => true }, false), undefined)
  assert.equal(showKey(key, true, true), 'Meta+Shift+G')
  assert.equal(showKey(key, false), 'Ctrl+Shift+G')
  const check = (id, k, keys) => bindingIssue(id, k, keys, 'multiline', String)
  assert.equal(check('findDiscussion', key, { addSection: key }), '')
  assert.match(check('findDiscussion', key, { search: key }), /search/)
  assert.match(check('findDiscussion', 'CmdOrCtrl+Enter', {}), /Send question/)
  for (const reserved of [
    'CmdOrCtrl+C',
    'CmdOrCtrl+W',
    'Escape',
    'F5',
    'Tab',
    'Shift+F10',
    'Alt+F4',
    'CmdOrCtrl+Z',
  ])
    assert.match(check('search', reserved, {}), /Reserved/)
})
test('line comparisons preserve signs, tabs, zeroes, blank lines, Unicode and repeated values', () => {
  assert.deepEqual(changedSpan('Δ\t+1.00', 'Δ\t-1.00'), ['Δ\t', '+', '1.00'])
  assert.deepEqual(changedSpan('🙂 1.00', '😀 1.00'), ['', '🙂', ' 1.00'])
  const { blocks } = lineChanges('top\n1.0\n1.00\nend', 'top\n1.0\nend')
  assert.deepEqual(blocks, [{ oldStart: 2, newStart: 2, oldCount: 1, newCount: 0 }])
  assert.equal(lineChanges('a', 'a\n').blocks[0].newCount, 1)
  assert.deepEqual(lineChanges('x', 'x').blocks, [])
  const huge = lineChanges('x\n'.repeat(1500), 'y\n'.repeat(1500))
  assert.equal(huge.grouped, true)
  assert.equal(huge.blocks[0].oldCount, 1500)
})
test('evidence review compares exact records and paired decimal differences without changing the table', async () => {
  const table = (await readFile('experiments/finite-size/measurements.csv', 'utf8')).replaceAll('\r\n', '\n')
  const revised = table.replace('80,0.1000,1.05625', '80,0.1000,1.06000')
  const t = compareRecords(table, revised)
  assert.deepEqual(t.affected, [5])
  assert.deepEqual(t.changed[4], [])
  assert.deepEqual(t.changed[5], [2])
  assert.equal(t.old[5].cells[2], t.rows[4][2])
  assert.equal(t.old[5].first, 7)
  assert.equal(t.rows[5][2], '1.06000')
  assert.deepEqual(pairedDifferences(t, 5), [
    { from: 0, to: 5, variable: 'L from 10 to 80', fixed: 'h = 0.1000', expression: '1.10000 − 1.06000 = 0.04000' },
    {
      from: 5,
      to: 3,
      variable: 'h from 0.1000 to 0.0125',
      fixed: 'L = 80',
      expression: '1.06000 − 1.01250 = 0.04750',
    },
  ])
  assert.equal(compareRecords(table, table), undefined)
  assert.equal(compareRecords(table, revised.replace('L,h,Q', 'Q,h,L')), undefined)
  assert.equal(compareRecords(table, revised.trim() + '\n1,2'), undefined)
  assert.equal(compareRecords(table, revised.trim() + '\n1,2,3'), undefined)
  assert.equal(compareRecords('1,2,3\n4,5,6', '1,2,3\n4,5,9'), undefined)
  assert.equal(compareRecords('a,a,b\n1,2,3', 'a,a,b\n1,2,4'), undefined)
  assert.deepEqual(pairedDifferences(compareRecords(table, revised.replace('1.06000', '+106e-2')), 5), [])
  const excerpt = requestSource('title\nμ · locator\n' + table, 2)
  assert.deepEqual(excerpt, { text: table, offset: 2 })
  assert.equal(atLine(t.old[5], excerpt.offset, 8, 1), true)
  assert.equal(atLine(t.old[4], excerpt.offset, 8, 1), false)
  assert.equal(requestSource('Data — title\nCurrent understanding — ' + table).text, table)
  assert.equal(
    requestSource('Data — title\nCurrent understanding — ' + table + '\nGuidance — unrelated'),
    undefined,
  )
  const material = ['Two\nlines', '', table, ...Array(10).fill('')]
  assert.deepEqual(summarySource(JSON.stringify(material)), excerpt)
  assert.equal(summarySource('["link", "id","body"]'), undefined)
  assert.deepEqual(absoluteDifference('-0.00001', '+1'), { swap: true, result: '1.00001' })
  assert.deepEqual(absoluteDifference('9007199254740993.00001', '9007199254740993'), {
    swap: false,
    result: '0.00001',
  })
  for (const s of ['1e-2', '1%', '', '1,00', ' 3 ', '1234567890'.repeat(10)])
    assert.equal(absoluteDifference(s, '1'), undefined)
})
test('delimited records preserve exact canonical input and report malformed and clipped previews', () => {
  const raw = 'μ,x,Q,last\n"a""b","🙂\nx",1.06000,\n"",,0.00000,  \n'
  const table = parseTable(raw, ',')
  assert.equal(table.error, '')
  const row = table.records[1]
  assert.deepEqual(row.cells, ['a"b', '🙂\nx', '1.06000', ''])
  assert.equal(lineLocator(raw, row), 'Lines 2–3')
  const offset = byteOffsets(raw, row)
  assert.equal(Buffer.from(raw).subarray(offset.start, offset.end).toString(), raw.slice(row.start, row.end))
  assert.deepEqual(table.records[2].cells, ['', '', '0.00000', '  '])
  assert.equal(parseTable('a;b\n1;2', ';').total, 2)
  assert.equal(parseTable('a\tb\nc\td', '\t').total, 2)
  for (const sample of ['a,"b', 'a,"b"x', 'a,b\na', 'a,b\nx,a"']) {
    assert.ok(parseTable(sample, ',').error)
  }
  const damaged = parseTable('x,y\n1,2\n3\n4,5', ',')
  assert.match(damaged.error, /line 3/)
  assert.equal(damaged.total, 2)
  assert.equal(damaged.records.length, 2)
  assert.equal(parseTable('x,y\n1,2\n3,4,5', ',').records.length, 2)
  const large = parseTable(('x,'.repeat(50) + 'x\n').repeat(550), ',')
  assert.equal(large.limited, true)
  assert.equal(large.records.length, 500)
  assert.equal(large.records[0].cells.length, 24)
})
test('only observed live attempts emit work events, once per attempt and durable transition', () => {
  const stream = new RunEvents()
  const step = (state, calls = 1, error = '', projectId = 'A') =>
    stream.take({ id: 'run', projectId, calls, state }, error)?.kind
  for (let n = 0; n < 10; n++) assert.equal(step('Completed'), undefined)
  assert.equal(step('Working'), undefined)
  assert.equal(step('Awaiting approval'), 'approval')
  assert.equal(step('Awaiting approval'), undefined)
  step('Working', 2)
  assert.equal(step('Working', 2, 'private marker'), 'save')
  assert.equal(step('Working', 2, 'private marker'), undefined)
  assert.equal(step('Completed', 2), 'complete')
  assert.equal(step('Completed', 2), undefined)
  assert.equal(step('Failed', 2, '', 'B'), undefined)
  step('Working', 2, '', 'B')
  assert.equal(step('Failed', 2, '', 'B'), 'failed')
  step('Working', 3)
  assert.equal(step('Stopped', 3), undefined)
  assert.equal(step('Completed', 3), undefined)
  assert.doesNotMatch(JSON.stringify(eventText), /private marker/)
})

test('project report reconciles launches, date groups, session changes and incomplete fields', () => {
  const first = new Date(2026, 10, 17, 23, 59).toISOString()
  const second = new Date(2026, 10, 18, 0, 1).toISOString()
  const work = (role, more = {}) => ({ request: { role }, model: 'codex:shared', ...more })
  const run = {
    id: 'one',
    started: first,
    projectId: 'a',
    calls: 3,
    state: 'Interrupted',
    attempts: [
      work('orchestrator', { usage: { input: 7, output: 2, cache_read: 0 } }),
      work('worker', { launchedAt: second, usage: { input: 0, cache_write: 3 } }),
      work('worker'),
      work('worker', { usage: { input: 99 } }),
    ],
  }
  const retry = {
    ...run,
    id: 'retry',
    started: second,
    session: 'later',
    calls: 1,
    attempts: [work('worker', { usage: { output: 1 } })],
  }
  const other = { ...run, projectId: 'b', id: 'other', calls: 1 }
  const sim = { ...run, id: 'sim', calls: 1, attempts: [work('', { model: 'Sim analyst' })] }
  const rows = projectUsage('a', [other, run, run, retry, sim])
  assert.equal(rows.length, 5)
  assert.deepEqual(
    rows.slice(0, 3).map((r) => r.day),
    ['2026-11-17', '2026-11-18', 'Unknown day'],
  )
  assert.equal(rows[4].role, 'Unknown role')
  assert.deepEqual(usageTotals(rows), {
    count: 4,
    reported: 3,
    simulated: 1,
    fields: [
      { field: 'input', reported: 2, total: 7 },
      { field: 'output', reported: 2, total: 3 },
      { field: 'cache_read', reported: 1, total: 0 },
      { field: 'cache_write', reported: 1, total: 3 },
    ],
  })
  assert.equal(groupUsage(rows, initialUsage).groups.size, 3)
  const { matches } = groupUsage(rows, {
    ...initialUsage,
    role: 'worker',
    day: '2026-11-18',
    target: rows[0].target,
  })
  assert.deepEqual(
    matches.map((r) => [r.id, r.index]),
    [['one', 1]],
  )
  assert.equal(usageTotals(matches).fields[1].total, undefined)
  assert.equal(usageTotals(projectUsage('b', [run, other])).count, 1)
})

test('math parsing keeps code, commands, prices, delimiters and failures literal', () => {
  const raw =
    'α ' +
    String.raw`$Q$ and \(x^2\) plus $$\frac{x}{y}$$ and \[\sqrt a\]; $20 and $5, \$literal\$` +
    '\n\x60$inline$\x60\n\x60\x60\x60tex\n$block$\n\x60\x60\x60\n$\\href{evil}{link}$ $\\def{x}$ $x_{y$ $missing'
  const parts = mathSegments(raw)
  assert.equal(parts.map((p) => raw.slice(p.start, p.end)).join(''), raw)
  assert.deepEqual(
    parts.filter((p) => p.formula).map((p) => p.formula),
    ['Q', 'x^2', '\\frac{x}{y}', '\\sqrt a'],
  )
  assert.ok(mathSegments('$x$'.repeat(50000)).every((p) => !p.formula))
})

test('Markdown and TeX agree on source offsets in tables, multiline equations and code', () => {
  const raw = [
    '## Estimate **$2x$** and $x < 3$',
    '',
    '| Variable | Bound |',
    '| --- | ---: |',
    String.raw`| $|x|$ | \(\lfloor \widetilde{x}_1 \rfloor\) |`,
    '',
    String.raw`\[
\boxed{\operatorname{Var}(X)}
- \frac12
\]`,
    '',
    String.raw`\begin{align*}x &= y \\ z &= 2\end{align*}`,
    '',
    '~~~math',
    'a^2 + b^2',
    '~~~',
    '',
    '`$inline$`',
    '',
    '    $indented$',
    '',
    '~~~python',
    'value = "$example$"',
    '~~~',
    'Price $20 and $5 followed by $n$',
  ].join('\n')
  const { tree, formulas } = parseProse(raw)
  const rendered = []
  tree.iterate({
    enter({ name, from, to }) {
      if (name !== 'Formula') return
      const part = formulas.get(from)
      assert.equal(part.end, to)
      assert.ok(part.formula)
      rendered.push(raw.slice(from, to))
    },
  })
  assert.deepEqual(rendered, [
    '$2x$',
    '$x < 3$',
    '$|x|$',
    String.raw`\(\lfloor \widetilde{x}_1 \rfloor\)`,
    String.raw`\[
\boxed{\operatorname{Var}(X)}
- \frac12
\]`,
    String.raw`\begin{align*}x &= y \\ z &= 2\end{align*}`,
    '~~~math\na^2 + b^2\n~~~',
    '$n$',
  ])
  assert.match(tree.toString(), /TableRow\(TableDelimiter,TableCell\(Formula\),TableDelimiter,TableCell\(Formula\)/)
  assert.equal(mathSegments('a'.repeat(100001) + ' ' + '$x$ '.repeat(100)).filter((p) => p.formula).length, 100)
})

test('comparison treats inputs, identity, exposure and missing records separately', () => {
  const turn = { id: 'one', question: 'Test?', runs: ['initial'] }
  const run = {
    id: 'initial',
    projectId: 'p',
    calls: 1,
    state: 'Completed',
    skill: 'fixture',
    settings: { mode: 'Manual', preferences: '', instructions: '', scenario: 'normal' },
    chat: {
      materials: [{ id: 'm', title: 'M', text: 'α', revision: 'old', locator: 'L' }],
      history: [],
      guidance: [],
    },
    attempts: [
      {
        model: 'codex:shared',
        response: 'reply A',
        state: 'Completed',
        request: { role: 'conversation', text: 'Current question\nTest?', taskId: 'one' },
      },
    ],
  }
  const original = savedAnswers('p', [turn], [run])[0]
  const second = structuredClone(original)
  second.key = 'two'
  second.answer = 'reply B'
  second.run.attempts[0].model = 'claude:different'
  assert.equal(compareAnswers(original, second).summary, 'Matching recorded inputs')
  assert.equal(compareAnswers(original, second).omissions, 'Unverifiable')
  original.run.chat.omissions = []
  second.run.chat.omissions = [{ kind: 'exchange', id: 'previous', reason: 'questionOnly' }]
  assert.equal(compareAnswers(original, second).omissions, 'Different')
  assert.equal(compareAnswers(original, second).summary, 'Matching recorded inputs')
  second.run.chat.materials[0].revision = 'new'
  assert.equal(compareAnswers(original, second).summary, 'Different inputs')
  assert.equal(compareAnswers(original, second).rows.filter((r) => r.status === 'Different').length, 1)
  second.run.chat.materials[0].revision = 'old'
  delete second.run.settings
  assert.equal(compareAnswers(original, second).summary, 'Inputs unverifiable')
  second.run.chat.history = ['one']
  assert.match(compareAnswers(original, second).exposure, /other turn/)
  second.run.delegatedFrom = { runId: 'initial', taskId: 'one' }
  assert.match(compareAnswers(original, second).exposure, /critique/)
  const interrupted = {
    ...run,
    id: 'aborted',
    state: 'Interrupted',
    attempts: [{ ...run.attempts[0], response: null }],
  }
  const [paused, retry, paste] = savedAnswers(
    'p',
    [
      { ...turn, runs: ['aborted', 'initial'] },
      { ...turn, id: 'three', runs: [], externalAnswer: 'External' },
    ],
    [run, interrupted],
  )
  assert.equal(paused.status, 'Interrupted')
  assert.match(retry.status, /Retry 1/)
  assert.equal(compareAnswers(original, paste).summary, 'Inputs unverifiable')
})

test('CSV export uses the bounded original table and preserves text cells', async () => {
  const text = (await readFile('experiments/finite-size/measurements.csv', 'utf8')).trimEnd().replaceAll('\r', '')
  const tables = answerTables('Prose $x^2$\n~~~csv\n' + text + '\n~~~\nUnrelated after').tables
  assert.equal(tables.length, 1)
  const data = exportCsv(tables[0], 'header', 'ask')
  assert.equal(data.text, text)
  assert.deepEqual([data.count, data.columns, data.flags], [7, 3, []])
  assert.equal(exportCsv(tables[0], 'omit', 'ask').text, text.slice(text.indexOf('\n') + 1))
  const complex =
    'code,label,n,value,extra\r\n007,"α, ""two""\r\nand three",,1.2300e-04,"  "\r\n+02,=2+2,@s,-0.00,＋foo'
  const table = answerTables(complex).tables[0]
  assert.deepEqual(table.rows[1], ['007', 'α, "two"\r\nand three', '', '1.2300e-04', '  '])
  const original = exportCsv(table, 'header', 'original')
  const prefix = exportCsv(table, 'header', 'prefix')
  assert.equal(prefix.rows[2][0], "'+02")
  assert.equal(table.rows[2][0], '+02')
  assert.deepEqual(original.flags, ['R3C1', 'R3C2', 'R3C3', 'R3C4', 'R3C5'])
  assert.match(original.text, /\+02,=2\+2,@s,-0.00,＋foo$/)
  assert.match(prefix.text, /'\+02,'=2\+2,'@s,'-0.00,'＋foo$/)
  const markdown = answerTables('|L | Score | Empty |\n| :--- | ---: | --- |\n| 001 | 2,100 | |').tables[0]
  assert.equal(exportCsv(markdown, 'data', 'original').text, 'L,Score,Empty\n001,"2,100",')
  const fenced = '~~~tsv\nid\tname\n01\tÅ,b\n~~~\nText\n~~~csv\nx,y\n1,2\n~~~'
  const both = answerTables(fenced).tables
  assert.deepEqual(
    both.map((t) => [t.line, t.format]),
    [
      [2, 'TSV'],
      [7, 'CSV'],
    ],
  )
  assert.equal(fenced.slice(both[0].start, both[0].end), 'id\tname\n01\tÅ,b')
  assert.equal(exportCsv(both[0], 'header', 'ask').text, 'id,name\n01,"Å,b"')
})

test('incomplete tables, prose and ambiguous or clipped records use the original answer', () => {
  for (const sample of [
    'x,y\n1,"missing',
    'x,y,z\n1,2',
    'x,y\n1,2\n…,3',
    '~~~csv\nx,y\n1,2',
    'x,y\tz\n1,2\t3',
    '| x | y |\n| --- | --- |\n| 1 | a\\|b |',
    'These are, as noted,\nprose, with commas, only.',
    'x,y\n1,2\n3',
    'x,y\n' + '1,2\n'.repeat(500),
    Array(25).fill('x').join(',') + '\n' + Array(25).fill('1').join(','),
    '~~~js\nconst a = [1,2]\nconst b = [3,4]\n~~~',
  ])
    assert.deepEqual(answerTables(sample).tables, [], sample.slice(0, 40))
})
