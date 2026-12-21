import { composerAction } from './composer-actions.mjs'
import assert from 'node:assert/strict'
import { readFile, writeFile, mkdir, readdir, symlink } from 'node:fs/promises'
import path from 'node:path'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { modelPicker, modelTrigger } from './model-picker.mjs'

const table = (await readFile('experiments/finite-size/measurements.csv', 'utf8')).trim().replaceAll('\r', '')
const prompt = 'Can system size alone explain this?'
const button = (p, name) => p.getByRole('button', { name, exact: true })
const field = (p, name) => p.getByRole('textbox', { name, exact: true })
const invoke = (p, command, args = {}) =>
  p.evaluate(([op, input]) => window.__TAURI_INTERNALS__.invoke(op, input), [command, args])
export async function excerpt(page, name, text) {
  await composerAction(page, 'Add excerpt')
  await field(page, 'Excerpt name').fill(name)
  await field(page, 'Text').fill(text)
  await button(page, 'Keep excerpt').click()
}

export async function testConversation(page, directory) {
  const box = field(page, 'Your question')
  await box.waitFor()
  const before = await invoke(page, 'list_projects')
  assert.ok(await box.evaluate((e) => document.activeElement === e))
  await page.screenshot({ path: '.ui-test/ask-start.png' })
  await box.fill('First line')
  await box.press('Shift+Enter')
  assert.equal(await box.inputValue(), 'First line\n')
  await box.fill(prompt)
  await excerpt(page, 'Simulation table', table)
  await excerpt(page, 'Unused', 'PRIVATE-SIBLING')
  await button(page, 'Remove Unused').click()
  assert.equal(await box.inputValue(), prompt)
  assert.deepEqual(await invoke(page, 'list_projects'), before)
  await button(page, 'Save locally').click()
  await page.locator('.turn').getByText(prompt, { exact: true }).waitFor()
  const saved = await invoke(page, 'list_projects')
  assert.equal(saved.length, before.length + 1)
  const { id, folder } = saved.at(-1)
  assert.equal(path.dirname(folder), path.join(directory, 'registry', 'projects'))
  const project = await invoke(page, 'open_project', { id })
  assert.equal(project.journal.turns[0].excerpts[0].text, table)
  assert.ok(!JSON.stringify(project.document).includes(prompt))
  assert.ok(!JSON.stringify(project).includes('PRIVATE-SIBLING'))
  assert.deepEqual(await invoke(page, 'run_history', { id }), [])
  await button(page, 'Show folder').click()
  await page.getByRole('dialog').getByText(folder, { exact: true }).waitFor()
  await page.keyboard.press('Escape')
  await button(page, 'Rename project').click()
  await field(page, 'Project name').fill('Testing the conversation')
  await button(page, 'Rename').click()
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  const picker = page.getByRole('combobox', { name: 'Discussion' })
  assert.equal(await picker.locator('option:checked').innerText(), 'Main discussion')
  assert.equal(await picker.getAttribute('title'), prompt)
  await box.fill('Pending follow-up')
  await button(page, 'Project tree').click()
  await page.locator('.tree-map').waitFor()
  await button(page, 'Conversation').click()
  assert.equal(await box.inputValue(), 'Pending follow-up')
  await box.fill('')
  await button(page, 'New question here').click()
  await box.fill('Another thread')
  await button(page, 'Save locally').click()
  await page.locator('.turn').getByText('Another thread').waitFor()
  assert.deepEqual(await picker.locator('option').allInnerTexts(), ['New question here', prompt, 'Another thread'])
  await page.screenshot({ path: '.ui-test/ask-local.png' })
  return id
}

export async function reopenConversation(page, id, directory, bin) {
  await page.locator('.project-list .project').filter({ hasText: 'Testing the conversation' }).click()
  await page.locator('.turn').getByText('Another thread').waitFor()
  await page.getByRole('combobox', { name: 'Discussion' }).selectOption(id)
  await page.locator('.turn').getByText(prompt, { exact: true }).waitFor()
  assert.equal(await page.locator('.turn').count(), 1)
  assert.equal((await invoke(page, 'open_project', { id })).journal.threads.length, 2)
  console.log('Passed desktop composer, local save, private excerpts, navigation and restart.')
  await button(page, 'New conversation').click()
  const box = field(page, 'Your question')
  const base = (await invoke(page, 'list_projects')).length
  await box.fill('How do the measurements differ?')
  await excerpt(page, 'Measurements', table)
  await button(page, 'Use Codex CLI').click()
  await page.locator('.conversation-note').filter({ hasText: 'Codex CLI' }).waitFor()
  await button(page, 'Try an example').click()
  await button(page, 'Change 1.05625 to 1.06000').click()
  await page.getByText('One linked sentence needs review').waitFor()
  await page.screenshot({ path: '.ui-test/ask-example.png' })
  await button(page, 'Back to my question').click()
  assert.equal(await box.inputValue(), 'How do the measurements differ?')
  await page.locator('.conversation-note').filter({ hasText: 'Codex CLI' }).waitFor()
  await button(page, 'Provider settings').click()
  await page.getByRole('dialog').waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await box.inputValue(), 'How do the measurements differ?')
  await composerAction(page, 'Copy for my agent')
  assert.ok((await field(page, 'Text to copy').inputValue()).includes(table))
  await button(page, 'Copy text').click()
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  await box.fill('Changed after copying')
  await composerAction(page, 'Paste answer')
  assert.equal(await field(page, 'Original question').inputValue(), 'How do the measurements differ?')
  await page.keyboard.press('Escape')
  assert.equal((await invoke(page, 'list_projects')).length, base)
  await composerAction(page, 'Paste answer')
  await field(page, 'External answer').fill('Compare a pair with the same size.')
  await button(page, 'Save exchange').click()
  await page.getByText('Externally supplied', { exact: true }).waitFor()
  const external = (await invoke(page, 'list_projects')).at(-1)
  assert.equal(
    (await invoke(page, 'open_project', { id: external.id })).journal.turns[0].question,
    'How do the measurements differ?',
  )
  assert.deepEqual(await invoke(page, 'run_history', { id: external.id }), [])
  assert.equal(await box.inputValue(), 'Changed after copying')
  await box.fill('')
  await button(page, 'Remove Measurements').click()
  await button(page, 'More').click()
  assert.equal(await button(page, 'Promote to finding').count(), 0)
  assert.equal(await button(page, 'Challenge').count(), 0)
  await button(page, 'Document external answer').click()
  await button(page, 'Save external finding').click()
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  const manual = (await invoke(page, 'open_project', { id: external.id })).document.items.find(
    (i) => i.kind === 'Result',
  )
  assert.equal(manual.summary, 'Compare a pair with the same size.')
  assert.ok(!manual.origin && !manual.assessment)
  assert.equal(manual.passages[0].turnId, external.id)
  assert.equal((await invoke(page, 'run_history', { id: external.id })).length, 0)
  console.log('Passed provider choice, disposable example and external exchange.')
  return testSending(page, bin)
}

const finding =
  'In the two controlled comparisons, increasing system size and reducing the time step each lowered Q by 0.04375.'
const answer = 'Size alone is insufficient. ' + finding
export async function chooseModel(page, id, provider = 'Codex CLI', port, trigger = 'Conversation model') {
  await modelTrigger(page, trigger).click()
  const popup = page.locator('[data-model-picker-content]')
  await button(popup, provider).click()
  await button(popup, 'Enter model ID').click()
  await field(popup, 'Model ID').fill(id)
  if (port) await field(popup, 'Server port').fill(String(port))
  await button(popup, 'Use model').click()
  // A first selection closes automatically. During its exit animation the
  // popup can still be visible and another Escape would close its parent dialog.
  if (await page.locator('.model-popup:not([inert])').count()) await page.keyboard.press('Escape')
  await popup.waitFor({ state: 'hidden' })
  assert.ok((await modelTrigger(page, trigger).getAttribute('title')).includes(id))
}
export async function openReview(page) {
  const review = page.getByRole('dialog', { name: 'Review request' })
  if (!(await review.isVisible())) await page.locator('.request-open').click()
  await review.waitFor()
  return review
}
export async function editContext(page) {
  const review = await openReview(page)
  const context = review.locator('.request-context')
  if (!(await context.evaluate((el) => el.open))) await context.locator(':scope > summary').click()
  return review
}
export async function closeReview(page) {
  const review = page.getByRole('dialog', { name: 'Review request' })
  await button(review, 'Back to question').click()
  await review.waitFor({ state: 'hidden' })
}
async function reviewRequest(page) {
  const review = await openReview(page)
  const exact = review.locator('.rendered-request')
  await exact.waitFor()
  const text = await exact.textContent()
  await closeReview(page)
  return text
}

export async function testFirstAsk(page, bin) {
  const box = field(page, 'Your question')
  const before = await invoke(page, 'list_projects')
  const calls = () => readFile(path.join(bin, 'calls.log'), 'utf8').catch(() => '')
  const initial = await calls()
  await box.fill('Discard these words.')
  await box.fill('')
  await box.pressSequentially('Something looks wrong with my results.')
  await button(page, 'Use Codex CLI').click()
  const model = 'ui-codex-worker'
  const fixture = (data) => writeFile(path.join(bin, model + '.json'), JSON.stringify(data))
  const received = () => readFile(path.join(bin, model + '.txt'), 'utf8')
  await button(page, 'Try an example').click()
  await button(page, 'Back to my question').click()
  const text = await reviewRequest(page)
  assert.ok(text.endsWith('Something looks wrong with my results.'))
  assert.deepEqual(await invoke(page, 'list_projects'), before)
  assert.equal(await calls(), initial)
  await fixture({ answer: 'Which result changed, and what were you comparing it with?' })
  await box.evaluate((el) => {
    for (let i = 0; i < 2; i++)
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
  })
  await page
    .locator('.answer')
    .getByText(/Which result changed/)
    .waitFor()
  const list = await invoke(page, 'list_projects')
  assert.equal(list.length, before.length + 1)
  const { id } = list.at(-1)
  const saved = () => invoke(page, 'open_project', { id })
  assert.equal((await saved()).journal.turns.length, 1)
  assert.equal(await received(), text)
  assert.deepEqual((await calls()).slice(initial.length).trim().split(/\s+/), [model])
  const four = table.split('\n').slice(0, 5).join('\n')
  await excerpt(page, 'Original four observations', four)
  await box.fill(prompt)
  const preview = await reviewRequest(page)
  await fixture({
    answer: 'These four measurements vary both inputs together.',
    citations: [{ id: 'false-link', locator: 'row 5' }],
  })
  await button(page, 'Send').click()
  await page
    .locator('.answer')
    .getByText(/four measurements/)
    .waitFor()
  assert.equal(await received(), preview)
  assert.ok(preview.includes(four) && !preview.includes(table.split('\n').at(-1)))
  const runs = await invoke(page, 'run_history', { id })
  assert.equal(runs.length, 2)
  assert.deepEqual(runs[0].chat.citations, [])
  assert.equal((await saved()).document.items.length, 1)
  assert.equal((await saved()).document.items[0].tasks.length, 0)
  await chooseModel(page, 'auth', 'Claude Code')
  await box.fill('What measurement would help next?')
  const changed = await reviewRequest(page)
  assert.ok(!changed.includes(four))
  await button(page, 'Send').click()
  await page
    .locator('.attempt[data-state="Failed"]')
    .getByText(/sign in/i)
    .waitFor()
  await button(page, 'Review retry').click()
  assert.equal(await box.inputValue(), 'What measurement would help next?')
  await button(page, 'Cancel retry').click()
  assert.deepEqual((await calls()).slice(initial.length).trim().split(/\s+/), [model, model, 'auth'])
  assert.equal((await invoke(page, 'run_history', { id })).length, 3)
  console.log(
    'Passed single inline destination, rapid double submit, vague question, four observations and expired sign-in.',
  )
}

export async function testOffline(page) {
  const providers = await invoke(page, 'list_providers')
  assert.ok(providers.filter((p) => p.provider !== 'local').every((p) => !p.installed))
  const before = await invoke(page, 'list_projects')
  const box = field(page, 'Your question')
  await box.fill('A question with no provider')
  await composerAction(page, 'Connect a model')
  await page.getByText('Not installed', { exact: true }).first().waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await box.inputValue(), 'A question with no provider')
  assert.equal(await button(page, 'Send').count(), 0)
  await composerAction(page, 'Copy for my agent')
  await button(page, 'Copy text').click()
  await composerAction(page, 'Paste answer')
  await field(page, 'External answer').fill('An external observation.')
  await button(page, 'Save exchange').click()
  await button(page, 'Use in draft').click()
  await button(page, 'Save text only').click()
  await page.getByText(/Text only · support unknown/).waitFor()
  const projects = await invoke(page, 'list_projects')
  assert.equal(projects.length, before.length + 1)
  const { id } = projects.at(-1)
  const doc = (await invoke(page, 'open_project', { id })).document
  assert.deepEqual(doc.items.find((i) => i.passages).passages[0].dependencies, [])
  assert.deepEqual(await invoke(page, 'run_history', { id }), [])
  await button(page, 'New conversation').click()
  await box.fill('Test deliberate simulation')
  await modelTrigger(page, 'Conversation model').click()
  const picker = page.locator('[data-model-picker-content]')
  await button(picker, 'Simulation').click()
  await picker.locator('[data-model-id="Sim Analyst"]').click()
  await page.getByText(/Simulation only · No real model response/).waitFor()
  await button(page, 'Send').click()
  await page
    .locator('.answer')
    .getByText(/No model evaluated your question/)
    .waitFor()
  // Own the ephemeral port, interrupt every connection and never contact
  // any existing local service.
  let connections = 0
  const server = createServer((socket) => {
    connections++
    socket.destroy()
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { port } = server.address()
  try {
    await invoke(page, 'edit_provider', { change: { kind: 'server', port } })
    await chooseModel(page, 'ui-offline', 'Local model', port)
    await box.fill('Attempt one loopback request')
    await button(page, 'Send').click()
    await page.locator('.attempt[data-state="Failed"]').waitFor()
    assert.equal(connections, 1)
    await button(page, 'Review retry').click()
    assert.equal(await box.inputValue(), 'Attempt one loopback request')
    await button(page, 'Cancel retry').click()
    assert.equal(await page.locator('.attempt').count(), 2)
  } finally {
    server.close()
    await invoke(page, 'edit_provider', { change: { kind: 'server', port: null } })
  }
  console.log(
    'Passed no installed provider, offline exchange, text-only save, deliberate simulation and unavailable loopback.',
  )
}

async function testSending(page, bin) {
  await button(page, 'New conversation').click()
  const box = field(page, 'Your question')
  const reply = async (data) => writeFile(path.join(bin, 'ui-ask.json'), JSON.stringify(data))
  await box.fill(prompt)
  await excerpt(page, 'Six rows', table)
  await excerpt(page, 'Exclude this', 'PRIVATE-NOTE')
  await button(page, 'Use Codex CLI').click()
  await chooseModel(page, 'ui-ask')
  await editContext(page)
  await page.getByRole('checkbox', { name: /Exclude this/ }).uncheck()
  const approved = await reviewRequest(page)
  assert.ok(!approved.includes('PRIVATE-NOTE') && approved.includes(table))
  const id = approved.match(/Source id (\S+) · Six rows/)[1]
  await reply({
    answer,
    title: 'System size study',
    citations: [
      { id, locator: '' },
      { id: 'fiction', locator: '' },
    ],
    suggestions: [{ kind: 'erase' }],
  })
  await page.screenshot({ path: '.ui-test/ask-preview.png' })
  await box.press('Enter')
  await page.getByText(answer, { exact: true }).waitFor()
  const project = (await invoke(page, 'list_projects')).at(-1)
  const history = () => invoke(page, 'run_history', { id: project.id })
  const [run] = await history()
  assert.deepEqual(run.chat.citations, [{ id, locator: '' }])
  assert.equal(run.chat.suggestions.length, 0)
  assert.equal(run.attempts[0].request.text, approved)
  assert.equal(await readFile(path.join(bin, 'ui-ask.txt'), 'utf8'), approved)
  assert.equal(run.calls, 1)
  await box.fill('Which pair?')
  assert.ok((await reviewRequest(page)).includes(answer))
  await editContext(page)
  await page.getByRole('checkbox', { name: 'Question alone' }).check()
  assert.ok(!(await reviewRequest(page)).includes(answer))
  await reply({ answer: '  ' })
  await button(page, 'Send').click()
  await button(page, 'Review retry').waitFor()
  assert.equal((await history())[0].state, 'Failed')
  await button(page, 'Review retry').click()
  await page.getByText(/previous attempt may have incurred/).waitFor()
  await reply({ answer: 'Use the two rows at L = 80.' })
  await button(page, 'Send').click()
  await page.getByText('Use the two rows at L = 80.', { exact: true }).waitFor()
  const saved = await invoke(page, 'open_project', { id: project.id })
  assert.equal(saved.journal.turns[1].runs.length, 2)
  assert.equal(saved.journal.turns.length, 2)
  await chooseModel(page, 'ui-slow')
  await box.fill('Stop this attempt.')
  await button(page, 'Send').click()
  await button(page, 'Stop').waitFor()
  await page.locator('.work-status strong').filter({ hasText: 'Running' }).waitFor()
  await composerAction(page, 'Add excerpt')
  await field(page, 'Excerpt name').waitFor()
  await page.keyboard.press('Escape')
  await field(page, 'Excerpt name').waitFor({ state: 'hidden' })
  await page.locator('.question-input:focus').waitFor()
  assert.ok(await box.evaluate((el) => el === document.activeElement))
  assert.equal((await history())[0].state, 'Working')
  assert.ok(await button(page, 'Stop').isVisible())
  await box.press('Escape')
  await page.locator('.attempt[data-state="Stopped"]').waitFor()
  assert.equal((await history())[0].calls, 1)
  await box.fill('Interrupt this attempt.')
  await button(page, 'Send').click()
  await button(page, 'Stop').waitFor()
  console.log('Passed exact request, answer, filtered context, failed answer, explicit retry and keyboard stop.')
  return project
}

export async function reopenNative(page, project, bin) {
  const log = await readFile(path.join(bin, 'calls.log'), 'utf8')
  await page.locator('.project-list .project').filter({ hasText: project.title }).click()
  await page.getByText(answer, { exact: true }).waitFor()
  await page.locator('.attempt[data-state="Interrupted"]').waitFor()
  await page.locator('.attempt[data-state="Stopped"]').waitFor()
  assert.equal(await readFile(path.join(bin, 'calls.log'), 'utf8'), log)
  assert.equal((await invoke(page, 'run_history', { id: project.id })).length, 5)
  await page.screenshot({ path: '.ui-test/ask-restart.png' })
  console.log('Passed reopening with no replay of interrupted or stopped turns.')
  await testPassage(page, project, bin)
  await testAdvanced(page, project, bin)
  await testTopics(page, project, bin)
  await testIntents(page, project, bin)
  await testBringWork(page, project, bin, 14)
}

const revised = 'The controlled decreases are 0.04000 and 0.04750. Size alone cannot account for the observations.'
async function selectQuote(locator, text) {
  await locator.evaluate((node, quote) => {
    const range = document.createRange()
    const first = node.firstChild
    const start = first.textContent.indexOf(quote)
    if (start < 0) throw Error('Missing selected quote')
    range.setStart(first, start)
    range.setEnd(first, start + quote.length)
    getSelection().removeAllRanges()
    getSelection().addRange(range)
    node.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
  }, text)
}
async function testPassage(page, project, bin) {
  const saved = () => invoke(page, 'open_project', { id: project.id })
  const dialog = page.locator('dialog[open]').last()
  const turn = page.locator('.turn').first()
  await selectQuote(turn.locator('.answer'), finding)
  await button(turn, 'Why?').focus()
  await page.keyboard.press('Enter')
  await dialog.getByText('Cited in reply', { exact: false }).waitFor()
  assert.ok((await dialog.innerText()).includes(finding))
  assert.ok(!(await dialog.innerText()).includes('PRIVATE-NOTE'))
  await page.keyboard.press('Escape')
  await button(turn, 'Use in draft').click()
  assert.equal(await field(dialog, 'Wording').inputValue(), finding)
  await button(dialog, 'Save with this source').click()
  await button(turn, 'Correct a value').waitFor()
  const before = await saved()
  const section = before.document.items.find((i) => i.title === 'Manuscript')
  const source = before.document.items.find((i) => i.kind === 'Data')
  assert.equal(section.summary, finding)
  assert.equal(section.assessment.inputs[0].revision, source.updated)
  assert.equal(section.assessment.inputs[0].quote, finding)
  assert.equal(section.passages[0].turnId, before.journal.turns[0].id)
  assert.equal(source.summary, table)
  await button(turn, 'Kept in Manuscript').click()
  await button(page, 'Original answer').click()
  await page.waitForFunction((t) => getSelection().toString() === t, finding)
  assert.ok(!JSON.stringify(before.document).includes('PRIVATE-NOTE'))
  await button(turn, 'Correct a value').click()
  await field(dialog, 'Corrected text').fill('cancel this')
  await button(dialog, 'Cancel').click()
  assert.equal((await saved()).revision, before.revision)
  await button(turn, 'Correct a value').click()
  const corrected = table.replace('80,0.1000,1.05625', '80,0.1000,1.06000')
  assert.notEqual(corrected, table)
  await field(dialog, 'Corrected text').fill(corrected)
  await button(dialog, 'Confirm correction').click()
  await button(page, 'Review this change').waitFor()
  await button(page, 'Review this change').click()
  await dialog.getByText('1 open concern').waitFor()
  assert.ok((await dialog.innerText()).includes(finding))
  await page.keyboard.press('Escape')
  await button(turn, 'Why?').click()
  await dialog.getByText(/Current record ·/).waitFor()
  assert.ok((await dialog.innerText()).includes('1.06000'))
  await button(dialog, 'Open Six rows').click()
  await button(page, 'Close node').waitFor()
  await page.keyboard.press('Escape')
  await page.waitForFunction(
    (t) => document.activeElement?.classList.contains('answer') && getSelection().toString() === t,
    finding,
  )
  await button(page, 'Does the main conclusion still hold?').click()
  assert.equal((await invoke(page, 'run_history', { id: project.id })).length, 5)
  await button(page, 'Use Codex CLI').click()
  await chooseModel(page, 'ui-ask')
  const text = await reviewRequest(page)
  assert.ok(text.includes('1.05625') && text.includes('1.06000') && text.includes(finding))
  const proposal = {
    kind: 'rewrite',
    targetId: section.id,
    revision: section.updated,
    quote: finding,
    text: revised,
  }
  await writeFile(
    path.join(bin, 'ui-ask.json'),
    JSON.stringify({
      answer: 'The magnitudes differ. The second comparison still fixes size.',
      suggestions: [proposal, { ...proposal, revision: 'wrong' }],
    }),
  )
  await button(page, 'Send').click()
  await button(page, 'Review proposal').click()
  assert.equal(await field(dialog, 'Proposed wording').inputValue(), revised)
  await button(dialog, 'Accept wording').click()
  await dialog.waitFor({ state: 'hidden' })
  const changed = await saved()
  assert.equal(changed.document.items.find((i) => i.id === source.id).summary, corrected)
  const updated = changed.document.items.find((i) => i.id === section.id)
  assert.equal(updated.summary, revised)
  assert.ok(updated.history.some((h) => h.body.includes(finding)))
  assert.equal(changed.journal.decisions[0].accepted, true)
  assert.equal((await invoke(page, 'run_history', { id: project.id }))[0].chat.suggestions.length, 1)
  assert.equal((await invoke(page, 'run_history', { id: project.id })).length, 6)
  await page.screenshot({ path: '.ui-test/ask-corrected.png' })
  console.log('Passed quote, inspection, confirmed support, correction, one concern and proposed wording.')
}

async function testAdvanced(page, project, bin) {
  const saved = () => invoke(page, 'open_project', { id: project.id })
  const dialog = page.locator('dialog[open]').last()
  const turn = page.locator('.turn').first()
  const box = field(page, 'Your question')
  const menu = async (name) => {
    if (!(await button(turn, name).isVisible())) await button(turn, 'More').click()
    await button(turn, name).click()
  }
  await menu('Remember')
  await field(dialog, 'Text').fill('PERSONAL NOTE CANARY')
  await button(dialog, 'Save private note').click()
  await dialog.waitFor({ state: 'hidden' })
  await menu('Remember')
  await dialog.getByRole('combobox', { name: 'Remember as' }).selectOption('project')
  await field(dialog, 'Text').fill('Keep uncertainties explicit')
  await button(dialog, 'Confirm guidance').click()
  await dialog.waitFor({ state: 'hidden' })
  await selectQuote(turn.locator('.answer'), finding)
  await menu('What if?')
  await field(dialog, 'Temporary assumption').fill('SIDE-ONLY PREMISE')
  await button(dialog, 'Open side question').click()
  const side = await reviewRequest(page)
  assert.ok(
    side.includes('SIDE-ONLY PREMISE') && side.includes(finding) && side.includes('Keep uncertainties explicit'),
  )
  assert.ok(!side.includes('PERSONAL NOTE CANARY') && !side.includes('Use the two rows at L = 80.'))
  await writeFile(path.join(bin, 'ui-ask.json'), JSON.stringify({ answer: 'SIDE-ONLY-ANSWER' }))
  await button(page, 'Send').click()
  await page.locator('.answer').getByText('SIDE-ONLY-ANSWER', { exact: true }).waitFor()
  await button(page, '← Return to parent').click()
  await page.waitForFunction((t) => getSelection().toString() === t, finding)
  await button(turn, 'Explore').click()
  await box.fill('Explore another control')
  const other = await reviewRequest(page)
  assert.ok(!other.includes('SIDE-ONLY') && !other.includes('PERSONAL NOTE CANARY'))
  await button(page, 'Save locally').click()
  await page.locator('.turn').getByText('Explore another control', { exact: true }).waitFor()
  await button(page, '← Return to parent').click()
  await page.getByText(answer, { exact: true }).waitFor()
  await menu('Promote to finding')
  await dialog.getByText('Compare inputs').click()
  assert.ok((await dialog.innerText()).includes('1.06000'))
  await button(dialog, 'Promote earlier answer').click()
  await button(turn, 'Open linked finding').waitFor()
  const result = (await saved()).document.items.find((i) => i.kind === 'Result')
  assert.equal(result.summary, answer)
  assert.equal(result.status, 'In review')
  assert.ok(!result.assessment)
  await menu('Challenge')
  const picker = modelPicker(page)
  await picker.open('Reviewer')
  await picker.click('Claude Code')
  await picker.click('Enter model ID')
  await picker.field('Model ID').fill('ui-independent')
  await picker.click('Use model')
  await picker.close()
  await writeFile(
    path.join(bin, 'ui-independent.json'),
    JSON.stringify({ summary: 'A changed measurement weakens the equality claim.' }),
  )
  await button(dialog, 'Save preview').click()
  await button(dialog, 'Start review').waitFor()
  const text = await field(dialog, 'Review request').inputValue()
  assert.ok(
    text.includes(finding) && text.includes('Passage to examine') && text.includes('Approved conversation request'),
  )
  await button(dialog, 'Start review').click()
  await button(dialog, 'Return to answer').click()
  await button(turn, 'Independent review · Completed').waitFor()
  assert.equal(await readFile(path.join(bin, 'ui-independent.txt'), 'utf8'), text)
  const [review] = await invoke(page, 'run_history', { id: project.id })
  assert.equal(review.attempts[0].model, 'claude:ui-independent')
  assert.equal(review.calls, 1)
  assert.equal(review.delegatedFrom.taskId, project.id)
  await menu('Raise an objection')
  await field(dialog, 'Objection').fill('Which comparisons genuinely hold the second input fixed?')
  await button(dialog, 'Record objection').click()
  await dialog.waitFor({ state: 'hidden' })
  await menu('Cite a reference')
  await field(dialog, 'DOI or URL').fill('10.1234/Fixture')
  await field(dialog, 'Source title').fill('Synthetic reference for the fixture')
  await field(dialog, 'Page or other locator').fill('p. 7')
  await button(dialog, 'Confirm citation').click()
  await dialog.waitFor({ state: 'hidden' })
  await menu('Cite a reference')
  await field(dialog, 'DOI or URL').fill('https://doi.org/10.1234/fixture')
  await dialog.getByText(/Reuse Synthetic reference/).waitFor()
  await page.keyboard.press('Escape')
  await menu('Defer a task')
  await field(dialog, 'Investigation 1').fill('Revisit after new data')
  await button(dialog, 'Save for later').click()
  await dialog.waitFor({ state: 'hidden' })
  await menu('Defer a task')
  await field(dialog, 'Investigation 1').fill('Check units')
  await button(dialog, 'Add second question').click()
  await field(dialog, 'Investigation 2').fill('Check uncertainty')
  await button(dialog, 'Review both tasks').click()
  await button(dialog, 'Review Check units').waitFor()
  assert.equal(await dialog.locator('.work-task').count(), 2)
  await page.keyboard.press('Escape')
  const recorded = await saved()
  const tasks = recorded.document.items.flatMap((i) => i.tasks)
  assert.equal(tasks.length, 3)
  assert.equal(tasks[0].selected, false)
  assert.equal(recorded.document.items.filter((i) => i.kind === 'Reference').length, 1)
  assert.equal(recorded.document.items.find((i) => i.id === result.id).reviewLog.length, 1)
  assert.equal((await invoke(page, 'run_history', { id: project.id })).length, 8)
  console.log(
    'Passed private guidance, two branches, input comparison, promotion, challenge, objection, DOI reuse and scoped batch preview.',
  )
}

async function testTopics(page, project, bin) {
  const saved = () => invoke(page, 'open_project', { id: project.id })
  const dialog = page.locator('dialog[open]').last()
  await button(page, 'New question here').click()
  await button(page, 'Use Codex CLI').click()
  await chooseModel(page, 'ui-ask')
  const box = field(page, 'Your question')
  for (const [question, topic] of [
    ['Which controls are missing?', 'Controls'],
    ['How do I estimate errors?', 'Error estimates'],
    ['Suggest paper wording', 'Writing'],
    ['Shorten that wording', null],
  ]) {
    await box.fill(question)
    await writeFile(
      path.join(bin, 'ui-ask.json'),
      JSON.stringify({ answer: 'Recorded answer for ' + question, topic }),
    )
    await button(page, 'Send').click()
    await page
      .locator('.answer')
      .getByText('Recorded answer for ' + question, { exact: true })
      .waitFor()
  }
  const grouped = await saved()
  assert.deepEqual(
    grouped.journal.organization.topics.map((t) => t.turns.length),
    [1, 1, 2],
  )
  await button(page, 'Project tree').click()
  await button(page, 'Manage Controls').click()
  await dialog.getByRole('combobox', { name: 'Combine with' }).selectOption({ label: 'Error estimates' })
  await button(dialog, 'Combine topics').click()
  await button(page, 'Undo combine').waitFor()
  assert.equal((await saved()).journal.organization.topics.length, 2)
  await button(page, 'Undo combine').click()
  await button(page, 'Manage Controls').waitFor()
  assert.deepEqual((await saved()).journal.organization, grouped.journal.organization)
  await button(page, 'Manage Writing').click()
  await field(dialog, 'Name').fill('Methods paragraph')
  await button(dialog, 'Rename').click()
  await button(page, 'Manage Methods paragraph').click()
  await button(dialog, 'Keep as Section').click()
  await button(dialog, 'Create section').click()
  await dialog.waitFor({ state: 'hidden' })
  await button(page, 'Manage Methods paragraph').click()
  await button(dialog, 'Open kept section').waitFor()
  await page.keyboard.press('Escape')
  await button(page, 'Manage Explore another control').click()
  await button(dialog, 'Hide').click()
  await page
    .locator('.hidden-topic')
    .getByText(/Undo hide/)
    .click()
  await button(dialog, 'Undo hide').click()
  await dialog.waitFor({ state: 'hidden' })
  await page.keyboard.press('Control+k')
  await field(page, 'Find in project').fill('SIDE-ONLY-ANSWER')
  await page.locator('.project-hits button').filter({ hasText: 'Side discussion' }).waitFor()
  await field(page, 'Find in project').press('Enter')
  await page.locator('.answer').getByText('SIDE-ONLY-ANSWER', { exact: true }).waitFor()
  await button(page, 'Back').click()
  await page.locator('.tree-map').waitFor()
  await button(page, 'Manage Methods paragraph').click()
  await button(dialog, 'Shorten that wording').click()
  await page.locator('.answer').getByText('Recorded answer for Shorten that wording').waitFor()
  await selectQuote(page.locator('.turn .answer').last(), 'Shorten that wording')
  await page.keyboard.press('Control+k')
  await field(page, 'Find in project').fill('SIDE-ONLY-ANSWER')
  await page.locator('.project-hits button').filter({ hasText: 'Side discussion' }).waitFor()
  await field(page, 'Find in project').press('Enter')
  await page.locator('.answer').getByText('SIDE-ONLY-ANSWER', { exact: true }).waitFor()
  await button(page, 'Back').click()
  await page.waitForFunction(() => getSelection().toString() === 'Shorten that wording')
  assert.equal((await invoke(page, 'run_history', { id: project.id })).length, 12)
  console.log(
    'Passed four prompts, three private groups, rename, keep, hide, undo and searchable branch navigation.',
  )
}

async function testIntents(page, project, bin) {
  const saved = () => invoke(page, 'open_project', { id: project.id })
  const history = () => invoke(page, 'run_history', { id: project.id })
  const dialog = page.locator('dialog[open]').last()
  const box = field(page, 'Your question')
  const fixture = (data) => writeFile(path.join(bin, 'ui-ask.json'), JSON.stringify(data))
  const suggestion = (kind, text, item, quote = '') => ({
    kind,
    text,
    targetId: item?.id ?? '',
    revision: item?.updated ?? '',
    quote,
  })
  const original = await saved()
  const paper = original.document.items.find((i) => i.kind === 'Reference')
  const result = original.document.items.find((i) => i.kind === 'Result')
  await button(page, 'New question here').click()
  await button(page, 'Use Codex CLI').click()
  await chooseModel(page, 'ui-ask')
  await box.fill('Remember the caveat, use this paper and investigate both explanations.')
  await editContext(page)
  await page.getByText('Select project sources', { exact: true }).click()
  await page.getByRole('checkbox', { name: /Reference · Synthetic/ }).check()
  await page.getByRole('checkbox', { name: /Result · Finding from conversation/ }).check()
  const text = await reviewRequest(page)
  assert.ok(text.includes(paper.id) && text.includes(result.id))
  const response = 'The design cannot distinguish those effects yet.'
  await fixture({
    answer: response,
    suggestions: [
      suggestion('remember', 'State which two inputs are changing.'),
      suggestion('cite', 'Cite the supplied paper.', paper),
      suggestion('object', 'Check the evidence for the decrease.', result, finding),
      suggestion('investigate', 'Hold the size fixed.\nHold the time step fixed.'),
      suggestion('draft', 'Proposed wording to discard.'),
      suggestion('cite', 'Wrong kind.', result),
      suggestion('object', 'Invented quotation.', result, 'not a real claim'),
      suggestion('draft', 'Proposed wording to discard.'),
    ],
  })
  await button(page, 'Send').click()
  await page.locator('.answer').getByText(response).waitFor()
  const turn = page.locator('.turn').last()
  const review = () => button(turn, 'Review proposal').first().click()
  const dismiss = () => button(turn, 'Dismiss').first().click()
  assert.equal((await history())[0].chat.suggestions.length, 5)
  await review()
  await dialog.getByRole('combobox', { name: 'Remember as' }).selectOption('branch')
  await button(dialog, 'Confirm guidance').click()
  await dialog.waitFor({ state: 'hidden' })
  await review()
  assert.equal(await dialog.getByRole('combobox', { name: 'Reference' }).inputValue(), paper.id)
  await field(dialog, 'Page or other locator').fill('p. 10')
  await button(dialog, 'Confirm citation').click()
  await dialog.waitFor({ state: 'hidden' })
  await review()
  assert.equal(await field(dialog, 'Evidence').inputValue(), finding)
  await page.keyboard.press('Escape')
  await dismiss()
  await turn.getByText(/Hold the size fixed/).waitFor()
  await review()
  assert.equal(await field(dialog, 'Investigation 2').inputValue(), 'Hold the time step fixed.')
  await page.keyboard.press('Escape')
  await dismiss()
  await turn.getByText(/Proposed wording to discard/).waitFor()
  await review()
  assert.equal(await field(dialog, 'Wording').inputValue(), 'Proposed wording to discard.')
  await page.keyboard.press('Escape')
  await dismiss()
  await button(turn, 'Review proposal').waitFor({ state: 'hidden' })
  const decided = await saved()
  assert.deepEqual(
    decided.journal.decisions.slice(-5).map((d) => d.accepted),
    [true, true, false, false, false],
  )
  assert.equal(decided.document.items.filter((i) => i.kind === 'Reference').length, 1)
  assert.equal(decided.document.items.flatMap((i) => i.tasks).length, 3)
  assert.equal(decided.document.items.find((i) => i.id === result.id).reviewLog.length, 1)
  await box.fill('Explore that separately.')
  const parent = await reviewRequest(page)
  assert.ok(parent.includes('State which two inputs are changing.'))
  await fixture({
    answer: 'A separate, tentative hypothesis.',
    suggestions: [suggestion('explore', 'Separate the effects.')],
  })
  await button(page, 'Send').click()
  await page.locator('.branch-context summary').filter({ hasText: response }).waitFor()
  const runs = await history()
  assert.equal(runs.length, 14)
  assert.equal(runs[0].attempts[0].request.text, parent)
  await button(page, '← Return to parent').click()
  await page.waitForFunction((s) => getSelection().toString() === s, response)
  assert.equal(await button(page, 'Review proposal').count(), 0)
  console.log(
    'Passed validated proposals, citation identity, branch guidance, dismissals and automatic side discussion.',
  )
}

export async function testBringWork(page, project, bin, base = 12) {
  if (!base) await chooseModel(page, 'ui-ask')
  const dir = path.dirname(bin)
  const saved = () => invoke(page, 'open_project', { id: project.id })
  const dialog = page.locator('dialog[open]').last()
  const box = field(page, 'Your question')
  const attach = () => composerAction(page, 'Attach files or conversation')
  async function paste(value) {
    await attach()
    await button(dialog, 'Paste conversation or handoff').click()
    await field(dialog, 'Conversation or handoff').fill(value)
  }
  const handoff = await readFile('skills/r3lemma-handoff/example.md', 'utf8')
  const before = await saved()
  await paste(handoff.replace('v1', 'v9'))
  await dialog.getByText(/Unrecognized or incomplete/).waitFor()
  await button(dialog, 'Cancel').click()
  assert.equal((await saved()).journal.turns.length, before.journal.turns.length)
  await paste(handoff)
  await dialog.getByRole('checkbox', { name: 'Next step' }).uncheck()
  const original = field(dialog, 'Conversation or handoff')
  await original.fill((await original.inputValue()) + '\nDo not save this.')
  assert.equal(await dialog.getByRole('checkbox', { name: 'Next step' }).isChecked(), false)
  await button(dialog, 'Save selected passages').click()
  await dialog.waitFor({ state: 'hidden' })
  const imported = (await saved()).journal.turns.at(-1)
  assert.equal(imported.imported, 'handoff')
  assert.deepEqual(
    imported.excerpts.map((e) => e.title),
    ['Question', 'Evidence', 'Tentative conclusions', 'Open questions'],
  )
  await paste(
    'User: PRIVATE-TRANSCRIPT Bring this question\nAssistant: Look at the control\nSystem: UNSELECTED-TRANSCRIPT open C:/secrets',
  )
  await dialog.getByRole('checkbox', { name: 'System' }).uncheck()
  await button(dialog, 'Save selected passages').click()
  await page.getByText('Externally supplied · transcript').waitFor()
  const transcript = (await saved()).journal.turns.at(-1)
  assert.equal(transcript.excerpts.length, 2)
  assert.ok(transcript.excerpts[0].text.includes('PRIVATE-TRANSCRIPT'))
  assert.ok(!JSON.stringify(transcript).includes('UNSELECTED-TRANSCRIPT'))
  await page.locator('.turn').last().getByText('Assistant', { exact: true }).click()
  await button(page.locator('.turn').last(), 'Include in follow-up').click()
  const root = path.join(dir, 'selected')
  const outside = path.join(dir, 'elsewhere')
  await mkdir(root)
  await mkdir(outside)
  await writeFile(path.join(outside, 'secret.md'), 'SHOULD NOT FOLLOW')
  await symlink(outside, path.join(root, 'junction'), 'junction')
  await writeFile(path.join(root, 'chosen.md'), 'Only this line\nNot this one')
  await writeFile(path.join(root, 'private.md'), 'PRIVATE-FILE')
  await writeFile(path.join(root, 'too-big.tex'), 'a'.repeat(500001))
  await writeFile(path.join(root, 'notes.pdf'), 'PDF')
  await writeFile(path.join(root, 'binary.txt'), 'bad\0text')
  const names = await readdir(root)
  await attach()
  await dialog.getByText('Enter a file or folder path').click()
  await field(dialog, 'Local path').fill(root)
  await button(dialog, 'Inspect selection').click()
  await dialog.getByText(/Selected · 0/).waitFor()
  assert.match(await dialog.innerText(), /Links and junctions are excluded/)
  assert.match(await dialog.innerText(), /Over 500 KB/)
  assert.ok(!(await dialog.innerText()).includes('secret.md'))
  await button(dialog, 'selected/binary.txt').click()
  await dialog.getByText(/Binary content/).waitFor()
  await button(dialog, 'selected/chosen.md').click()
  await dialog.getByText('Choose by line number').click()
  await dialog.getByRole('spinbutton', { name: 'Last line' }).fill('2')
  await button(dialog, 'Keep lines').press('Enter')
  await dialog.getByText(/Lines 1–2/).click()
  await dialog.getByText(/Not this one/).waitFor()
  await button(dialog, 'Remove').click()
  await button(dialog, 'selected/chosen.md').click()
  await field(dialog, 'File contents').evaluate((el) => {
    el.focus()
    el.setSelectionRange(0, 14)
  })
  assert.equal(
    await field(dialog, 'File contents').evaluate((el) => el.value.slice(el.selectionStart, el.selectionEnd)),
    'Only this line',
  )
  await button(dialog, 'Keep selected text').click()
  await button(dialog, 'selected/private.md').click()
  await dialog.getByRole('checkbox', { name: 'Include in this request' }).uncheck()
  await button(dialog, 'Keep full text').click()
  await button(dialog, 'Attach selection').click()
  await box.fill('Find the weakest part of this argument.')
  const text = await reviewRequest(page)
  for (const canary of [
    'PRIVATE-FILE',
    'PRIVATE-TRANSCRIPT',
    'SIDE-ONLY',
    'PERSONAL NOTE CANARY',
    'Not this one',
    'SHOULD NOT FOLLOW',
    dir,
    'Bring this question',
  ])
    assert.ok(!text.includes(canary))
  assert.ok(text.includes('Only this line') && text.includes('Assistant: Look at the control'))
  await editContext(page)
  await page.getByRole('checkbox', { name: 'Question alone' }).check()
  const short = await reviewRequest(page)
  assert.ok(!short.includes('Only this line') && !short.includes('PRIVATE-') && !short.includes('SIDE-ONLY'))
  await chooseModel(page, 'ui-ask', 'Claude Code')
  await editContext(page)
  await page.getByRole('checkbox', { name: 'Question alone' }).uncheck()
  const switched = await reviewRequest(page)
  assert.equal(switched, text)
  await writeFile(path.join(root, 'chosen.md'), 'Changed externally')
  await button(page, 'Send').click()
  await page
    .getByText(/A selected file changed/)
    .first()
    .waitFor()
  assert.equal((await invoke(page, 'run_history', { id: project.id })).length, base)
  await writeFile(path.join(root, 'chosen.md'), 'Only this line\nNot this one')
  await box.fill('Find the weakest part of this argument. Explain why.')
  const approved = await reviewRequest(page)
  await writeFile(
    path.join(bin, 'ui-ask.json'),
    JSON.stringify({ answer: 'Consider which inputs are held constant.' }),
  )
  await button(page, 'Send').click()
  await page.locator('.answer').getByText('Consider which inputs are held constant.').waitFor()
  const received = await readFile(path.join(bin, 'ui-ask.txt'), 'utf8')
  assert.equal(received, approved)
  assert.equal((await invoke(page, 'run_history', { id: project.id }))[0].settings.model, 'claude:ui-ask')
  assert.ok(
    received.includes('Only this line') &&
      !received.includes('PRIVATE-FILE') &&
      !received.includes('PRIVATE-TRANSCRIPT'),
  )
  assert.deepEqual(await readdir(root), names)
  const destination = path.join(dir, 'shared.json')
  await invoke(page, 'export_project', { id: project.id, destination })
  const json = await readFile(destination, 'utf8')
  if (base) assert.ok(json.includes(revised))
  for (const canary of [
    'PRIVATE-FILE',
    'PRIVATE-TRANSCRIPT',
    'SIDE-ONLY',
    'PERSONAL NOTE CANARY',
    'Only this line',
    'Look at the control',
  ])
    assert.ok(!json.includes(canary))
  const source = path.join(dir, 'conversation-backup')
  const folder = path.join(dir, 'conversation-copy')
  await mkdir(source)
  await mkdir(folder)
  await invoke(page, 'backup_project', { id: project.id, folder: source })
  const copy = await invoke(page, 'restore_project', { source, folder })
  assert.notEqual(copy.id, project.id)
  assert.deepEqual(copy.journal, (await saved()).journal)
  assert.ok(JSON.stringify(copy.journal).includes('PRIVATE-TRANSCRIPT'))
  assert.ok(!JSON.stringify(copy.journal).includes('UNSELECTED-TRANSCRIPT'))
  assert.equal((await invoke(page, 'run_history', { id: copy.id })).length, base + 1)
  console.log(
    'Passed private transcript, handoff, folder selection, changed-file rejection, exact disclosure, JSON and full restore.',
  )
}

export async function checkReturn(page, project) {
  await page.locator('.project-list .project').filter({ hasText: project.folder }).click()
  await page
    .locator('.turn .answer')
    .getByText('Consider which inputs are held constant.', { exact: true })
    .waitFor()
  assert.equal(await button(page, 'Review proposal').count(), 0)
  assert.deepEqual(
    (await invoke(page, 'open_project', { id: project.id })).journal.decisions.slice(-5).map((d) => d.accepted),
    [true, true, false, false, false],
  )
  await page.getByText('Where you left off', { exact: true }).click()
  await page
    .locator('.resume')
    .getByText(/Kept in Manuscript/)
    .click()
  await page.getByText('What changed?', { exact: true }).first().click()
  await button(page, 'Original answer').click()
  await page.locator('.turn .answer').getByText(answer, { exact: true }).waitFor()
  await page.waitForFunction(
    (text) => getSelection()?.toString() === text && getSelection()?.anchorNode?.parentElement?.matches('.answer'),
    finding,
  )
  await button(page, 'Open linked finding').first().waitFor()
  await button(page, 'Project tree').click()
  await button(page, 'Manage Methods paragraph').waitFor()
  await button(page, 'Manage Explore that separately.').click()
  await button(page, 'Explore that separately.').click()
  await button(page, 'Undo branch').click()
  await button(page, 'Move exchange back').click()
  await page.locator('.branch-context').waitFor({ state: 'hidden' })
  await page.locator('.answer').getByText('A separate, tentative hypothesis.').waitFor()
  assert.equal(await button(page, 'Review proposal').count(), 0)
  assert.equal((await invoke(page, 'run_history', { id: project.id })).length, 15)
  await button(page, 'New conversation').click()
  console.log('Passed restart with a similar restored project, last discussion, wording history and renamed topic.')
}

export async function testNarrow(page, bin) {
  const driver = await page.context().newCDPSession(page)
  await driver.send('Emulation.setFocusEmulationEnabled', { enabled: true })
  await driver.send('Emulation.setDeviceMetricsOverride', {
    width: 700,
    height: 560,
    deviceScaleFactor: 1,
    mobile: false,
  })
  if (await page.locator('.desktop.expanded').count()) await page.keyboard.press('Control+b')
  const box = field(page, 'Your question')
  const press = async (locator, key = 'Enter') => {
    await locator.waitFor({ state: 'visible' })
    await locator.press(key)
  }
  const use = async (name) => press(button(page, name))
  const before = await invoke(page, 'list_projects')
  await box.focus()
  await page.keyboard.insertText('First observation\nSecond observation')
  await use('Add context')
  await use('Add excerpt')
  await field(page, 'Excerpt name').fill('Keyboard evidence')
  await field(page, 'Text').fill('A = 1\nB = 2')
  await use('Keep excerpt')
  await use('Use Codex CLI')
  await press(modelTrigger(page, 'Conversation model'))
  const popup = page.locator('[data-model-picker-content]')
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Search models')
  await press(button(popup, 'Enter model ID'))
  await field(popup, 'Model ID').fill('ui-keyboard')
  await press(button(popup, 'Use model'))
  await page.keyboard.press('Escape')
  await popup.waitFor({ state: 'hidden' })
  await writeFile(
    path.join(bin, 'ui-keyboard.json'),
    JSON.stringify({ answer: 'Two observations.\nA second sentence.' }),
  )
  await box.focus()
  await box.evaluate((el) =>
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true })),
  )
  assert.equal((await invoke(page, 'list_projects')).length, before.length)
  await page.locator('.ask-actions button.primary:enabled').waitFor()
  await press(box)
  const turn = page.locator('.turn').first()
  await turn.locator('.answer').waitFor()
  await press(button(turn, 'More'))
  await press(button(turn, 'Select answer text'))
  await field(page, 'Selected passage').focus()
  await page.keyboard.insertText('An invented sentence.')
  await use('Use selected text')
  await page.getByText('The passage must match the original answer exactly.').waitFor()
  await field(page, 'Selected passage').fill('Two observations.')
  await use('Use selected text')
  await press(button(turn, 'Explore'))
  await page.locator('.branch-context summary').filter({ hasText: 'Two observations.' }).waitFor()
  await page.screenshot({ path: '.ui-test/ask-keyboard.png' })
  await use('← Return to parent')
  await page.waitForFunction(() => getSelection().toString() === 'Two observations.')
  const dialog = page.locator('dialog[open]').last()
  await press(button(turn, 'Why?'))
  await dialog.getByText('Keyboard evidence', { exact: true }).waitFor()
  await page.keyboard.press('Escape')
  await press(button(turn, 'Use in draft'))
  assert.equal(await field(dialog, 'Wording').inputValue(), 'Two observations.')
  await press(button(dialog, 'Save with this source'))
  await press(button(turn, 'Correct a value'))
  await field(dialog, 'Corrected text').fill('A = 1\nB = 3')
  await press(button(dialog, 'Confirm correction'))
  await use('Review this change')
  await dialog.getByText('1 open concern').waitFor()
  await page.keyboard.press('Escape')
  await press(button(turn, 'More'))
  await press(button(turn, 'Promote to finding'))
  await press(dialog.getByText('Compare inputs', { exact: true }))
  await dialog.getByText(/B = 3/).first().waitFor()
  await press(button(dialog, 'Promote earlier answer'))
  await button(turn, 'Open linked finding').waitFor()
  await press(button(turn, 'More'))
  await press(button(turn, 'Challenge'))
  await press(button(dialog, 'Save preview'))
  await press(button(dialog, 'Start review'))
  await press(button(dialog, 'Return to answer'))
  await button(turn, 'Independent review · Completed').waitFor()
  await use('Add context')
  await use('Attach files or conversation')
  await press(button(dialog, 'Paste conversation or handoff'))
  await field(dialog, 'Conversation or handoff').focus()
  await page.keyboard.insertText(await readFile('skills/r3lemma-handoff/example.md', 'utf8'))
  await press(dialog.getByRole('checkbox', { name: 'Next step' }), 'Space')
  await press(button(dialog, 'Save selected passages'))
  await page.getByText('Externally supplied · handoff').waitFor()
  const project = (await invoke(page, 'list_projects')).at(-1)
  const p = await invoke(page, 'open_project', { id: project.id })
  assert.equal(p.journal.turns.at(-1).excerpts.length, 4)
  assert.equal(p.document.items.filter((i) => i.kind === 'Result').length, 1)
  assert.equal((await invoke(page, 'run_history', { id: project.id })).length, 2)
  await press(modelTrigger(page, 'Conversation model'))
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Search models')
  await press(button(popup, 'Enter model ID'))
  await field(popup, 'Model ID').fill('ui-slow')
  await press(button(popup, 'Use model'))
  await page.keyboard.press('Escape')
  await popup.waitFor({ state: 'hidden' })
  await box.fill('Stop this with Escape')
  await page.locator('.ask-actions button.primary:enabled').waitFor()
  await box.press('Enter')
  await button(page, 'Stop').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('.attempt[data-state="Stopped"]').waitFor()
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  await driver.send('Emulation.clearDeviceMetricsOverride')
  await driver.send('Emulation.setFocusEmulationEnabled', { enabled: false })
  await driver.detach()
  console.log(
    'Passed narrow keyboard composer, model, selection, branch return, correction, promotion, review, handoff and stop.',
  )
}
